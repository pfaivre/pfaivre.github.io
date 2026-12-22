/* ange-gardien-audio.js — WebAudio sound for Ange gardien. No audio files:
   every SFX is synthesized (oscillator + gain envelope), and three looping
   scores share one motif: navigation, arrow placing, and running. The running
   eighth note is 220 ms, matching the simulation's one-cell step.
   The AudioContext is created at title boot or on the first user gesture.
   Autoplay policy may keep it suspended until a gesture; pointer/key handlers
   retry resume(). Loaded before ange-gardien-ui.js; renderer events select the
   musical context and also wire renderer.on_event -> AGAUDIO.event for SFX. */

var AGAUDIO = (function() {
    var ctx = null;
    var master = null, sfx_gain = null, music_gain = null;
    var sound_on = true, music_on = true;
    var music_timer = null;

    var SEMI = { C: 0, 'C#': 1, D: 2, 'D#': 3, E: 4, F: 5, 'F#': 6, G: 7, 'G#': 8, A: 9, 'A#': 10, B: 11 };
    function note_freq(name) { // "E5", "A#4", "R" (rest) -> Hz
        if (name === 'R') { return 0; }
        var m = /^([A-G]#?)(\d)$/.exec(name);
        var midi = SEMI[m[1]] + (parseInt(m[2], 10) + 1) * 12;
        return 440 * Math.pow(2, (midi - 69) / 12);
    }

    /* ---------- shared score ---------- */
    var ORDER = ['navigation', 'placing', 'running'];
    var TOTAL_BARS = 16;
    var BEATS_PER_BAR = 4;
    var CORE_HARMONY = [
        [{ chord: 'C', beats: 4 }],
        [{ chord: 'Am', beats: 4 }],
        [{ chord: 'F', beats: 4 }],
        [{ chord: 'G', beats: 4 }],
        [{ chord: 'C', beats: 4 }],
        [{ chord: 'Am', beats: 4 }],
        [{ chord: 'Dm', beats: 2 }, { chord: 'G', beats: 2 }],
        [{ chord: 'C', beats: 4 }]
    ];
    var HARMONY = CORE_HARMONY.concat(CORE_HARMONY);
    var CHORDS = {
        C:  { bass: 'C3', slow: ['C4', 'G4', 'E4', 'G4'], fast: ['C4', 'E4', 'G4', 'E4'] },
        Am: { bass: 'A2', slow: ['A3', 'E4', 'C4', 'E4'], fast: ['A3', 'C4', 'E4', 'C4'] },
        F:  { bass: 'F2', slow: ['F3', 'C4', 'A3', 'C4'], fast: ['F3', 'A3', 'C4', 'A3'] },
        G:  { bass: 'G2', slow: ['G3', 'D4', 'B3', 'D4'], fast: ['G3', 'B3', 'D4', 'B3'] },
        Dm: { bass: 'D3', slow: ['D4', 'A4', 'F4', 'A4'], fast: ['D4', 'F4', 'A4', 'F4'] }
    };

    // Sixteen bars: the eight-bar statement, then its varied repeat.
    var LEAD = {
        navigation: [
            'E5:.5 G5:.5 A5:1 G5:.5 E5:.5 D5:1',
            'C5:.5 E5:.5 A5:1 G5:.5 E5:.5 C5:1',
            'D5:.5 F5:.5 A5:1 G5:.5 F5:.5 E5:1',
            'D5:.5 G5:.5 B5:1 A5:.5 G5:.5 D5:1',
            'E5:.5 G5:.5 C6:1 B5:.5 G5:.5 E5:1',
            'A5:.5 G5:.5 E5:1 D5:.5 C5:.5 A4:1',
            'D5:.5 F5:.5 A5:1 G5:.5 F5:.5 D5:1',
            'E5:.5 D5:.5 C5:2 R:1',
            'E5:.5 G5:.5 A5:1 G5:.5 E5:.5 D5:1',
            'C5:.5 E5:.5 A5:1 G5:.5 E5:.5 C5:1',
            'D5:.5 F5:.5 A5:1 G5:.5 F5:.5 E5:1',
            'D5:.5 G5:.5 B5:1 A5:.5 G5:.5 D5:1',
            'E5:.5 G5:.5 C6:1 B5:.5 G5:.5 E5:1',
            'A5:.5 G5:.5 E5:1 D5:.5 C5:.5 A4:1',
            'D5:.5 F5:.5 A5:1 B5:.5 G5:.5 D5:1',
            'G5:.5 E5:.5 D5:1 C5:2'
        ],
        placing: [
            'E5:1 G5:1 R:2',
            'R:1 A5:1 G5:1 R:1',
            'R:2 F5:1 E5:1',
            'D5:2 R:2',
            'R:4',
            'E5:1 D5:1 R:2',
            'R:2 D5:1 F5:1',
            'E5:1 D5:1 C5:2',
            'E5:1 G5:1 R:2',
            'R:1 A5:1 G5:1 R:1',
            'R:2 F5:1 E5:1',
            'D5:2 R:2',
            'R:4',
            'R:4',
            'R:2 D5:1 R:1',
            'R:1 E5:1 D5:1 C5:1'
        ],
        running: [
            'E5:.5 R:.5 G5:.5 R:.5 A5:.5 R:.5 G5:.5 R:.5',
            'C5:.5 R:.5 E5:.5 R:.5 A5:.5 R:.5 G5:.5 R:.5',
            'D5:.5 R:.5 F5:.5 R:.5 A5:.5 R:.5 G5:.5 R:.5',
            'D5:.5 R:.5 G5:.5 R:.5 B5:.5 R:.5 A5:.5 R:.5',
            'E5:.5 R:.5 G5:.5 R:.5 C6:.5 R:.5 B5:.5 R:.5',
            'A5:.5 R:.5 G5:.5 R:.5 E5:.5 R:.5 D5:.5 R:.5',
            'D5:.5 R:.5 F5:.5 R:.5 A5:.5 R:.5 G5:.5 R:.5',
            'E5:.5 R:.5 D5:.5 R:.5 C5:1 R:1',
            'E5:.5 R:.5 G5:.5 R:.5 A5:.5 R:.5 G5:.5 R:.5',
            'C5:.5 R:.5 E5:.5 R:.5 A5:.5 R:.5 G5:.5 R:.5',
            'D5:.5 R:.5 F5:.5 R:.5 A5:.5 R:.5 G5:.5 R:.5',
            'D5:.5 R:.5 G5:.5 R:.5 B5:.5 R:.5 A5:.5 R:.5',
            'E5:.5 R:.5 G5:.5 R:.5 C6:.5 R:.5 B5:.5 R:.5',
            'A5:.5 R:.5 G5:.5 R:.5 E5:.5 R:.5 D5:.5 R:.5',
            'D5:.5 R:.5 F5:.5 R:.5 B5:.5 R:.5 G5:.5 R:.5',
            'G5:.5 R:.5 E5:.5 R:.5 D5:1 C5:1'
        ]
    };

    var CONFIG = {
        navigation: {
            label: 'Navigation — thème complet', beat: 0.88,
            leadVol: 0.28, arpVol: 0.055, bassVol: 0.15,
            leadType: 'triangle', arpType: 'sine',
            pattern: 'arpège lent : racine - quinte - tierce - quinte'
        },
        placing: {
            label: 'Placement — motif espacé', beat: 0.88,
            leadVol: 0.23, arpVol: 0.045, bassVol: 0.12,
            leadType: 'triangle', arpType: 'sine',
            pattern: 'arpège au début de chaque phrase de 4 mesures, basse tenue'
        },
        running: {
            label: 'Course — double tempo', beat: 0.44,
            leadVol: 0.22, arpVol: 0.04, bassVol: 0.14,
            leadType: 'triangle', arpType: 'square',
            pattern: 'arpège de croches + basse temps 1/3 + kick/hat discrets'
        }
    };

    function freq_midi(freq) {
        return Math.round(69 + 12 * Math.log(freq / 440) / Math.LN2);
    }
    function make_note(name, at, beats, voice, type, vol, gate, seconds) {
        var freq = name && name !== 'R' ? note_freq(name) : 0;
        return {
            n: freq ? name : null, m: freq ? freq_midi(freq) : null,
            f: freq, at: at, b: beats, voice: voice, type: type,
            vol: vol, gate: gate === undefined ? 0.8 : gate, seconds: seconds || 0
        };
    }
    function parse_lead(name, cfg) {
        var notes = [];
        LEAD[name].forEach(function(line, bar) {
            var at = bar * BEATS_PER_BAR;
            line.trim().split(/\s+/).forEach(function(tok) {
                var parts = tok.split(':');
                var beats = parseFloat(parts[1]);
                notes.push(make_note(parts[0], at, beats, 'lead', cfg.leadType, cfg.leadVol, 0.82));
                at += beats;
            });
        });
        return notes;
    }
    function each_segment(fn) {
        HARMONY.forEach(function(segments, bar) {
            var at = bar * BEATS_PER_BAR;
            segments.forEach(function(seg) {
                fn(seg, at, bar);
                at += seg.beats;
            });
        });
    }
    function build_bass(name, cfg) {
        var notes = [];
        each_segment(function(seg, at) {
            var chord = CHORDS[seg.chord];
            if (name === 'running') {
                for (var offset = 0; offset < seg.beats; offset += 2) {
                    notes.push(make_note(chord.bass, at + offset, 1, 'bass', 'sine', cfg.bassVol, 0.78));
                }
            } else {
                notes.push(make_note(chord.bass, at, seg.beats, 'bass', 'sine', cfg.bassVol, 0.94));
            }
        });
        return notes;
    }
    function build_arp(name, cfg) {
        var notes = [];
        each_segment(function(seg, at, bar) {
            if (name === 'placing' && bar % 4 !== 0) { return; }
            var chord = CHORDS[seg.chord];
            if (name === 'running') {
                var count = seg.beats * 2;
                for (var i = 0; i < count; i++) {
                    notes.push(make_note(chord.fast[i % 4], at + i * 0.5, 0.5,
                        'harmony', cfg.arpType, cfg.arpVol, 0.62));
                }
            } else {
                var pattern = name === 'placing' ? chord.fast : chord.slow;
                for (var q = 0; q < seg.beats; q++) {
                    notes.push(make_note(pattern[q % 4], at + q, 1,
                        'harmony', cfg.arpType, cfg.arpVol, 0.68));
                }
            }
        });
        return notes;
    }
    function build_perc(name) {
        var notes = [];
        if (name !== 'running') { return notes; }
        for (var bar = 0; bar < TOTAL_BARS; bar++) {
            var at = bar * BEATS_PER_BAR;
            [0, 2].forEach(function(offset) {
                var kick = make_note(null, at + offset, 0.25, 'tick', 'sine', 0.045, 1, 0.09);
                kick.f = 90;
                notes.push(kick);
            });
            [0.5, 1.5, 2.5, 3.5].forEach(function(offset) {
                var hat = make_note(null, at + offset, 0.125, 'tick', 'triangle', 0.016, 1, 0.025);
                hat.f = 3000;
                notes.push(hat);
            });
        }
        return notes;
    }
    function sounding(notes) {
        return notes.filter(function(n) { return n.f > 0; });
    }
    function build_context(name) {
        var cfg = CONFIG[name];
        var lead = parse_lead(name, cfg);
        var bass = build_bass(name, cfg);
        var arp = build_arp(name, cfg);
        var perc = build_perc(name);
        var totalBeats = TOTAL_BARS * BEATS_PER_BAR;
        var pitches = sounding(lead).map(function(n) { return n.m; });
        var events = [];
        [lead, arp, bass, perc].forEach(function(track, trackIndex) {
            sounding(track).forEach(function(n) {
                n.order = trackIndex;
                events.push(n);
            });
        });
        events.sort(function(a, b) { return a.at - b.at || a.order - b.order; });
        return {
            name: name, label: cfg.label, pattern: cfg.pattern,
            beatSeconds: cfg.beat, bpm: 60 / cfg.beat,
            beats: totalBeats, totalBeats: totalBeats,
            durationSeconds: totalBeats * cfg.beat,
            coreSeconds: 8 * BEATS_PER_BAR * cfg.beat,
            score: lead, bass: bass, arp: arp, perc: perc,
            lo: Math.min.apply(null, pitches), hi: Math.max.apply(null, pitches),
            leadNotes: sounding(lead).length, arpNotes: arp.length,
            bassNotes: bass.length, percNotes: perc.length,
            events: events
        };
    }
    var CONTEXTS = {};
    ORDER.forEach(function(name) { CONTEXTS[name] = build_context(name); });
    var current_name = 'navigation';

    /* ---------- audio graph ---------- */
    var active = null, event_ptr = 0, loop_index = 0, music_origin = 0;
    var VOICE_NAMES = ['lead', 'harmony', 'tick', 'bass'];
    var voice_bus = null;
    var voice_gain_values = { lead: 1, harmony: 1, tick: 1, bass: 1 };
    var music_voices = [];

    // null until title boot or the first user gesture. Autoplay policy may
    // leave the context suspended even after it has been created.
    function ac() { return ctx; }

    // Safe to call at title boot and from pointer/key gestures. Returns a
    // promise settling after resume(); music starts only once ctx is running.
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
            voice_bus = {};
            VOICE_NAMES.forEach(function(v) {
                var g = ctx.createGain();
                g.gain.value = voice_gain_values[v];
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
        if (ctx.state === 'running') {
            if (music_on) { start_music(); }
        } else {
            ready.then(function() {
                if (music_on && ctx.state === 'running') { start_music(); }
            });
        }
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
    function coin_freq(tier) { return tier === 3 ? 1568 : (tier === 2 ? 1174.7 : 880); }

    // Pure SFX entry point for the dev gallery. Game events use event() below,
    // which also selects the musical context before playing the same SFX.
    function sfx(kind, ev) {
        if (!ac() || ctx.state !== 'running') { return; }
        var t = ctx.currentTime;
        switch (kind) {
            case 'move':
                blip(340, 0.05, 'triangle', 0.12);
                if (ev && ev.turn >= 0) { blip(520, 0.06, 'triangle', 0.16); }
                if (ev && ev.carrot) {
                    blip(180, 0.09, 'square', 0.12, 120);
                    tone(880, t + 0.07, 0.16, 'sine', 0.2, sfx_gain);
                }
                if (ev && ev.coin && sound_on) {
                    var f = coin_freq(ev.coin);
                    tone(f, t, 0.12, 'sine', 0.22, sfx_gain);
                    tone(f * 1.5, t + 0.08, 0.14, 'sine', 0.18, sfx_gain);
                }
                if (ev && ev.vegetable) { veg_jingle(t); }
                if (ev && ev.aimant_coins && sound_on) {
                    for (var ai = 0; ai < ev.aimant_coins.length; ai++) {
                        tone(coin_freq(ev.aimant_coins[ai].tier), t + 0.05 * ai, 0.1, 'sine', 0.14, sfx_gain);
                    }
                }
                if (ev && ev.katana && ev.katana.cut.length) { cut(); }
                break;
            case 'bounce':
                blip(300, 0.16, 'sawtooth', 0.14, 110);
                break;
            case 'toggle':
                if (sound_on) {
                    blip(140, 0.12, 'square', 0.2, 90);
                    tone(520, t + 0.1, 0.1, 'triangle', 0.14, sfx_gain);
                }
                break;
            case 'auto_launch':
                if (sound_on) { blip(240, 0.22, 'sawtooth', 0.12, 620); }
                break;
            case 'poof':
                if (sound_on) {
                    blip(520, 0.16, 'sine', 0.16, 150);
                    tone(280, t + 0.06, 0.14, 'triangle', 0.1, sfx_gain, 110);
                }
                break;
            case 'lost':
                if (sound_on) {
                    tone(392, t, 0.18, 'triangle', 0.2, sfx_gain);
                    tone(330, t + 0.16, 0.18, 'triangle', 0.2, sfx_gain);
                    tone(262, t + 0.32, 0.3, 'triangle', 0.22, sfx_gain);
                }
                break;
            case 'mine':
            case 'mine_boom':
                if (sound_on) {
                    tone(95, t, 0.5, 'sine', 0.5, sfx_gain, 38);
                    tone(240, t, 0.3, 'sawtooth', 0.2, sfx_gain, 60);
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

    function event(kind, ev) {
        if (kind === 'launch' || kind === 'auto_launch') { set_context('running'); }
        else if (kind === 'poof') { set_context('placing'); }
        else if (kind === 'won' || kind === 'lost') { set_context('navigation'); }
        sfx(kind, ev);
    }

    function click() { blip(660, 0.05, 'sine', 0.15); }
    function place() { blip(440, 0.06, 'square', 0.1, 520); }
    function remove() { blip(330, 0.06, 'square', 0.1, 260); }
    function launch_sfx() { blip(240, 0.22, 'sawtooth', 0.12, 620); }
    function cut() { blip(1250, 0.09, 'sawtooth', 0.12, 480); blip(700, 0.07, 'triangle', 0.12, 350); }
    function buy() {
        if (!ac() || ctx.state !== 'running' || !sound_on) { return; }
        var t = ctx.currentTime;
        tone(1318.5, t, 0.1, 'sine', 0.22, sfx_gain);
        tone(1760, t + 0.08, 0.16, 'sine', 0.2, sfx_gain);
        tone(2093, t + 0.2, 0.28, 'triangle', 0.15, sfx_gain);
    }
    function veg_jingle(t) {
        if (!sound_on) { return; }
        var notes = [1046.5, 1318.5, 1568, 2093];
        for (var i = 0; i < notes.length; i++) {
            tone(notes[i], t + i * 0.06, 0.18, 'sine', 0.2, sfx_gain);
        }
        tone(2637, t + 0.26, 0.3, 'triangle', 0.14, sfx_gain);
    }

    /* ---------- context scheduler ---------- */
    function music_emit(voice, freq, t0, dur, type, vol) {
        tone(freq, t0, dur, type, vol, voice_bus ? voice_bus[voice] : music_gain);
    }
    function event_time() {
        return music_origin + (loop_index * active.totalBeats + active.events[event_ptr].at) * active.beatSeconds;
    }
    function schedule() {
        if (!ctx || !active) { return; }
        var now = ctx.currentTime, horizon = now + 0.7, guard = 0;
        // After a large forward clock jump (suspended context resumed,
        // throttled tab), whole loops may have expired. Discard them
        // arithmetically instead of walking every expired event one at a
        // time: every event of an expired loop fails the t >= now - 0.02
        // check below, so skipping them loses nothing.
        var loop_seconds = active.totalBeats * active.beatSeconds;
        var last_expired = Math.floor((now - 0.02 - music_origin) / loop_seconds) - 1;
        if (loop_index <= last_expired) {
            loop_index = last_expired + 1;
            event_ptr = 0;
        }
        while (active.events.length && event_time() < horizon && guard++ < 4096) {
            var ev = active.events[event_ptr];
            var t = event_time();
            // After a suspended context resumes, skip old events instead of
            // releasing a burst of late notes into the present.
            if (t >= now - 0.02) {
                var dur = ev.seconds || ev.b * active.beatSeconds * ev.gate;
                music_emit(ev.voice, ev.f, t, dur, ev.type, ev.vol);
            }
            event_ptr++;
            if (event_ptr >= active.events.length) { event_ptr = 0; loop_index++; }
        }
    }
    function start_music() {
        if (!ac() || ctx.state !== 'running' || music_timer) { return; }
        active = CONTEXTS[current_name];
        event_ptr = 0;
        loop_index = 0;
        music_origin = ctx.currentTime + 0.1;
        music_timer = setInterval(schedule, 100);
        schedule();
    }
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
        active = null;
        event_ptr = 0;
        loop_index = 0;
        silence_music();
    }
    function set_sound(on) { sound_on = !!on; }

    function context_info() {
        return ORDER.map(function(name) {
            var c = CONTEXTS[name];
            return {
                name: name, label: c.label, pattern: c.pattern,
                beatSeconds: c.beatSeconds, bpm: c.bpm,
                beats: c.beats, totalBeats: c.totalBeats,
                durationSeconds: c.durationSeconds, coreSeconds: c.coreSeconds,
                leadNotes: c.leadNotes, arpNotes: c.arpNotes,
                bassNotes: c.bassNotes, percNotes: c.percNotes
            };
        });
    }
    function current_context() { return current_name; }
    function set_context(name) {
        if (!CONTEXTS[name]) { return false; }
        if (name === current_name) { return true; }
        current_name = name;
        if (music_timer) { stop_music(); start_music(); }
        return true;
    }
    // Existing UI hook: menus use navigation; entering a level starts placing.
    function set_level(active) { return set_context(active ? 'placing' : 'navigation'); }
    function set_music(on) {
        music_on = !!on;
        if (music_on) { start_music(); } else { stop_music(); }
    }

    return {
        unlock: unlock,
        event: event,
        sfx: sfx,
        click: click,
        place: place,
        remove: remove,
        launch_run: launch_sfx,
        cut: cut,
        buy: buy,
        set_sound: set_sound,
        set_music: set_music,
        set_context: set_context,
        set_level: set_level,
        current_context: current_context,
        context_info: context_info,
        start_music: start_music,
        stop_music: stop_music,
        // Raw score data for the dev gallery and headless tests.
        _music: { note_freq: note_freq, order: ORDER, contexts: CONTEXTS },
        _dev: {
            running: function() { return !!ctx && ctx.state === 'running'; },
            state: function() { return ctx ? ctx.state : 'none'; },
            now: function() { return ctx ? ctx.currentTime : 0; },
            note: function(voice, freq, t0, dur, type, vol) {
                if (!ctx || ctx.state !== 'running') { return false; }
                var dest = (voice && voice_bus && voice_bus[voice]) ? voice_bus[voice] : music_gain;
                tone(freq, t0, dur, type, vol, dest);
                return true;
            },
            music_beat: function() {
                if (!ctx || ctx.state !== 'running' || !music_timer || !active) { return -1; }
                if (ctx.currentTime < music_origin) { return 0; }
                return ((ctx.currentTime - music_origin) / active.beatSeconds) % active.totalBeats;
            },
            set_voice_gain: function(voice, g) {
                if (VOICE_NAMES.indexOf(voice) >= 0) {
                    voice_gain_values[voice] = Math.max(0, Math.min(2, +g || 0));
                    if (voice_bus) { voice_bus[voice].gain.value = voice_gain_values[voice]; }
                }
            },
            silence_music: silence_music
        }
    };
})();
