export function createAudio({
    AudioContext: AudioContextImpl = globalThis.AudioContext,
    webkitAudioContext: webkitAudioContextImpl = globalThis.webkitAudioContext,
    setInterval: setIntervalImpl = globalThis.setInterval.bind(globalThis),
    clearInterval: clearIntervalImpl = globalThis.clearInterval.bind(globalThis)
} = {}) {
    var ctx = null;
    var master = null, sfx_gain = null, music_gain = null;
    var sound_on = true, music_on = true;
    var music_timer = null;
    // SPC700-style music bus: filtered feedback delay (echo) fed by
    // per-voice sends, a shared white-noise buffer for percussion, and one
    // vibrato LFO per voice, created with each arrangement start.
    var ECHO_FEEDBACK = 0.32, ECHO_CUTOFF = 2600, ECHO_OUTPUT = 0.5;
    var echo_in = null, echo_delay = null, echo_fb = null,
        echo_filter = null, echo_out = null, echo_send = null;
    var noise_buf = null, voice_lfos = null, pulse_waves = {};

    var SEMI = { C: 0, 'C#': 1, D: 2, 'D#': 3, E: 4, F: 5, 'F#': 6, G: 7, 'G#': 8, A: 9, 'A#': 10, B: 11 };
    function note_freq(name) {
        if (name === 'R') { return 0; }
        var m = /^([A-G]#?)(\d)$/.exec(name);
        var midi = SEMI[m[1]] + (parseInt(m[2], 10) + 1) * 12;
        return 440 * Math.pow(2, (midi - 69) / 12);
    }

    var ORDER = ['navigation', 'placing', 'running'];
var VOICE_NAMES = ['lead', 'harmony', 'tick', 'bass'];
// SPC700-style voice recipes: duty-cycle pulse wave (Fourier PeriodicWave),
// ADSR envelope, vibrato (shared per-voice LFO into the note detune) and an
// echo send level into the music-bus feedback delay. CONFIG voice overrides
// merge field-wise, so an arrangement only repeats the fields it changes.
// Recipes are resolved at emission time from the active arrangement; score
// entries stay pure pitch/rhythm data.
var VOICES = {
    lead: {
        wave: 0.25, type: 'triangle',
        env: { a: 0.01, d: 0.09, s: 0.65, r: 0.15 },
        vibrato: { rate: 5.5, depth: 12, delay: 0.15, fade: 0.25 },
        echo: 0.35
    },
    harmony: {
        wave: 0.125, type: 'sine',
        env: { a: 0.005, d: 0.05, s: 0.55, r: 0.08 },
        vibrato: null,
        echo: 0.12
    },
    bass: {
        wave: null, type: 'triangle',
        env: { a: 0.005, d: 0.06, s: 0.85, r: 0.06 },
        vibrato: null,
        echo: 0
    },
    tick: {
        wave: null, type: 'sine',
        env: null,
        vibrato: null,
        echo: 0.08
    }
};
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
            leadVol: 0.24, arpVol: 0.085, bassVol: 0.22,
            voice: {},
            pattern: 'lead pulse 25 % vibrato écho, arpège lent racine - quinte - tierce - quinte, basse triangle'
        },
        placing: {
            label: 'Placement — motif espacé', beat: 0.88,
            leadVol: 0.20, arpVol: 0.075, bassVol: 0.18,
            voice: {},
            pattern: 'motif espacé, lead pulse 25 % vibrato écho, arpège en début de phrase, basse tenue'
        },
        running: {
            label: 'Course — double tempo', beat: 0.44,
            leadVol: 0.19, arpVol: 0.07, bassVol: 0.20,
            voice: {
                lead: { wave: 0.125,
                    vibrato: { rate: 6.5, depth: 14, delay: 0.1, fade: 0.18 } },
                harmony: { wave: 0.25 }
            },
            pattern: 'double tempo : lead pulse 12,5 % vibrato rapide, arpège de croches, basse temps 1/3, kick snare hat bruités'
        }
    };

    function freq_midi(freq) {
        return Math.round(69 + 12 * Math.log(freq / 440) / Math.LN2);
    }
    // Merge a VOICES recipe with the arrangement's CONFIG voice override.
    // Nested recipes (env, vibrato) merge field-wise so an arrangement only
    // repeats the fields it actually changes.
    function merge_voice(name, cfg) {
        var base = VOICES[name], over = (cfg.voice || {})[name] || {};
        var m = {};
        for (var k in base) { m[k] = base[k]; }
        for (var k2 in over) {
            var bv = base[k2], ov = over[k2];
            if (bv && ov && typeof bv === 'object' && typeof ov === 'object') {
                var merged = {};
                for (var k3 in bv) { merged[k3] = bv[k3]; }
                for (var k4 in ov) { merged[k4] = ov[k4]; }
                m[k2] = merged;
            } else {
                m[k2] = ov;
            }
        }
        return m;
    }
    // Score entries stay pure pitch/rhythm data: the voice recipe is
    // resolved at emission time from the active arrangement (music_tone),
    // never stamped onto the notes.
    function make_note(name, at, beats, voice, vol, gate, seconds) {
        var freq = name && name !== 'R' ? note_freq(name) : 0;
        return {
            n: freq ? name : null, m: freq ? freq_midi(freq) : null,
            f: freq, at: at, b: beats, voice: voice,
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
                notes.push(make_note(parts[0], at, beats, 'lead', cfg.leadVol, 0.82));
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
                    notes.push(make_note(chord.bass, at + offset, 1, 'bass', cfg.bassVol, 0.78));
                }
            } else {
                notes.push(make_note(chord.bass, at, seg.beats, 'bass', cfg.bassVol, 0.94));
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
                        'harmony', cfg.arpVol, 0.62));
                }
            } else {
                var pattern = name === 'placing' ? chord.fast : chord.slow;
                for (var q = 0; q < seg.beats; q++) {
                    notes.push(make_note(pattern[q % 4], at + q, 1,
                        'harmony', cfg.arpVol, 0.68));
                }
            }
        });
        return notes;
    }
    // Running percussion, SPC700 noise channel style: pitched kick with a
    // pitch drop on 1 and 3, bandpassed noise snare on 2 and 4, highpassed
    // noise hats on the offbeats. The nominal f keeps the score sortable and
    // auditable; the noise kind and slide are performance data resolved at
    // emission time (noise_hit / music_tone).
    function build_perc(name) {
        var notes = [];
        if (name !== 'running') { return notes; }
        for (var bar = 0; bar < TOTAL_BARS; bar++) {
            var at = bar * BEATS_PER_BAR;
            [0, 2].forEach(function(offset) {
                var kick = make_note(null, at + offset, 0.25, 'tick', 0.13, 1, 0.09);
                kick.f = 90;
                kick.slide_to = 42;
                notes.push(kick);
            });
            [1, 3].forEach(function(offset) {
                var snare = make_note(null, at + offset, 0.25, 'tick', 0.10, 1, 0.12);
                snare.f = 190;
                snare.noise = 'snare';
                notes.push(snare);
            });
            [0.5, 1.5, 2.5, 3.5].forEach(function(offset) {
                var hat = make_note(null, at + offset, 0.125, 'tick', 0.045, 1, 0.03);
                hat.f = 3000;
                hat.noise = 'hat';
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
        var specs = {};
        VOICE_NAMES.forEach(function(v) { specs[v] = merge_voice(v, cfg); });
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
            voices: specs, echoSeconds: cfg.beat / 2,
            lo: Math.min.apply(null, pitches), hi: Math.max.apply(null, pitches),
            leadNotes: sounding(lead).length, arpNotes: arp.length,
            bassNotes: bass.length, percNotes: perc.length,
            events: events
        };
    }
    var CONTEXTS = {};
    ORDER.forEach(function(name) { CONTEXTS[name] = build_context(name); });
    var current_name = 'navigation';

    var active = null, event_ptr = 0, loop_index = 0, music_origin = 0;
    var voice_bus = null;
    var voice_gain_values = { lead: 1, harmony: 1, tick: 1, bass: 1 };
    var music_voices = [];

    // null until title boot or the first user gesture. Autoplay policy may
    // leave the context suspended even after it has been created.
    function ac() { return ctx; }

    // Echo bus (SPC700 echo firmware shape): per-voice sends sum into a delay
    // whose output feeds back through a gain and is darkened by a lowpass
    // before rejoining the music bus. The chain is built fresh on every
    // arrangement start so no stale tail bleeds across switches, and faded
    // out on stop so muting silences buffered echoes immediately.
    function build_echo() {
        echo_in = ctx.createGain();
        echo_delay = ctx.createDelay(1);
        echo_fb = ctx.createGain();
        echo_fb.gain.value = ECHO_FEEDBACK;
        echo_filter = ctx.createBiquadFilter();
        echo_filter.type = 'lowpass';
        echo_filter.frequency.value = ECHO_CUTOFF;
        echo_out = ctx.createGain();
        echo_out.gain.value = ECHO_OUTPUT;
        echo_in.connect(echo_delay);
        echo_delay.connect(echo_fb);
        echo_fb.connect(echo_delay);
        echo_delay.connect(echo_filter);
        echo_filter.connect(echo_out);
        echo_out.connect(music_gain);
        echo_send = {};
        VOICE_NAMES.forEach(function(v) {
            var s = ctx.createGain();
            s.gain.value = 0;
            voice_bus[v].connect(s);
            s.connect(echo_in);
            echo_send[v] = s;
        });
    }
    function teardown_echo() {
        if (!echo_in) { return; }
        [echo_in, echo_delay, echo_fb, echo_filter, echo_out].forEach(function(n) {
            try { n.disconnect(); } catch (e) { /* already disconnected */ }
        });
        VOICE_NAMES.forEach(function(v) {
            if (echo_send && echo_send[v]) {
                try { voice_bus[v].disconnect(echo_send[v]); } catch (e) { /* already disconnected */ }
                try { echo_send[v].disconnect(); } catch (e2) { /* already disconnected */ }
            }
        });
        echo_in = null; echo_delay = null; echo_fb = null;
        echo_filter = null; echo_out = null; echo_send = null;
    }

    // Safe to call at title boot and from pointer/key gestures. Returns a
    // promise settling after resume(); music starts only once ctx is running.
    function unlock() {
        if (!ctx) {
            var AC = (typeof AudioContextImpl !== 'undefined') ? AudioContextImpl
                : (typeof webkitAudioContextImpl !== 'undefined' ? webkitAudioContextImpl : null);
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
            // Shared white-noise buffer for the noise percussion.
            noise_buf = ctx.createBuffer(1, Math.floor(ctx.sampleRate * 0.5), ctx.sampleRate);
            var nd = noise_buf.getChannelData(0);
            for (var ni = 0; ni < nd.length; ni++) { nd[ni] = Math.random() * 2 - 1; }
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

    // Duty-cycle pulse wave via Fourier coefficients (SPC700 pulse channels):
// harmonic n has amplitude (2 / n*pi) * sin(n*pi*duty). Cached per duty.
    function pulse_wave(duty) {
        if (pulse_waves[duty]) { return pulse_waves[duty]; }
        var N = 32;
        var real = new Float32Array(N + 1), imag = new Float32Array(N + 1);
        for (var n = 1; n <= N; n++) {
            real[n] = (2 / (n * Math.PI)) * Math.sin(n * Math.PI * duty);
        }
        pulse_waves[duty] = ctx.createPeriodicWave(real, imag);
        return pulse_waves[duty];
    }

    // SFX path: plain oscillators with the original fixed attack/decay curve.
    // Mute is enforced HERE, at the single SFX boundary: every effect
    // routes through tone() with the sfx_gain destination, so no call
    // site can bypass it (v60 thermos finding — the carrot chime
    // regressed exactly through an unguarded direct tone() call).
    function tone(freq, t0, dur, type, vol, dest, slide_to) {
        var d = dest || sfx_gain;
        if (d === sfx_gain && !sound_on) { return; }
        var o = ctx.createOscillator();
        var g = ctx.createGain();
        o.type = type;
        o.frequency.setValueAtTime(freq, t0);
        if (slide_to) { o.frequency.exponentialRampToValueAtTime(Math.max(30, slide_to), t0 + dur); }
        g.gain.setValueAtTime(0.0001, t0);
        g.gain.exponentialRampToValueAtTime(vol, t0 + 0.012);
        g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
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

    // Music voice renderer. The recipe is resolved here, once per emission,
    // from the active arrangement (active.voices) — score entries never
    // carry synthesis fields, so the two cannot drift apart. Synthesizes the
    // duty-cycle pulse wave, ADSR envelope, pitch slide and vibrato, and
    // disconnects the whole subgraph (both directions of the vibrato tap)
    // when the note ends.
    function music_tone(ev, t0, dur, dest) {
        var spec = (active && active.voices[ev.voice]) || VOICES[ev.voice];
        var o = ctx.createOscillator();
        var g = ctx.createGain();
        if (spec.wave) { o.setPeriodicWave(pulse_wave(spec.wave)); }
        else { o.type = spec.type; }
        o.frequency.setValueAtTime(ev.f, t0);
        if (ev.slide_to) { o.frequency.exponentialRampToValueAtTime(Math.max(30, ev.slide_to), t0 + dur); }
        var stop_at = t0 + dur + 0.05;
        if (spec.env) {
            // ADSR: attack to the peak, decay to the sustain level, hold
            // until the note-off, then release over e.r seconds.
            var e = spec.env;
            var sus = Math.max(0.0001, ev.vol * e.s);
            g.gain.setValueAtTime(0.0001, t0);
            g.gain.exponentialRampToValueAtTime(ev.vol, t0 + e.a);
            g.gain.exponentialRampToValueAtTime(sus, t0 + e.a + e.d);
            g.gain.setValueAtTime(sus, t0 + dur);
            g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur + e.r);
            stop_at = t0 + dur + e.r + 0.05;
        } else {
            g.gain.setValueAtTime(0.0001, t0);
            g.gain.exponentialRampToValueAtTime(ev.vol, t0 + 0.012);
            g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
        }
        o.connect(g);
        g.connect(dest);
        // Vibrato: the voice's shared LFO feeds a per-note depth gain into
        // the oscillator detune (cents), silent until the delay elapses then
        // fading in to the full depth.
        var vib_gain = null, lfo = null;
        if (spec.vibrato && voice_lfos && voice_lfos[ev.voice]) {
            var vb = spec.vibrato;
            lfo = voice_lfos[ev.voice];
            vib_gain = ctx.createGain();
            vib_gain.gain.setValueAtTime(0, t0);
            vib_gain.gain.setValueAtTime(0, t0 + vb.delay);
            vib_gain.gain.linearRampToValueAtTime(vb.depth, t0 + vb.delay + vb.fade);
            lfo.connect(vib_gain);
            vib_gain.connect(o.detune);
        }
        o.start(t0);
        o.stop(stop_at);
        var voice = { o: o, g: g };
        music_voices.push(voice);
        o.onended = function() {
            var i = music_voices.indexOf(voice);
            if (i >= 0) { music_voices.splice(i, 1); }
            try { o.disconnect(); } catch (e1) { /* already disconnected */ }
            try { g.disconnect(); } catch (e2) { /* already disconnected */ }
            if (vib_gain) {
                try { vib_gain.disconnect(); } catch (e3) { /* already disconnected */ }
                try { lfo.disconnect(vib_gain); } catch (e4) { /* already disconnected */ }
            }
        };
    }

    function blip(freq, dur, type, vol, slide_to) {
        if (!ac()) { return; }
        if (ctx.state !== 'running') { return; }
        tone(freq, ctx.currentTime, dur, type || 'sine', vol || 0.25, sfx_gain, slide_to);
    }
    function coin_freq(tier) { return tier === 3 ? 1568 : (tier === 2 ? 1174.7 : 880); }

    function sfx(kind, ev) {
        if (!ac() || ctx.state !== 'running') { return; }
        var t = ctx.currentTime;
        switch (kind) {
            case 'move':
                blip(340, 0.05, 'triangle', 0.12);
                if (ev && ev.turn >= 0) { blip(520, 0.06, 'triangle', 0.16); }
                if (ev && ev.toggle) { sfx('toggle', ev); }
                if (ev && ev.carrot) {
                    blip(180, 0.09, 'square', 0.12, 120);
                    tone(880, t + 0.07, 0.16, 'sine', 0.2, sfx_gain);
                }
                if (ev && ev.coin) {
                    var f = coin_freq(ev.coin);
                    tone(f, t, 0.12, 'sine', 0.22, sfx_gain);
                    tone(f * 1.5, t + 0.08, 0.14, 'sine', 0.18, sfx_gain);
                }
                if (ev && ev.vegetable) { veg_jingle(t); }
                if (ev && ev.aimant_coins) {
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
                blip(140, 0.12, 'square', 0.2, 90);
                tone(520, t + 0.1, 0.1, 'triangle', 0.14, sfx_gain);
                break;
            case 'auto_launch':
                blip(240, 0.22, 'sawtooth', 0.12, 620);
                break;
            case 'poof':
                blip(520, 0.16, 'sine', 0.16, 150);
                tone(280, t + 0.06, 0.14, 'triangle', 0.1, sfx_gain, 110);
                break;
            case 'lost':
                tone(392, t, 0.18, 'triangle', 0.2, sfx_gain);
                tone(330, t + 0.16, 0.18, 'triangle', 0.2, sfx_gain);
                tone(262, t + 0.32, 0.3, 'triangle', 0.22, sfx_gain);
                break;
            case 'mine':
            case 'mine_boom':
                tone(95, t, 0.5, 'sine', 0.5, sfx_gain, 38);
                tone(240, t, 0.3, 'sawtooth', 0.2, sfx_gain, 60);
                break;
            case 'wall':
            case 'off_grid':
            case 'loop':
                blip(220, 0.25, 'sawtooth', 0.14, 90);
                break;
            case 'won':
                var notes = [523.25, 659.25, 783.99, 1046.5, 1318.5];
                for (var i = 0; i < notes.length; i++) {
                    tone(notes[i], t + i * 0.09, 0.22, 'triangle', 0.22, sfx_gain);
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
        if (!ac() || ctx.state !== 'running') { return; }
        var t = ctx.currentTime;
        tone(1318.5, t, 0.1, 'sine', 0.22, sfx_gain);
        tone(1760, t + 0.08, 0.16, 'sine', 0.2, sfx_gain);
        tone(2093, t + 0.2, 0.28, 'triangle', 0.15, sfx_gain);
    }
    function veg_jingle(t) {
        var notes = [1046.5, 1318.5, 1568, 2093];
        for (var i = 0; i < notes.length; i++) {
            tone(notes[i], t + i * 0.06, 0.18, 'sine', 0.2, sfx_gain);
        }
        tone(2637, t + 0.26, 0.3, 'triangle', 0.14, sfx_gain);
    }

    // Noise percussion recipes (SPC700 noise channel approximation): the shared
    // white-noise buffer through a kind-specific filter and a fast decay
    // envelope. Unknown kinds are refused rather than silently rendered as
    // another instrument. Each hit disconnects its whole chain when ended.
    var NOISE_RECIPES = {
        hat: { filter: 'highpass', freq: 6500, q: 0 },
        snare: { filter: 'bandpass', freq: 1800, q: 0.9 }
    };
    function noise_hit(kind, t0, dur, vol, dest) {
        var recipe = NOISE_RECIPES[kind];
        if (!recipe) { return; }
        var src = ctx.createBufferSource();
        src.buffer = noise_buf;
        var f = ctx.createBiquadFilter();
        f.type = recipe.filter;
        f.frequency.value = recipe.freq;
        if (recipe.q) { f.Q.value = recipe.q; }
        var g = ctx.createGain();
        g.gain.setValueAtTime(vol, t0);
        g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
        src.connect(f);
        f.connect(g);
        g.connect(dest);
        src.start(t0);
        src.stop(t0 + dur + 0.02);
        var voice = { o: src, g: g };
        music_voices.push(voice);
        src.onended = function() {
            var i = music_voices.indexOf(voice);
            if (i >= 0) { music_voices.splice(i, 1); }
            try { src.disconnect(); } catch (e1) { /* already disconnected */ }
            try { f.disconnect(); } catch (e2) { /* already disconnected */ }
            try { g.disconnect(); } catch (e3) { /* already disconnected */ }
        };
    }

    function music_emit(ev, t0, dur) {
        var dest = voice_bus ? voice_bus[ev.voice] : music_gain;
        if (ev.noise) {
            noise_hit(ev.noise, t0, dur, ev.vol, dest);
            return;
        }
        music_tone(ev, t0, dur, dest);
    }
    function event_time() {
        return music_origin + (loop_index * active.totalBeats + active.events[event_ptr].at) * active.beatSeconds;
    }
    function schedule() {
        if (!ctx || !active) { return; }
        var now = ctx.currentTime, horizon = now + 0.7, guard = 0;
        var loop_seconds = active.totalBeats * active.beatSeconds;
        var last_expired = Math.floor((now - 0.02 - music_origin) / loop_seconds) - 1;
        if (loop_index <= last_expired) {
            loop_index = last_expired + 1;
            event_ptr = 0;
        }
        while (active.events.length && event_time() < horizon && guard++ < 4096) {
            var ev = active.events[event_ptr];
            var t = event_time();
            if (t >= now - 0.02) {
                var dur = ev.seconds || ev.b * active.beatSeconds * ev.gate;
                music_emit(ev, t, dur);
            }
            event_ptr++;
            if (event_ptr >= active.events.length) { event_ptr = 0; loop_index++; }
        }
    }
    // Echo sends and delay time follow the arrangement's voice recipes.
    function apply_echo(c) {
        if (!echo_send || !ctx) { return; }
        var t = ctx.currentTime;
        VOICE_NAMES.forEach(function(v) {
            var spec = c.voices[v];
            echo_send[v].gain.setValueAtTime(spec ? spec.echo : 0, t);
        });
        if (echo_delay && c.echoSeconds) {
            echo_delay.delayTime.setValueAtTime(c.echoSeconds, t);
        }
    }
    function start_music() {
        if (!ac() || ctx.state !== 'running' || music_timer) { return; }
        active = CONTEXTS[current_name];
        event_ptr = 0;
        loop_index = 0;
        music_origin = ctx.currentTime + 0.1;
        // Fresh echo chain: no stale tail from the previous arrangement or
        // session bleeds into this one.
        teardown_echo();
        build_echo();
        // One vibrato LFO per voice that uses it in this arrangement; the
        // per-note depth gains tap into it (created in music_tone()).
        voice_lfos = {};
        VOICE_NAMES.forEach(function(v) {
            var vb = active.voices[v] && active.voices[v].vibrato;
            if (!vb) { return; }
            var lfo = ctx.createOscillator();
            lfo.type = 'sine';
            lfo.frequency.setValueAtTime(vb.rate, ctx.currentTime);
            lfo.start(ctx.currentTime);
            voice_lfos[v] = lfo;
        });
        apply_echo(active);
        music_timer = setIntervalImpl(schedule, 100);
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
        if (music_timer) { clearIntervalImpl(music_timer); music_timer = null; }
        active = null;
        event_ptr = 0;
        loop_index = 0;
        // Fade the wet path so muting silences buffered echoes immediately;
        // the chain itself is torn down and rebuilt on the next start.
        if (ctx && echo_out) {
            var et = ctx.currentTime;
            try {
                if (echo_out.gain.cancelAndHoldAtTime) {
                    echo_out.gain.cancelAndHoldAtTime(et);
                    echo_out.gain.exponentialRampToValueAtTime(0.0001, et + 0.03);
                } else {
                    echo_out.gain.value = 0.0001;
                }
            } catch (e) { /* already faded */ }
        }
        if (voice_lfos) {
            var t = ctx ? ctx.currentTime : 0;
            VOICE_NAMES.forEach(function(v) {
                if (voice_lfos[v]) {
                    try { voice_lfos[v].stop(t); } catch (e) { /* already stopped */ }
                    try { voice_lfos[v].disconnect(); } catch (e2) { /* already disconnected */ }
                }
            });
            voice_lfos = null;
        }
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
        _music: { note_freq: note_freq, order: ORDER, contexts: CONTEXTS, voices: VOICES },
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
}
