/* ange-gardien-audio.js — WebAudio sound for Ange gardien. No audio files:
   every SFX is synthesized (oscillator + gain envelope), and the music is two
   generative music-box pieces — menu and in-level — on a lookahead scheduler
   (triangle/sine waves).
   The AudioContext is created lazily on the first user gesture (autoplay
   policy); before that, all calls are silent no-ops. Loaded before
   ange-gardien-ui.js; the ui wires renderer.on_event -> AGAUDIO.event. */

var AGAUDIO = (function() {
    var ctx = null;
    var master = null, sfx_gain = null, music_gain = null;
    var sound_on = true, music_on = true;
    var music_timer = null;
    var music_step = 0, music_next = 0;

    // Two generative music-box pieces, both looping seamlessly (all position
    // counters wrap together):
    // - "menu": the elaborated ~3-minute piece for the level-select screen — five
    //   hand-written motifs (A main, B high, C minor, D rhythmic, E bridge) played
    //   as 24 sections with transpositions, bass on every bar, harmony a third
    //   below the lead, a faint tick on each beat.
    // - "game": a soothing piece for the levels themselves — slow tempo (~72 bpm),
    //   long legato notes in C major / A minor, bass every two bars, soft harmony
    //   a fifth below, no tick.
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
    var MOTIF_E = parse_motif(
        'E5:1 G5:1 B5:1 E6:2 R:1 D6:1 B5:1 ' +
        'A5:1 C6:1 E6:1 A6:1 G6:1 E6:1 C6:1 B5:1 ' +
        'E5:1 G5:1 B5:1 D6:1 E6:2 G6:1 E6:2 R:2');
    // calm motifs for the in-level piece (32 beats = 8 bars each, long notes)
    var MOTIF_P = parse_motif(
        'C5:2 E5:2 G5:2 A5:2 G5:2 E5:2 D5:2 C5:2 ' +
        'E5:2 G5:2 C6:2 A5:2 G5:2 E5:2 D5:4');
    var MOTIF_Q = parse_motif(
        'A4:2 C5:2 E5:2 A5:2 G5:2 E5:2 C5:2 D5:2 ' +
        'E5:2 D5:2 C5:4 G4:2 A4:2 C5:4');
    var MOTIF_R = parse_motif(
        'D5:2 F5:2 A5:2 G5:2 E5:2 C5:2 D5:2 E5:2 ' +
        'C5:4 R:2 G4:2 A4:2 C5:6');

    // Builds one looping piece from [motif, transpose] sections.
    function make_piece(opts) {
        var melody = [], bassAt = [], sectionAt = [], beat = 0;
        opts.sections.forEach(function(sec) {
            var motif = opts.motifs[sec[0]];
            var bassFreq = note_freq(opts.sectionBass[sec[0]]);
            var t = Math.pow(2, sec[1] / 12);
            sectionAt.push({ beat: beat, motif: sec[0], transpose: sec[1] });
            motif.forEach(function(n) {
                if (beat % opts.bassEvery === 0) { bassAt.push({ beat: beat, freq: bassFreq }); }
                melody.push([n[0] ? n[0] * t : 0, n[1]]);
                beat += n[1];
            });
        });
        return {
            MELODY: melody, BASS_AT: bassAt, SECTION_AT: sectionAt, TOTAL_BEATS: beat,
            BEAT: Math.min(opts.maxBeat, Math.max(opts.minBeat, opts.targetSeconds / beat)),
            sections: opts.sections.length,
            bassEvery: opts.bassEvery, tick: opts.tick, legato: opts.legato,
            leadVol: opts.leadVol, harmonyVol: opts.harmonyVol,
            harmonyDown: Math.pow(2, opts.harmonySemitones / 12), bassVol: opts.bassVol
        };
    }

    var PIECES = {
        menu: make_piece({
            motifs: { A: MOTIF_A, B: MOTIF_B, C: MOTIF_C, D: MOTIF_D, E: MOTIF_E },
            sectionBass: { A: 'C3', B: 'G2', C: 'A2', D: 'G2', E: 'E2' },
            // an arc: main theme, minor color, bridge (E), then back to the main
            // theme so the loop point feels natural
            sections: [
                ['A', 0], ['A', 0], ['B', 0], ['A', 2], ['C', 0], ['D', 0], ['B', -2], ['A', 0],
                ['E', 0], ['E', 2], ['C', -2], ['D', 0], ['B', 3], ['A', 0], ['C', 0], ['D', 2],
                ['E', -2], ['B', 0], ['A', 2], ['A', 0], ['C', 0], ['D', 0], ['B', -2], ['A', 0]
            ],
            targetSeconds: 180, minBeat: 0.15, maxBeat: 0.3, bassEvery: 4,
            tick: true, legato: 0.92, leadVol: 0.4, harmonyVol: 0.14,
            harmonySemitones: -4, bassVol: 0.22
        }),
        game: make_piece({
            motifs: { P: MOTIF_P, Q: MOTIF_Q, R: MOTIF_R },
            sectionBass: { P: 'C3', Q: 'A2', R: 'G2' },
            sections: [['P', 0], ['Q', 0], ['P', 0], ['R', 0], ['Q', -2], ['P', 0]],
            targetSeconds: 160, minBeat: 0.5, maxBeat: 0.9, bassEvery: 8,
            tick: false, legato: 0.98, leadVol: 0.32, harmonyVol: 0.1,
            harmonySemitones: -7, bassVol: 0.16
        })
    };
    var current_piece = 'menu';
    var piece = PIECES.menu; // active tables read by schedule()

    // null until the first user gesture — creating an AudioContext before a
    // gesture only earns an autoplay-policy warning and a suspended context
    function ac() { return ctx; }

    // must be called from a user gesture (pointerdown / keydown); creates and
    // resumes the AudioContext, and starts the music box if enabled — the menu
    // piece plays from the first gesture on (autoplay policy allows nothing
    // earlier); the in-level piece takes over via set_level when a level starts.
    // Returns a promise that resolves once the context is running (already
    // resolved when it is) — resume() settles asynchronously, so callers that
    // must not drop the gesture's first sound chain on it
    function unlock() {
        if (!ctx) {
            var AC = (typeof AudioContext !== 'undefined') ? AudioContext
                : (typeof webkitAudioContext !== 'undefined' ? webkitAudioContext : null);
            if (!AC) { return Promise.resolve(); }
            ctx = new AC();
            master = ctx.createGain();
            master.gain.value = 0.5;
            master.connect(ctx.destination);
            sfx_gain = ctx.createGain();
            sfx_gain.connect(master);
            music_gain = ctx.createGain();
            music_gain.gain.value = 0.32;
            music_gain.connect(master);
            // per-voice buses between the voices and music_gain (thermos
            // review 2026-12-21): the dev solo/mute buttons set THESE gains,
            // so a change applies immediately — including to notes already
            // scheduled ahead — instead of multiplying only future notes
            voice_bus = {};
            VOICE_NAMES.forEach(function(v) {
                var g = ctx.createGain();
                g.gain.value = voice_gain_values[v]; // pending pre-gesture values
                g.connect(music_gain);
                voice_bus[v] = g;
            });
        }
        var ready;
        if (ctx.state === 'suspended') {
            ready = ctx.resume().catch(function() { /* still suspended */ });
        } else {
            ready = Promise.resolve();
        }
        if (music_on) { start_music(); }
        return ready;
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
        var d = dest || sfx_gain;
        o.connect(g);
        g.connect(d);
        o.start(t0);
        o.stop(t0 + dur + 0.05);
        if (d !== sfx_gain) {
            // tracked so silence_music() can cut notes already scheduled ahead
            // (the scheduler's lookahead + long bass notes would otherwise
            // keep ringing after a stop); onended removes finished voices
            var voice = { o: o, g: g };
            music_voices.push(voice);
            o.onended = function() {
                var i = music_voices.indexOf(voice);
                if (i >= 0) { music_voices.splice(i, 1); }
            };
        }
    }

    function blip(freq, dur, type, vol, slide_to) {
        if (!sound_on || !ac()) { return; }
        if (ctx.state !== 'running') { return; }
        tone(freq, ctx.currentTime, dur, type || 'sine', vol || 0.25, sfx_gain, slide_to);
    }

    // coin pickup pitch per tier (walked-on and A19 aimant coins share it)
    function coin_freq(tier) { return tier === 3 ? 1568 : (tier === 2 ? 1174.7 : 880); }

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
                if (ev && ev.coin && sound_on) {
                    var f = coin_freq(ev.coin);
                    tone(f, t, 0.12, 'sine', 0.22, sfx_gain);
                    tone(f * 1.5, t + 0.08, 0.14, 'sine', 0.18, sfx_gain);
                }
                if (ev && ev.vegetable) { veg_jingle(t); } // A18: Jackpotager pickup
                if (ev && ev.aimant_coins && sound_on) {
                    // A19 Aimant: soft chime per magnet-collected coin
                    for (var ai = 0; ai < ev.aimant_coins.length; ai++) {
                        tone(coin_freq(ev.aimant_coins[ai].tier), t + 0.05 * ai, 0.1, 'sine', 0.14, sfx_gain);
                    }
                }
                if (ev && ev.katana && ev.katana.cut.length) { cut(); } // bush slash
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
                    blip(520, 0.16, 'sine', 0.16, 150); // soft fog poof (off-grid)
                    tone(280, t + 0.06, 0.14, 'triangle', 0.1, sfx_gain, 110);
                }
                break;
            case 'lost':
                if (sound_on) {
                    // descending slide: the level is lost (original fail jingle)
                    tone(392, t, 0.18, 'triangle', 0.2, sfx_gain);
                    tone(330, t + 0.16, 0.18, 'triangle', 0.2, sfx_gain);
                    tone(262, t + 0.32, 0.3, 'triangle', 0.22, sfx_gain);
                }
                break;
            case 'mine':
            case 'mine_boom':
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
    // A19: boutique purchase — cha-ching
    function buy() {
        if (!ac() || ctx.state !== 'running' || !sound_on) { return; }
        var t = ctx.currentTime;
        tone(1318.5, t, 0.1, 'sine', 0.22, sfx_gain);
        tone(1760, t + 0.08, 0.16, 'sine', 0.2, sfx_gain);
        tone(2093, t + 0.2, 0.28, 'triangle', 0.15, sfx_gain);
    }
    // A18: Jackpotager vegetable pickup — brighter chime + little jingle
    function veg_jingle(t) {
        if (!sound_on) { return; }
        var notes = [1046.5, 1318.5, 1568, 2093];
        for (var i = 0; i < notes.length; i++) {
            tone(notes[i], t + i * 0.06, 0.18, 'sine', 0.2, sfx_gain);
        }
        tone(2637, t + 0.26, 0.3, 'triangle', 0.14, sfx_gain);
    }
    /* ---------- music box ---------- */

    var music_beat = 0;   // position in beats (parallel to music_next in seconds)
    var bass_ptr = 0;     // next entry in the active piece's BASS_AT
    // ctx time when the very first beat 0 sounds after start_music(); before
    // it, _dev.music_beat() must read 0 — the raw position is negative during
    // the lead-in and the loop modulo would wrap it to the END of the piece
    var music_origin = 0;
    // Per-voice buses (thermos review 2026-12-21): created in unlock() between
    // the voices and music_gain; the dev solo/mute buttons set their gains so
    // changes apply immediately, including to already-scheduled notes. The
    // scheduler always schedules at nominal volumes — NO dev branching in
    // this hot path. Values set before the first gesture stay pending in
    // voice_gain_values until the buses exist.
    var VOICE_NAMES = ['lead', 'harmony', 'tick', 'bass'];
    var voice_bus = null; // { name: GainNode } once the context exists
    var voice_gain_values = { lead: 1, harmony: 1, tick: 1, bass: 1 };
    // live oscillators on the music buses, so a stop can cut notes that were
    // already scheduled ahead of the audio clock
    var music_voices = [];

    // One melody note -> its voice events (lead + bar-start accent, harmony,
    // tick). SHARED by the piece scheduler and the dev motif pump
    // (ange-gardien-audio-debug.js) so accents/harmony/tick can never drift
    // between the two schedulers (thermos review 2026-12-21: the pump had
    // lost the bar-start accent). emit(voice, freq, t0, dur, type, vol).
    function note_voices(freq, beats, beat, t0, cfg, emit) {
        var dur = beats * cfg.BEAT * cfg.legato;
        var barStart = (beat % 4) === 0;
        if (freq > 0) {
            emit('lead', freq, t0, dur, 'triangle', cfg.leadVol * (barStart ? 1.15 : 1));
            // soft harmony voice below the lead — music-box duo feel
            if (cfg.harmonyVol > 0) {
                emit('harmony', freq * cfg.harmonyDown, t0, dur, 'sine', cfg.harmonyVol);
            }
        }
        // soft governor tick on each beat (menu piece only; keeps time in rests)
        if (cfg.tick && (beat % 1) === 0) {
            emit('tick', 2800, t0, 0.03, 'triangle', barStart ? 0.05 : 0.03);
        }
    }

    // the piece scheduler's emit: into the per-voice buses
    function music_emit(voice, freq, t0, dur, type, vol) {
        tone(freq, t0, dur, type, vol, voice_bus ? voice_bus[voice] : music_gain);
    }

    function schedule() {
        if (!ctx) { return; }
        var MEL = piece.MELODY, BA = piece.BASS_AT, BEAT = piece.BEAT;
        while (music_next < ctx.currentTime + 0.7) {
            var n = MEL[music_step % MEL.length];
            note_voices(n[0], n[1], music_beat, music_next, piece, music_emit);
            // bass notes landing inside this note's span
            while (bass_ptr < BA.length && BA[bass_ptr].beat < music_beat + n[1]) {
                var be = BA[bass_ptr];
                if (be.beat >= music_beat) {
                    var bt = music_next + (be.beat - music_beat) * BEAT;
                    music_emit('bass', be.freq, bt, 3.6 * BEAT, 'sine', piece.bassVol);
                }
                bass_ptr++;
            }
            music_next += n[1] * BEAT;
            music_beat += n[1];
            music_step++;
        }
        // loop: wrap ALL position counters together, or the bass beats (absolute
        // in [0, TOTAL_BEATS)) desync from the ever-growing music_beat after the
        // first loop and the bass line goes silent
        if (music_step >= MEL.length) {
            music_step %= MEL.length;
            music_beat -= piece.TOTAL_BEATS;
            bass_ptr = 0;
        }
    }

    function start_music() {
        if (!ac() || music_timer) { return; }
        music_step = 0;
        music_beat = 0;
        bass_ptr = 0;
        music_next = ctx.currentTime + 0.1;
        music_origin = music_next;
        music_timer = setInterval(schedule, 250);
    }

    // cut every note already scheduled on the music bus: the scheduler runs
    // ~0.7 s ahead and bass notes ring for 3.6 beats, so clearing the timer
    // alone lets the music continue for several notes after a stop. Short
    // fade where cancelAndHoldAtTime exists (avoids a click), hard stop else
    function silence_music() {
        if (!ctx) { return; }
        var t = ctx.currentTime;
        music_voices.forEach(function(v) {
            try {
                if (v.g.gain.cancelAndHoldAtTime) {
                    v.g.gain.cancelAndHoldAtTime(t);
                    v.g.gain.exponentialRampToValueAtTime(0.0001, t + 0.03);
                    v.o.stop(t + 0.05);
                } else {
                    v.o.stop(t);
                }
            } catch (e) { /* voice already ended */ }
        });
        music_voices = [];
    }

    function stop_music() {
        if (music_timer) { clearInterval(music_timer); music_timer = null; }
        silence_music();
    }

    function set_sound(on) {
        sound_on = !!on;
    }

    // piece metadata, used by the dev gallery and the gjs tests
    function piece_info() {
        function info(p) {
            return {
                sections: p.sections,
                melodyNotes: p.MELODY.length,
                totalBeats: p.TOTAL_BEATS,
                beatSeconds: p.BEAT,
                durationSeconds: p.TOTAL_BEATS * p.BEAT,
                bassNotes: p.BASS_AT.length
            };
        }
        return { current: current_piece, menu: info(PIECES.menu), game: info(PIECES.game) };
    }

    /* ---------- dev harness primitives ---------- */
    // Generic audio access for DEV harnesses only (debug-audio.html's players,
    // which live in ange-gardien-audio-debug.js and are never loaded by the
    // game): the raw motif note lists, plus running/now/note/music_beat, the
    // per-voice bus gains and silence_music on the music bus. No
    // gallery-specific logic (players, timers, registries) lives in this
    // shipped module — only these small generic primitives.

    // which piece plays where: the calm "game" piece during a level, the richer
    // "menu" piece on the level-select screen (SPEC §10). Switching pieces keeps
    // the music playing; set_music/unlock decide whether it plays at all.
    var level_active = false;
    function set_level(active) {
        level_active = !!active;
        var name = level_active ? 'game' : 'menu';
        if (name !== current_piece) {
            current_piece = name;
            piece = PIECES[name];
            if (music_timer) { stop_music(); start_music(); }
        }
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
        launch_run: launch_sfx,
        cut: cut,
        buy: buy,
        set_sound: set_sound,
        set_music: set_music,
        set_level: set_level,
        start_music: start_music,
        stop_music: stop_music,
        piece_info: piece_info,
        // raw motif note lists + generic music-bus primitives for dev harnesses
        // (see the "dev harness primitives" comment above)
        _piece: {
            note_freq: note_freq,
            pieces: PIECES,
            motifs: { A: MOTIF_A, B: MOTIF_B, C: MOTIF_C, D: MOTIF_D, E: MOTIF_E,
                P: MOTIF_P, Q: MOTIF_Q, R: MOTIF_R }
        },
        _dev: {
            running: function() { return !!ctx && ctx.state === 'running'; },
            now: function() { return ctx ? ctx.currentTime : 0; },
            // one enveloped note on a music voice bus at ctx time t0 (voice =
            // 'lead'/'harmony'/'tick'/'bass'; omitted -> straight to
            // music_gain); returns false when the context is not running yet.
            // Same argument order as note_voices' emit callback, so it can be
            // passed straight through.
            note: function(voice, freq, t0, dur, type, vol) {
                if (!ctx || ctx.state !== 'running') { return false; }
                var dest = (voice && voice_bus && voice_bus[voice]) ? voice_bus[voice] : music_gain;
                tone(freq, t0, dur, type, vol, dest);
                return true;
            },
            // the shared per-note voice emission (lead/harmony/tick) — see
            // note_voices above; dev harnesses (the motif pump) route through
            // it so their scheduling cannot drift from the shipped scheduler
            note_voices: note_voices,
            // audible position within the active piece's loop, in beats
            // ([0, TOTAL_BEATS)), or -1 when the music box is not playing.
            // schedule() runs ~0.7 s ahead of the audio clock, so the lookahead
            // (music_next - now) is subtracted from the scheduled position.
            // Before the first beat 0 sounds (lead-in), reads 0 rather than
            // wrapping the negative raw position to the end of the loop
            music_beat: function() {
                if (!ctx || ctx.state !== 'running' || !music_timer) { return -1; }
                if (ctx.currentTime < music_origin) { return 0; }
                var b = music_beat - (music_next - ctx.currentTime) / piece.BEAT;
                var t = piece.TOTAL_BEATS;
                return ((b % t) + t) % t;
            },
            // per-voice bus gains (lead/harmony/tick/bass) for the dev
            // solo/mute buttons; clamps to [0, 2] and ignores unknown voice
            // names. Applies IMMEDIATELY — including to notes already
            // scheduled ahead (thermos review 2026-12-21). Values set before
            // the first gesture stay pending until unlock() creates the buses.
            set_voice_gain: function(voice, g) {
                if (VOICE_NAMES.indexOf(voice) >= 0) {
                    voice_gain_values[voice] = Math.max(0, Math.min(2, +g || 0));
                    if (voice_bus) { voice_bus[voice].gain.value = voice_gain_values[voice]; }
                }
            },
            // cut all notes already scheduled on the music bus (dev harnesses
            // that schedule ahead, like AGDEBUG.play_motif, use this on stop)
            silence_music: silence_music
        }
    };
})();
