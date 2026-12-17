/* ange-gardien-audio.js — WebAudio sound for Ange gardien. No audio files:
   every SFX is synthesized (oscillator + gain envelope), and the music is a
   small generative music-box loop (triangle waves on a lookahead scheduler).
   The AudioContext is created lazily on the first user gesture (autoplay
   policy); before that, all calls are silent no-ops. Loaded before
   ange-gardien-ui.js; the ui wires renderer.on_event -> AGAUDIO.event. */

var AGAUDIO = (function() {
    var ctx = null;
    var master = null, sfx_gain = null, music_gain = null;
    var sound_on = true, music_on = true;
    var music_timer = null;
    var music_step = 0, music_next = 0;

    // Music box: a through-composed piece of about two minutes. Four hand-written
    // motifs (A: main, B: high, C: minor color, D: rhythmic), played as sections
    // with transpositions for variety, plus a bass note on each bar.
    var SEMI = { C: 0, 'C#': 1, D: 2, 'D#': 3, E: 4, F: 5, 'F#': 6, G: 7, 'G#': 8, A: 9, 'A#': 10, B: 11 };
    function note_freq(name) { // "E5", "A#4", "R" (rest) -> Hz
        if (name === 'R') { return 0; }
        var m = /^([A-G]#?)(\d)$/.exec(name);
        var midi = SEMI[m[1]] + (parseInt(m[2], 10) + 1) * 12;
        return 440 * Math.pow(2, (midi - 69) / 12);
    }
    function parse_motif(str) { // "C5:1 E5:1 R:2" -> [[freq, beats], ...]
        var out = [];
        str.trim().split(/\s+/).forEach(function(tok) {
            var p = tok.split(':');
            out.push([note_freq(p[0]), parseFloat(p[1])]);
        });
        return out;
    }
    var MOTIF_A = parse_motif(
        'C5:1 D5:1 E5:1 G5:1 A5:1 G5:1 E5:1 D5:1 ' +
        'E5:1 D5:1 C5:1 D5:1 E5:2 R:1 D5:1 E5:1 ' +
        'C5:1 D5:1 E5:1 G5:1 A5:1 G5:1 E5:1 D5:1 E5:2 R:2');
    var MOTIF_B = parse_motif(
        'E5:1 G5:1 A5:1 C6:1 D6:1 C6:1 A5:1 G5:1 ' +
        'E5:1 G5:1 A5:1 G5:1 E5:1 D5:1 E5:2 R:1 ' +
        'D5:1 E5:1 G5:1 A5:1 C6:1 A5:1 G5:1 E5:1 D5:1 C5:2 R:2');
    var MOTIF_C = parse_motif(
        'A4:1 C5:1 E5:1 A5:1 G5:1 E5:1 C5:1 D5:1 ' +
        'E5:1 C5:1 A4:1 C5:1 D5:2 R:1 E5:1 D5:1 ' +
        'C5:1 D5:1 E5:2 A4:1 C5:1 E5:1 A5:1 G5:1 E5:1 C5:2 R:2');
    var MOTIF_D = parse_motif(
        'G4:.5 A4:.5 C5:1 D5:1 E5:1 D5:.5 C5:.5 D5:1 E5:2 ' +
        'G4:.5 A4:.5 C5:1 D5:1 E5:1 D5:1 C5:2 ' +
        'D5:.5 E5:.5 G5:1 A5:1 G5:1 E5:1 D5:1 E5:2 R:2');
    var MOTIFS = { A: MOTIF_A, B: MOTIF_B, C: MOTIF_C, D: MOTIF_D };
    var SECTION_BASS = { A: 'C3', B: 'G2', C: 'A2', D: 'G2' };
    // [motif, semitone transpose] per section
    var SECTIONS = [
        ['A', 0], ['A', 0], ['B', 0], ['A', 2], ['C', 0], ['D', 0], ['B', -2], ['A', 0],
        ['C', 0], ['D', 2], ['B', 0], ['A', -2], ['C', -2], ['D', 0], ['B', 3], ['A', 0]
    ];
    var MELODY = [];   // [[freqHz, beats], ...] lead
    var BASS_AT = [];  // [{beat, freqHz}] bass note per bar
    var BEAT;          // seconds per beat, set by build_piece so the piece lasts ~2 min
    (function build_piece() {
        var beat = 0;
        SECTIONS.forEach(function(sec) {
            var motif = MOTIFS[sec[0]];
            var bassFreq = note_freq(SECTION_BASS[sec[0]]);
            var t = Math.pow(2, sec[1] / 12);
            motif.forEach(function(n) {
                if (beat % 4 === 0) { BASS_AT.push({ beat: beat, freq: bassFreq }); }
                MELODY.push([n[0] ? n[0] * t : 0, n[1]]);
                beat += n[1];
            });
        });
        BEAT = Math.min(0.3, Math.max(0.15, 120 / beat)); // whole piece ≈ 2 minutes
    })();

    function ac() {
        if (ctx) { return ctx; }
        var AC = (typeof AudioContext !== 'undefined') ? AudioContext
            : (typeof webkitAudioContext !== 'undefined' ? webkitAudioContext : null);
        if (!AC) { return null; }
        ctx = new AC();
        master = ctx.createGain();
        master.gain.value = 0.5;
        master.connect(ctx.destination);
        sfx_gain = ctx.createGain();
        sfx_gain.connect(master);
        music_gain = ctx.createGain();
        music_gain.gain.value = 0.32;
        music_gain.connect(master);
        return ctx;
    }

    // must be called from a user gesture (pointerdown / keydown); resumes the
    // AudioContext only — it does NOT start the music box (the music starts when
    // entering a level, see ui.js start_level; playing a mere SFX must not
    // launch the music, owner bug report 2026-12-17)
    function unlock() {
        if (!ac()) { return; }
        if (ctx.state === 'suspended') { ctx.resume(); }
    }

    // one enveloped oscillator note; t0 in ctx time
    function tone(freq, t0, dur, type, vol, dest, slide_to) {
        var o = ctx.createOscillator();
        var g = ctx.createGain();
        o.type = type;
        o.frequency.setValueAtTime(freq, t0);
        if (slide_to) { o.frequency.exponentialRampToValueAtTime(Math.max(30, slide_to), t0 + dur); }
        g.gain.setValueAtTime(0.0001, t0);
        g.gain.exponentialRampToValueAtTime(vol, t0 + 0.012);
        g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
        o.connect(g);
        g.connect(dest || sfx_gain);
        o.start(t0);
        o.stop(t0 + dur + 0.05);
    }

    function blip(freq, dur, type, vol, slide_to) {
        if (!sound_on || !ac()) { return; }
        if (ctx.state !== 'running') { return; }
        tone(freq, ctx.currentTime, dur, type || 'sine', vol || 0.25, sfx_gain, slide_to);
    }

    function event(kind, ev) {
        if (!ac() || ctx.state !== 'running') { return; }
        var t = ctx.currentTime;
        switch (kind) {
            case 'move':
                blip(340, 0.05, 'triangle', 0.12);
                if (ev && ev.turn >= 0) { blip(520, 0.06, 'triangle', 0.16); }
                if (ev && ev.carrot) {
                    blip(180, 0.09, 'square', 0.12, 120);   // crunch
                    tone(880, t + 0.07, 0.16, 'sine', 0.2, sfx_gain); // sparkle chime
                }
                if (ev && ev.coin) {
                    var f = ev.coin === 3 ? 1568 : (ev.coin === 2 ? 1174.7 : 880);
                    tone(f, t, 0.12, 'sine', 0.22, sfx_gain);
                    tone(f * 1.5, t + 0.08, 0.14, 'sine', 0.18, sfx_gain);
                }
                break;
            case 'bounce':
                blip(300, 0.16, 'sawtooth', 0.14, 110); // boing
                break;
            case 'toggle':
                if (sound_on) {
                    blip(140, 0.12, 'square', 0.2, 90);   // mechanical clunk
                    tone(520, t + 0.1, 0.1, 'triangle', 0.14, sfx_gain);
                }
                break;
            case 'auto_launch':
                if (sound_on) { blip(240, 0.22, 'sawtooth', 0.12, 620); } // same whoosh as launch
                break;
            case 'poof':
                if (sound_on) {
                    blip(520, 0.16, 'sine', 0.16, 150); // soft fog poof
                    tone(280, t + 0.06, 0.14, 'triangle', 0.1, sfx_gain, 110);
                }
                break;
            case 'mine':
                if (sound_on) {
                    tone(95, t, 0.5, 'sine', 0.5, sfx_gain, 38);       // boom
                    tone(240, t, 0.3, 'sawtooth', 0.2, sfx_gain, 60);  // crack
                }
                break;
            case 'wall':
            case 'off_grid':
            case 'loop':
                blip(220, 0.25, 'sawtooth', 0.14, 90);
                break;
            case 'lost':
                if (sound_on) {
                    tone(392, t, 0.18, 'triangle', 0.2, sfx_gain);
                    tone(330, t + 0.16, 0.18, 'triangle', 0.2, sfx_gain);
                    tone(262, t + 0.32, 0.3, 'triangle', 0.22, sfx_gain);
                }
                break;
            case 'won':
                if (sound_on) {
                    var notes = [523.25, 659.25, 783.99, 1046.5, 1318.5];
                    for (var i = 0; i < notes.length; i++) {
                        tone(notes[i], t + i * 0.09, 0.22, 'triangle', 0.22, sfx_gain);
                    }
                }
                break;
        }
    }

    function click() { blip(660, 0.05, 'sine', 0.15); }
    function place() { blip(440, 0.06, 'square', 0.1, 520); }
    function remove() { blip(330, 0.06, 'square', 0.1, 260); }
    function launch_sfx() { blip(240, 0.22, 'sawtooth', 0.12, 620); }
    function cut() { blip(1250, 0.09, 'sawtooth', 0.12, 480); blip(700, 0.07, 'triangle', 0.12, 350); }

    /* ---------- music box ---------- */

    var music_beat = 0;   // position in beats (parallel to music_next in seconds)
    var bass_ptr = 0;     // next entry in BASS_AT
    function schedule() {
        if (!ctx) { return; }
        while (music_next < ctx.currentTime + 0.7) {
            var n = MELODY[music_step % MELODY.length];
            if (n[0] > 0) {
                tone(n[0], music_next, n[1] * BEAT * 0.92, 'triangle', 0.4, music_gain);
            }
            // bass notes landing inside this note's span
            while (bass_ptr < BASS_AT.length &&
                   BASS_AT[bass_ptr].beat < music_beat + n[1]) {
                var be = BASS_AT[bass_ptr];
                if (be.beat >= music_beat) {
                    var bt = music_next + (be.beat - music_beat) * BEAT;
                    tone(be.freq, bt, 3.6 * BEAT, 'sine', 0.22, music_gain);
                }
                bass_ptr++;
            }
            music_next += n[1] * BEAT;
            music_beat += n[1];
            music_step++;
        }
        // loop: rewind bass pointer when the melody wraps
        if (music_step >= MELODY.length) { bass_ptr = 0; }
    }

    function start_music() {
        if (!ac() || music_timer) { return; }
        music_step = 0;
        music_beat = 0;
        bass_ptr = 0;
        music_next = ctx.currentTime + 0.1;
        music_timer = setInterval(schedule, 250);
    }

    function stop_music() {
        if (music_timer) { clearInterval(music_timer); music_timer = null; }
    }

    function set_sound(on) {
        sound_on = !!on;
    }

    function set_music(on) {
        music_on = !!on;
        if (music_on) { start_music(); } else { stop_music(); }
    }

    return {
        unlock: unlock,
        event: event,
        click: click,
        place: place,
        remove: remove,
        launch: launch_sfx,
        cut: cut,
        set_sound: set_sound,
        set_music: set_music,
        start_music: start_music,
        stop_music: stop_music
    };
})();
