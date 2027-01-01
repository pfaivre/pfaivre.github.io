import { ORDER, VOICE_NAMES, VOICES, NOISE_RECIPES, ECHO_FEEDBACK, ECHO_CUTOFF, ECHO_OUTPUT } from './score-data.mjs';
import { note_freq, CONTEXTS, FANFARE_SCORE } from './score.mjs';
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
    var echo_in = null, echo_delay = null, echo_fb = null,
        echo_filter = null, echo_out = null, echo_send = null;
    var noise_buf = null, voice_lfos = null, pulse_waves = {};
    // Set while the post-fanfare silence lasts: start_music refuses to run,
    // and only the next context selection (set_context — closing the level,
    // replaying, launching) clears it and resumes the music.
    var resume_pending = false;

    var current_name = 'navigation';

    var active = null, event_ptr = 0, loop_index = 0, music_origin = 0;
    var voice_bus = null;
    var voice_gain_values = {};
    VOICE_NAMES.forEach(function(v) { voice_gain_values[v] = 1; });
    var music_voices = [];

    // null until title boot or the first user gesture. Autoplay policy may
    // leave the context suspended even after it has been created.
    function ac() { return ctx; }
    // Scheduling is allowed on a running context, and on a suspended
    // OfflineAudioContext — offline rendering schedules into the suspended
    // context before startRendering (debug gallery waveform renders). A
    // suspended realtime context stays refused (autoplay policy).
    function schedulable() {
        if (!ctx) { return false; }
        if (ctx.state === 'running') { return true; }
        return ctx.state === 'suspended' && typeof ctx.startRendering === 'function';
    }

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
        // An OfflineAudioContext is suspended until startRendering by
        // design (debug gallery waveform renders); resume() would reject,
        // so only realtime contexts are resumed here.
        if (ctx.state === 'suspended' && typeof ctx.startRendering !== 'function') {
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
        if (!schedulable()) { return; }
        tone(freq, ctx.currentTime, dur, type || 'sine', vol || 0.25, sfx_gain, slide_to);
    }
    function coin_freq(tier) { return tier === 3 ? 1568 : (tier === 2 ? 1174.7 : 880); }

    // Every sound effect plays through this single entry point, by kind —
    // UI sounds (click, place, remove, buy, cut, launch) and game-event
    // sounds (move, bounce, toggle, poof, lost, mine, wall...) alike.
    function sfx(kind, ev) {
        if (!schedulable()) { return; }
        var t = ctx.currentTime;
        switch (kind) {
            case 'click':
                blip(660, 0.05, 'sine', 0.15);
                break;
            case 'place':
                blip(440, 0.06, 'square', 0.1, 520);
                break;
            case 'remove':
                blip(330, 0.06, 'square', 0.1, 260);
                break;
            case 'buy':
                tone(1318.5, t, 0.1, 'sine', 0.22, sfx_gain);
                tone(1760, t + 0.08, 0.16, 'sine', 0.2, sfx_gain);
                tone(2093, t + 0.2, 0.28, 'triangle', 0.15, sfx_gain);
                break;
            case 'cut':
                blip(1250, 0.09, 'sawtooth', 0.12, 480);
                blip(700, 0.07, 'triangle', 0.12, 350);
                break;
            case 'launch':
            case 'auto_launch':
                blip(240, 0.22, 'sawtooth', 0.12, 620);
                break;
            // One game step arrives as a single composite 'move' event — the
            // core attaches every side effect to it so the renderer, the
            // mirror and the sound stay in sync — so this case only fans
            // out: one kind per effect, each auditionable on its own.
            case 'move':
                sfx('step');
                if (ev && ev.turn >= 0) { sfx('turn'); }
                if (ev && ev.toggle) { sfx('toggle', ev); }
                if (ev && ev.carrot) { sfx('carrot'); }
                if (ev && ev.coin) { sfx('coin', ev); }
                if (ev && ev.vegetable) { sfx('vegetable'); }
                if (ev && ev.aimant_coins) { sfx('aimant', ev); }
                if (ev && ev.mines_armed && ev.mines_armed.length) { sfx('mine_arm'); }
                if (ev && ev.katana && ev.katana.cut.length) { sfx('cut'); }
                break;
            case 'step':
                blip(340, 0.05, 'triangle', 0.12);
                break;
            case 'turn':
                blip(520, 0.06, 'triangle', 0.16);
                break;
            case 'carrot':
                blip(180, 0.09, 'square', 0.12, 120);
                tone(880, t + 0.07, 0.16, 'sine', 0.2, sfx_gain);
                break;
            case 'coin':
                if (!ev || !ev.coin) { break; }
                var f = coin_freq(ev.coin);
                tone(f, t, 0.12, 'sine', 0.22, sfx_gain);
                tone(f * 1.5, t + 0.08, 0.14, 'sine', 0.18, sfx_gain);
                break;
            case 'vegetable':
                veg_jingle(t);
                break;
            case 'aimant':
                if (!ev || !ev.aimant_coins) { break; }
                for (var ai = 0; ai < ev.aimant_coins.length; ai++) {
                    tone(coin_freq(ev.aimant_coins[ai].tier), t + 0.05 * ai, 0.1, 'sine', 0.14, sfx_gain);
                }
                break;
            case 'bounce':
                blip(300, 0.16, 'sawtooth', 0.14, 110);
                break;
            case 'toggle':
                blip(140, 0.12, 'square', 0.2, 90);
                tone(520, t + 0.1, 0.1, 'triangle', 0.14, sfx_gain);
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
            case 'mine_arm':
                // Arming a mine: a safety tick then a locking clack — short,
                // high and mechanical, distinct from the explosion's low boom
                // and the wall toggle's clunk.
                tone(988, t, 0.03, 'square', 0.09, sfx_gain);
                tone(392, t + 0.06, 0.08, 'square', 0.14, sfx_gain, 262);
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
        }
    }

    function event(kind, ev) {
        if (kind === 'launch' || kind === 'auto_launch') { set_context('running'); }
        else if (kind === 'poof') { set_context('placing'); }
        else if (kind === 'won') { play_fanfare(); }
        else if (kind === 'lost') { set_context('navigation'); }
        if (kind !== 'won') { sfx(kind, ev); }
    }

    function veg_jingle(t) {
        var notes = [1046.5, 1318.5, 1568, 2093];
        for (var i = 0; i < notes.length; i++) {
            tone(notes[i], t + i * 0.06, 0.18, 'sine', 0.2, sfx_gain);
        }
        tone(2637, t + 0.26, 0.3, 'triangle', 0.14, sfx_gain);
    }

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
    // Sounding duration of a score event: fixed-length percussion or gated note.
    function event_dur(ev, score) {
        return ev.seconds || ev.b * score.beatSeconds * ev.gate;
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
                music_emit(ev, t, event_dur(ev, active));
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
    // Stop and disconnect every voice LFO (arrangement or fanfare).
    function stop_voice_lfos() {
        if (!voice_lfos) { return; }
        var t = ctx ? ctx.currentTime : 0;
        VOICE_NAMES.forEach(function(v) {
            if (voice_lfos[v]) {
                try { voice_lfos[v].stop(t); } catch (e) { /* already stopped */ }
                try { voice_lfos[v].disconnect(); } catch (e2) { /* already disconnected */ }
            }
        });
        voice_lfos = null;
    }
    // Prepare the shared music path for a standalone instrument audition:
    // the demo phrase must sound like the voice's recipe (echo send, delay
    // time, vibrato LFO) without starting any score scheduler. The echo
    // chain and the LFOs otherwise only exist while a score runs, and
    // stop_music fades the echo output — both are restored here.
    function prepare_audition_path(voice) {
        var spec = (active && active.voices[voice]) || VOICES[voice];
        var t = ctx.currentTime;
        if (!echo_send) { build_echo(); }
        if (echo_send) {
            echo_send[voice].gain.setValueAtTime(spec ? spec.echo : 0, t);
            if (echo_delay) {
                var secs = (active && active.echoSeconds) ||
                    (CONTEXTS[current_name] && CONTEXTS[current_name].echoSeconds) || 0.25;
                echo_delay.delayTime.setValueAtTime(secs, t);
            }
        }
        if (echo_out) {
            try {
                if (echo_out.gain.cancelAndHoldAtTime) {
                    echo_out.gain.cancelAndHoldAtTime(t);
                    echo_out.gain.setValueAtTime(ECHO_OUTPUT, t);
                } else {
                    echo_out.gain.value = ECHO_OUTPUT;
                }
            } catch (e) { /* already open */ }
        }
        if (spec && spec.vibrato && !(voice_lfos && voice_lfos[voice])) {
            var vb = spec.vibrato;
            var lfo = ctx.createOscillator();
            lfo.type = 'sine';
            lfo.frequency.setValueAtTime(vb.rate, t);
            lfo.start(t);
            voice_lfos = voice_lfos || {};
            voice_lfos[voice] = lfo;
        }
    }
    // Transport start shared by every score: fresh echo chain, one vibrato
    // LFO per voice that uses it, echo sends from the score's voice recipes.
    // Looping scores run the lookahead scheduler; one-shot scores
    // (loop: false) are short, so every event goes on the timeline up front
    // and the transport stays idle afterwards — no repeat. An optional
    // fromBeat seeks: the origin shifts back so that beat lands at the
    // start, and earlier events are skipped in the first pass (the debug
    // gallery's click-to-play).
    function start_score(score, fromBeat) {
        active = score;
        event_ptr = 0;
        loop_index = 0;
        music_origin = ctx.currentTime + 0.1;
        var seek = fromBeat || 0;
        if (seek < 0) { seek = 0; }
        if (seek >= score.totalBeats) { seek = score.totalBeats - 0.001; }
        if (seek > 0) {
            music_origin -= seek * score.beatSeconds;
            while (event_ptr < score.events.length && score.events[event_ptr].at < seek) { event_ptr++; }
            // Seeking past the last event wraps to the next loop downbeat.
            if (event_ptr >= score.events.length) { event_ptr = 0; loop_index = 1; }
        }
        // Fresh echo chain: no stale tail from the previous score or
        // session bleeds into this one.
        teardown_echo();
        build_echo();
        // One vibrato LFO per voice that uses it in this score; the
        // per-note depth gains tap into it (created in music_tone()). Any
        // previous LFOs (e.g. the previous score's) are stopped first.
        stop_voice_lfos();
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
        if (score.loop === false) {
            score.events.forEach(function(ev) {
                if (ev.at < seek) { return; }
                music_emit(ev, music_origin + ev.at * score.beatSeconds, event_dur(ev, score));
            });
            event_ptr = score.events.length;
            return;
        }
        music_timer = setIntervalImpl(schedule, 100);
        schedule();
    }
    function start_music(fromBeat) {
        if (!ac() || ctx.state !== 'running' || music_timer) { return; }
        if (resume_pending) { return; }
        start_score(CONTEXTS[current_name], fromBeat);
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
        stop_voice_lfos();
        silence_music();
    }

    // One-shot win fanfare: stops the background music and plays the composed
    // jingle — a score like the arrangements, except loop: false — through
    // the same transport start. The music then stays silent until the next
    // context selection — closing the level, replaying, launching — resumes
    // it (see set_context). The music toggle governs the fanfare like any
    // music.
    function play_fanfare(fromBeat) {
        if (!music_on || !schedulable()) { return; }
        resume_pending = true;
        stop_music();
        start_score(FANFARE_SCORE, fromBeat);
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
    function set_context(name, fromBeat) {
        if (!CONTEXTS[name]) { return false; }
        var changed = name !== current_name;
        current_name = name;
        // Post-fanfare silence: the next context selection — closing the
        // level, replaying, launching — is what resumes the music.
        if (resume_pending) {
            resume_pending = false;
            if (music_on) { start_music(fromBeat); }
            return true;
        }
        if (fromBeat !== undefined) {
            // Seek (debug gallery click-to-play): restart the arrangement
            // from the given beat.
            stop_music();
            if (music_on) { start_music(fromBeat); }
            return true;
        }
        if (music_timer && changed) { stop_music(); start_music(); }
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
        set_sound: set_sound,
        set_music: set_music,
        set_context: set_context,
        set_level: set_level,
        play_fanfare: play_fanfare,
        current_context: current_context,
        context_info: context_info,
        start_music: start_music,
        stop_music: stop_music,
        // Raw score data for the dev gallery and headless tests.
        _music: { note_freq: note_freq, order: ORDER, contexts: CONTEXTS, voices: VOICES,
            voiceNames: VOICE_NAMES, fanfare: FANFARE_SCORE },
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
            // Beat position inside the one-shot score (the win fanfare),
            // or -1 when it is not playing.
            fanfare_beat: function() {
                if (!ctx || ctx.state !== 'running' || !music_on || !resume_pending ||
                    !active || active.loop !== false) { return -1; }
                var t = ctx.currentTime - music_origin;
                if (t > active.totalBeats * active.beatSeconds) { return -1; }
                return Math.max(0, t) / active.beatSeconds;
            },
            set_voice_gain: function(voice, g) {
                if (VOICE_NAMES.indexOf(voice) >= 0) {
                    voice_gain_values[voice] = Math.max(0, Math.min(2, +g || 0));
                    if (voice_bus) { voice_bus[voice].gain.value = voice_gain_values[voice]; }
                }
            },
            // Current per-voice gain values (gallery self-checks and probes).
            voice_gains: function() {
                var out = {};
                VOICE_NAMES.forEach(function(v) { out[v] = voice_gain_values[v]; });
                return out;
            },
            // Audition an instrument: a short demo phrase through the music
            // path with the voice's recipe (the active score's merge when
            // one is playing, the base recipe otherwise). Used by the debug
            // gallery's voice board. Never starts the score transport — the
            // phrase plays even while the music is off, so the gallery can
            // hear one instrument without an arrangement alongside.
            audition: function(voice) {
                if (!ctx || ctx.state !== 'running') { return false; }
                if (VOICE_NAMES.indexOf(voice) < 0) { return false; }
                prepare_audition_path(voice);
                var t = ctx.currentTime + 0.05;
                var phrase = [523.25, 659.25, 783.99]; // C5 E5 G5
                for (var i = 0; i < phrase.length; i++) {
                    music_emit({ voice: voice, f: phrase[i], vol: 0.2 }, t + i * 0.16, 0.14);
                }
                return true;
            },
            silence_music: silence_music
        }
    };
}
