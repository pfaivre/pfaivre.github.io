
test('audio: note_freq is exact (A4 = 440 Hz, octave = x2, rest = 0)', () => {
    const nf = E.AGAUDIO._music.note_freq;
    assertTrue(Math.abs(nf('A4') - 440) < 1e-9, 'A4 = 440 Hz');
    assertTrue(Math.abs(nf('A5') - 880) < 1e-9, 'A5 = 880 Hz (octave up = x2)');
    assertTrue(Math.abs(nf('A3') - 220) < 1e-9, 'A3 = 220 Hz (octave down = /2)');
    assertTrue(Math.abs(nf('C5') - 523.251) < 0.001, 'C5 ≈ 523.25 Hz');
    assertEqual(nf('R'), 0, 'rest = 0 Hz');
});

test('audio: context metadata exposes navigation, placing, and running', () => {
    const infos = E.AGAUDIO.context_info();
    assertDeepEqual(infos.map(i => i.name), ['navigation', 'placing', 'running']);
    assertEqual(E.AGAUDIO.current_context(), 'navigation', 'navigation is the default context');
    for (const info of infos) {
        const raw = E.AGAUDIO._music.contexts[info.name];
        assertEqual(info.beats, 64, info.name + ': sixteen bars');
        assertEqual(info.totalBeats, 64, info.name + ': total beats');
        assertEqual(info.leadNotes, raw.leadNotes, info.name + ': lead count');
        assertEqual(info.arpNotes, raw.arpNotes, info.name + ': arp count');
        assertEqual(info.bassNotes, raw.bassNotes, info.name + ': bass count');
        assertEqual(info.percNotes, raw.percNotes, info.name + ': percussion count');
    }
    assertTrue(Math.abs(infos[0].durationSeconds - 56.32) < 1e-9, 'navigation cycle = 56.32 s');
    assertTrue(Math.abs(infos[1].durationSeconds - 56.32) < 1e-9, 'placing cycle = 56.32 s');
    assertTrue(Math.abs(infos[2].durationSeconds - 28.16) < 1e-9, 'running cycle = 28.16 s');
    assertTrue(Math.abs(infos[2].beatSeconds * 0.5 - 0.22) < 1e-12,
        'running eighth note = one 220 ms cell');
});

test('audio: every lead is contiguous, in range, and all events are sorted', () => {
    for (const name of E.AGAUDIO._music.order) {
        const c = E.AGAUDIO._music.contexts[name];
        let expected = 0;
        for (const n of c.score) {
            assertEqual(n.at, expected, name + ': contiguous lead at beat ' + expected);
            expected += n.b;
            if (n.f > 0) {
                assertTrue(n.f > 100 && n.f < 5000,
                    name + ': lead frequency in range: ' + n.f.toFixed(1));
            }
        }
        assertEqual(expected, 64, name + ': lead fills sixteen bars');
        const extraNotes = (c.extra || []).reduce((sum, t) => sum + t.filter(n => n.f > 0).length, 0);
        assertEqual(c.events.length, c.leadNotes + c.arpNotes + c.bassNotes + c.percNotes + extraNotes,
            name + ': event count matches all layers, extras included');
        for (let i = 0; i < c.events.length; i++) {
            const n = c.events[i];
            assertTrue(n.at >= 0 && n.at < 64 && n.f > 0, name + ': event bounds');
            if (i > 0) { assertTrue(n.at >= c.events[i - 1].at, name + ': sorted events'); }
        }
    }
});

test('audio: layer counts and running grid match the auditioned score', () => {
    const C = E.AGAUDIO._music.contexts;
    const expected = {
        navigation: [91, 64, 18, 0],
        placing: [25, 16, 18, 0],
        running: [63, 128, 32, 128]
    };
    for (const name of Object.keys(expected)) {
        const c = C[name];
        assertDeepEqual([c.leadNotes, c.arpNotes, c.bassNotes, c.percNotes], expected[name],
            name + ': lead/arp/bass/percussion counts');
    }
    assertTrue(C.running.arp.every(n => n.b === 0.5 && Number.isInteger(n.at * 2)),
        'running arpeggio uses eighth-note slots');
    assertTrue(C.running.perc.length === 128 && C.navigation.perc.length === 0 && C.placing.perc.length === 0,
        'percussion belongs only to running');
    assertEqual(C.running.perc.filter(n => !n.noise).length, 32, 'pitched kicks on 1 and 3');
    assertEqual(C.running.perc.filter(n => n.noise === 'snare').length, 32, 'noise snares on 2 and 4');
    assertEqual(C.running.perc.filter(n => n.noise === 'hat').length, 64, 'noise hats on the offbeats');
    const placingStarts = [...new Set(C.placing.arp.map(n => n.at - (n.at % 4)))];
    assertDeepEqual(placingStarts, [0, 16, 32, 48], 'placing arpeggio only at four-bar phrase starts');
});

test('audio: the second eight-bar pass has an alternate ending', () => {
    function signature(c, startBar) {
        const start = startBar * 4;
        return c.score.filter(n => n.at >= start && n.at < start + 32)
            .map(n => [n.n, n.at - start, n.b]);
    }
    for (const name of E.AGAUDIO._music.order) {
        const c = E.AGAUDIO._music.contexts[name];
        assertTrue(JSON.stringify(signature(c, 0)) !== JSON.stringify(signature(c, 8)),
            name + ': varied repeat is not a literal copy');
    }
});

test('audio: game events and the existing set_level hook select contexts', () => {
    const A = E.AGAUDIO;
    A.set_context('navigation');
    A.set_level(true);
    assertEqual(A.current_context(), 'placing', 'entering a level selects placing');
    A.event('launch', {});
    assertEqual(A.current_context(), 'running', 'manual launch event selects running');
    A.event('poof', {});
    assertEqual(A.current_context(), 'placing', 'poof event returns to placing');
    A.event('auto_launch', {});
    assertEqual(A.current_context(), 'running', 'auto-launch event selects running');
    A.event('won', {});
    assertEqual(A.current_context(), 'running',
        'win keeps the context: the next music waits for the level to close');
    A.set_level(false);
    assertEqual(A.current_context(), 'navigation', 'closing the level selects navigation');
    A.set_level(true);
    A.event('lost', {});
    assertEqual(A.current_context(), 'navigation', 'loss resolves to navigation');
    A.set_level(false);
    assertEqual(A.current_context(), 'navigation', 'leaving a level selects navigation');
    A.set_context('placing');
    A.sfx('won', {});
    A.sfx('auto_launch', {});
    assertEqual(A.current_context(), 'placing', 'pure SFX audition does not change context');
    assertEqual(A.set_context('bogus'), false, 'unknown context rejected');
    assertEqual(A.current_context(), 'placing', 'rejected context leaves current unchanged');
    A.set_context('navigation');
});

function fake_audio(context, options) {
    options = options || {};
    const starts = [];        // oscillator starts {t, f, type, wave, id}
    const bufferStarts = [];  // noise buffer starts {t, id, filter, freq}
    const nodes = [];         // every created node/param { _id, kind, ... }
    const edges = [];         // connect() wiring { from, to } (node _ids)
    const sources = [];       // oscillators + buffer sources, for onended dispatch
    let ac_instance = null;
    let timer_fn = null, timer_id = null, next_id = 1, next_node = 1;
    function param(owner, name) {
        const p = {
            _id: next_node++, kind: 'param', owner: owner, name: name,
            value: 0, calls: [],
            setValueAtTime(v, t) { this.value = v; this.calls.push(['set', v, t]); },
            exponentialRampToValueAtTime(v, t) { this.value = v; this.calls.push(['exp', v, t]); },
            linearRampToValueAtTime(v, t) { this.value = v; this.calls.push(['lin', v, t]); },
            cancelAndHoldAtTime(v) { this.value = v; this.calls.push(['hold', v]); },
            // Value at a given time: the target of the last automation event
            // scheduled at or before t (a ramp target counts once reached).
            // Direct .value assignments are the fallback before any event.
            valueAt(t) {
                let v = this.value;
                for (const c of this.calls) {
                    if (c[2] !== undefined && c[2] <= t) { v = c[1]; }
                }
                return v;
            }
        };
        nodes.push(p);
        return p;
    }
    function node(kind, extra) {
        const n = Object.assign({
            _id: next_node++, kind: kind,
            connect(dest) { edges.push({ from: this._id, to: dest._id }); },
            disconnect(dest) {
                for (let i = edges.length - 1; i >= 0; i--) {
                    if (edges[i].from === this._id && (!dest || edges[i].to === dest._id)) {
                        edges.splice(i, 1);
                    }
                }
            }
        }, extra);
        nodes.push(n);
        return n;
    }
    class FakeAudioContext {
        constructor() {
            ac_instance = this;
            this.currentTime = 0;
            this.state = (options.suspended || options.offline) ? 'suspended' : 'running';
            this.destination = node('destination');
            this.sampleRate = 44100;
            if (options.offline) {
                // Duck-typed OfflineAudioContext: suspended until
                // startRendering, which unlock() must not resume().
                this.startRendering = function() { return Promise.resolve(null); };
            }
        }
        createGain() {
            const g = node('gain');
            g.gain = param(g, 'gain');
            return g;
        }
        createOscillator() {
            const o = node('osc', {
                type: 'sine', _wave: null, _stop: null, _ended: false,
                setPeriodicWave(w) { this._wave = w; this.type = 'custom'; },
                start(t) {
                    starts.push({ t: t, f: this.frequency.valueAt(t), type: this.type,
                        wave: this._wave ? this._wave._id : null, id: this._id });
                },
                stop(t) { this._stop = t; }
            });
            o.frequency = param(o, 'frequency');
            o.detune = param(o, 'detune');
            sources.push(o);
            return o;
        }
        createDelay(max) {
            const d = node('delay', { max: max });
            d.delayTime = param(d, 'delayTime');
            return d;
        }
        createBiquadFilter() {
            const f = node('filter', { type: 'lowpass' });
            f.frequency = param(f, 'frequency');
            f.Q = param(f, 'Q');
            return f;
        }
        createPeriodicWave(real, imag) {
            return node('wave', { real: Array.from(real), imag: Array.from(imag) });
        }
        createBuffer(ch, len, rate) {
            const data = new Float32Array(len);
            const b = { _id: next_node++, kind: 'buffer', numberOfChannels: ch,
                length: len, sampleRate: rate, getChannelData() { return data; } };
            nodes.push(b);
            return b;
        }
        createBufferSource() {
            const s = node('bufferSource', {
                buffer: null, _firstFilter: null, _stop: null, _ended: false,
                start(t) {
                    const f = this._firstFilter;
                    bufferStarts.push({ t: t, id: this._id,
                        filter: f ? f.type : null, freq: f ? f.frequency.value : null });
                },
                stop(t) { this._stop = t; }
            });
            const origConnect = s.connect;
            s.connect = function(dest) {
                if (!this._firstFilter && dest.kind === 'filter') { this._firstFilter = dest; }
                origConnect.call(this, dest);
            };
            sources.push(s);
            return s;
        }
        resume() {
            if (options.resumeThenable) { return options.resumeThenable; }
            this.state = 'running';
            return Promise.resolve();
        }
    }
    const A = E.createAudio({
        AudioContext: FakeAudioContext,
        setInterval: fn => { timer_fn = fn; timer_id = next_id++; return timer_id; },
        clearInterval: id => { if (id === timer_id) { timer_fn = null; timer_id = null; } }
    });
    A.set_context(context);
    A.unlock();
    return {
        A: A,
        ac: ac_instance,
        starts: starts,
        bufferStarts: bufferStarts,
        nodes: nodes,
        edges: edges,
        node(id) { return nodes.find(n => n._id === id); },
        out(id) { return edges.filter(e => e.from === id).map(e => e.to); },
        // Every scheduled source (oscillator or noise buffer), sorted by time.
        all_starts() {
            return starts.map(s => ({ t: s.t, src: 'osc', f: s.f, type: s.type }))
                .concat(bufferStarts.map(b => ({ t: b.t, src: 'noise', filter: b.filter })))
                .sort((a, b) => a.t - b.t);
        },
        set_now(t) {
            ac_instance.currentTime = t;
            // Advance the clock: sources whose stop time has passed fire
            // onended, like the real Web Audio lifecycle.
            for (const s of sources) {
                if (s._stop !== null && s._stop <= t && !s._ended) {
                    s._ended = true;
                    if (typeof s.onended === 'function') { s.onended(); }
                }
            }
        },
        pump() { if (timer_fn) { timer_fn(); } }
    };
}

test('audio: move events with a wall toggle route to the toggle sound', () => {
    const h = fake_audio('running');
    h.A.set_music(false);
    h.starts.length = 0;
    h.A.sfx('move', { toggle: { x: 1, y: 0, flipped: 2 } });
    assertDeepEqual(h.starts.map(n => n.f), [340, 140, 520]);
    assertDeepEqual(h.starts.map(n => n.t), [0, 0, 0.1]);
});

test('audio: carrot pickup respects mute and retains its enabled chime', () => {
    const h = fake_audio('running');
    h.A.set_music(false);
    h.A.set_sound(false);
    h.starts.length = 0;
    h.A.sfx('move', { carrot: true });
    assertEqual(h.starts.length, 0, 'muted carrot pickup emits no oscillators');
    h.A.set_sound(true);
    h.A.sfx('move', { carrot: true });
    assertDeepEqual(h.starts.map(n => n.f), [340, 180, 880]);
    assertDeepEqual(h.starts.map(n => n.t), [0, 0, 0.07]);
});

test('audio: mute is enforced at the single SFX boundary for every effect path', () => {
    // v60 thermos finding: mute guards lived at call sites, so a direct
    // tone() call (the carrot chime) could bypass them. tone() now refuses
    // to create oscillators for the sfx_gain destination while muted, which
    // covers every path — including the direct-tone ones (coin, aimant,
    // toggle, poof, lost, mine, won, buy, veg_jingle).
    const h = fake_audio('running');
    h.A.set_music(false);
    h.A.set_sound(false);
    h.starts.length = 0;
    const ev = { turn: 1, toggle: { x: 1, y: 0 }, carrot: true, coin: 2,
        vegetable: true, aimant_coins: [{ tier: 1 }, { tier: 3 }], katana: { cut: [1] } };
    ['move', 'step', 'turn', 'carrot', 'coin', 'vegetable', 'aimant',
        'bounce', 'toggle', 'auto_launch', 'poof', 'lost', 'mine', 'mine_arm', 'mine_boom',
        'wall', 'off_grid', 'loop', 'won'].forEach(kind => h.A.sfx(kind, ev));
    ['click', 'place', 'remove', 'launch', 'cut', 'buy'].forEach(kind => h.A.sfx(kind, {}));
    h.A.event('move', ev);
    assertEqual(h.starts.length, 0, 'no oscillator is created while muted, on any path');
    h.A.set_sound(true);
    h.A.sfx('lost', {});
    assertTrue(h.starts.length > 0, 'unmuting restores sound immediately');
});

test('audio: muting sound effects never mutes the music', () => {
    const h = fake_audio('running');
    h.A.set_sound(false);
    h.A.set_music(true);
    h.starts.length = 0;
    h.set_now(1);
    h.pump();
    assertTrue(h.starts.length > 0, 'music keeps scheduling while SFX are muted');
    h.A.set_music(false);
});

test('audio: shipped scheduler wraps every layer through two complete loops', () => {
    for (const name of E.AGAUDIO._music.order) {
        const h = fake_audio(name);
        const c = h.A._music.contexts[name];
        const origin = 0.1;
        assertTrue(h.starts.length > 0, name + ': initial lookahead schedules notes');
        const steps = Math.ceil((c.durationSeconds * 2 + 1) / 0.05);
        for (let i = 0; i <= steps; i++) {
            h.set_now(i * 0.05);
            h.pump();
        }
        const loopEnd = origin + c.durationSeconds * 2;
        const twoLoops = h.all_starts().filter(n => n.t >= origin - 1e-7 && n.t < loopEnd - 1e-7);
        assertEqual(twoLoops.length, c.events.length * 2,
            name + ': every layer event sounds once per loop for two loops');
        assertTrue(h.starts.some(n => n.t >= origin + c.durationSeconds),
            name + ': second loop reached');
        h.set_now(loopEnd + 0.11);
        const beat = h.A._dev.music_beat();
        assertTrue(Math.abs(beat - 0.11 / c.beatSeconds) < 1e-6,
            name + ': transport wraps at the loop boundary');
        h.A.set_music(false);
        assertEqual(h.A._dev.music_beat(), -1, name + ': stop silences transport');
        assertEqual(h.A.current_context(), name, name + ': stop preserves selected context');
    }
});

test('audio: scheduler discards expired loops arithmetically after a large clock jump', () => {
    for (const name of E.AGAUDIO._music.order) {
        const h = fake_audio(name);
        const c = h.A._music.contexts[name];
        const origin = 0.1;
        // Jump 100 complete loops forward, landing exactly on a downbeat —
        // what a suspended context resuming (or a throttled tab) looks like.
        // The scheduler must catch up in one pump, not walk every expired
        // event one at a time (guard-capped) over several calls.
        const jump = origin + 100 * c.durationSeconds;
        h.set_now(jump);
        const marked = h.all_starts().length;
        h.pump();
        const first = h.all_starts().slice(marked);
        assertTrue(first.length > 0,
            name + ': the first pump after a 100-loop jump schedules fresh notes');
        for (const n of first) {
            assertTrue(n.t >= jump - 0.02 - 1e-9 && n.t < jump + 0.7 + 1e-9,
                name + ': catch-up emits only inside [now - 0.02, now + 0.7)');
        }
        // Continuous pumping through two more loops must then reproduce the
        // score exactly: the catch-up loses no note and keeps the loop
        // ordering and seamlessness intact. Compared as sorted multisets:
        // several layers share a downbeat, and noise hits are buffer sources.
        const steps = Math.ceil((c.durationSeconds * 2) / 0.05);
        for (let i = 1; i <= steps; i++) {
            h.set_now(jump + i * 0.05);
            h.pump();
        }
        const key = (t, src, a, b) => t.toFixed(6) + '|' + src + '|' + a + '|' + (b === undefined ? '' : b);
        const expected = [];
        for (let loop = 100; loop < 102; loop++) {
            for (const ev of c.events) {
                const t = origin + (loop * 64 + ev.at) * c.beatSeconds;
                if (ev.noise) {
                    expected.push(key(t, 'noise', ev.noise === 'hat' ? 'highpass' : 'bandpass'));
                } else {
                    // The fake records the pitch at the start time; the
                    // oscillator type is resolved from the voice recipe.
                    const spec = c.voices[ev.voice];
                    expected.push(key(t, 'osc', ev.f, spec.wave ? 'custom' : spec.type));
                }
            }
        }
        const got = h.all_starts().slice(marked)
            .filter(n => n.t < jump + c.durationSeconds * 2 - 1e-7)
            .map(n => n.src === 'osc'
                ? key(n.t, 'osc', n.f, n.type)
                : key(n.t, 'noise', n.filter));
        assertDeepEqual(got.sort(), expected.sort(),
            name + ': every event sounds once per loop after the jump (times, sources, pitches)');
        h.A.set_music(false);
    }
});

test('audio: suspended unlock waits for running and never duplicates the scheduler', () => {
    let resolveResume;
    const thenable = {
        catch() { return this; },
        then(fn) { resolveResume = fn; }
    };
    const h = fake_audio('navigation', { suspended: true, resumeThenable: thenable });
    assertEqual(typeof resolveResume, 'function', 'unlock waits on the resume promise');
    assertEqual(h.starts.length, 0, 'no notes are scheduled while suspended');
    assertEqual(h.A._dev.music_beat(), -1, 'no transport runs while suspended');
    h.ac.state = 'running';
    resolveResume();
    assertTrue(h.starts.length > 0, 'notes start after resume reaches running');
    assertTrue(h.A._dev.music_beat() >= 0, 'transport starts after resume');
    const count = h.starts.length;
    h.A.unlock();
    assertEqual(h.starts.length, count, 'a repeated unlock does not duplicate the scheduler');
    h.A.set_music(false);
});

function near(a, b, eps) { return Math.abs(a - b) < (eps || 1e-9); }

test('audio: voice recipes live on the arrangement, score notes stay pure music data', () => {
    const C = E.AGAUDIO._music.contexts;
    const V = E.AGAUDIO._music.voices;
    assertDeepEqual(Object.keys(V).sort(), ['bass', 'counter', 'harmony', 'lead', 'pad', 'tick'],
        'six voice recipes');
    // The two extra instruments: counter (thin pulse, no vibrato) and pad
    // (soft sustained triangle).
    assertEqual(V.counter.type, 'square', 'counter is a square wave');
    assertEqual(V.counter.wave, null, 'counter uses no pulse wave');
    assertEqual(V.counter.vibrato, null, 'counter has no vibrato');
    assertEqual(V.pad.type, 'triangle', 'pad is a triangle');
    assertTrue(V.pad.env.a > V.lead.env.a, 'pad attacks slower than the lead');
    // Navigation recipes: lead pulse 25% + vibrato + ADSR, harmony 12.5%, bass triangle.
    const nav = C.navigation;
    assertEqual(nav.voices.lead.wave, 0.25, 'navigation lead is a 25% pulse wave');
    assertTrue(nav.voices.lead.env && nav.voices.lead.vibrato.rate === 5.5,
        'navigation lead recipe carries ADSR and 5.5 Hz vibrato');
    assertEqual(nav.voices.harmony.wave, 0.125, 'navigation harmony is a 12.5% pulse');
    assertEqual(nav.voices.harmony.vibrato, null, 'harmony has no vibrato');
    assertEqual(nav.voices.bass.type, 'triangle', 'bass is a triangle');
    assertEqual(nav.voices.bass.wave, null, 'bass has no pulse wave');
    // Running overrides merge field-wise: only the changed fields repeat.
    const run = C.running;
    assertEqual(run.voices.lead.wave, 0.125, 'running lead brightens to 12.5%');
    assertEqual(run.voices.lead.vibrato.rate, 6.5, 'running vibrato quickens to 6.5 Hz');
    assertDeepEqual(run.voices.lead.env, V.lead.env,
        'running lead inherits the base ADSR unchanged (field-wise merge)');
    assertEqual(run.voices.lead.echo, V.lead.echo, 'running lead inherits the echo send');
    assertEqual(run.voices.harmony.wave, 0.25, 'running harmony brightens to 25%');
    assertDeepEqual(run.voices.harmony.env, V.harmony.env, 'running harmony inherits the base ADSR');
    // Echo time is derived: one eighth note per arrangement.
    for (const name of E.AGAUDIO._music.order) {
        assertTrue(Math.abs(C[name].echoSeconds - C[name].beatSeconds / 2) < 1e-12,
            name + ': echo is one eighth note');
        assertDeepEqual(Object.keys(C[name].voices).sort(), ['bass', 'counter', 'harmony', 'lead', 'pad', 'tick'],
            name + ': merged recipes for all six voices');
    }
    // Score notes carry no synthesis fields: recipes resolve at emission.
    for (const name of E.AGAUDIO._music.order) {
        for (const ev of C[name].events) {
            assertTrue(!('wave' in ev) && !('env' in ev) && !('vib' in ev) && !('type' in ev),
                name + ': note at beat ' + ev.at + ' carries no synthesis fields');
        }
    }
    // Percussion performance data: pitched kick with a drop, noise kinds.
    const kicks = run.perc.filter(n => !n.noise);
    assertTrue(kicks.every(n => n.f === 90 && n.slide_to === 60),
        'kicks are pitched with a drop to 60 Hz');
    assertTrue(run.perc.filter(n => n.noise === 'snare').every(n => n.f === 190),
        'snares keep a nominal score pitch');
    assertTrue(run.perc.filter(n => n.noise === 'hat').every(n => n.f === 3000),
        'hats keep a nominal score pitch');
    const kinds = new Set(run.perc.map(n => n.noise).filter(Boolean));
    assertDeepEqual([...kinds].sort(), ['hat', 'snare'], 'noise kinds match the recipe table');
});

test('audio: ADSR envelope automation on a lead note (attack, decay, sustain, release)', () => {
    const h = fake_audio('navigation');
    const c = h.A._music.contexts.navigation;
    const ev = c.score[0]; // E5, half a beat at the loop start
    const t0 = 0.1; // music_origin
    const dur = ev.b * c.beatSeconds * ev.gate;
    const start = h.starts.find(s => near(s.t, t0) && near(s.f, ev.f));
    assertTrue(!!start, 'the first lead note is scheduled at the origin');
    assertEqual(start.type, 'custom', 'lead note plays through a periodic wave');
    const gain = h.node(h.out(start.id)[0]);
    assertEqual(gain.kind, 'gain', 'the oscillator feeds one gain envelope');
    const e = c.voices.lead.env;
    const sus = ev.vol * e.s;
    const calls = gain.gain.calls;
    assertEqual(calls.length, 5, 'five automation events: attack, decay, hold, release');
    assertDeepEqual(calls[0], ['set', 0.0001, t0], 'starts near zero');
    assertTrue(calls[1][0] === 'exp' && near(calls[1][1], ev.vol) && near(calls[1][2], t0 + e.a),
        'attack ramps to the peak over e.a');
    assertTrue(calls[2][0] === 'exp' && near(calls[2][1], sus) && near(calls[2][2], t0 + e.a + e.d),
        'decay falls to the sustain level over e.d');
    assertTrue(calls[3][0] === 'set' && near(calls[3][1], sus) && near(calls[3][2], t0 + dur),
        'sustain holds until the note-off');
    assertTrue(calls[4][0] === 'exp' && near(calls[4][1], 0.0001) && near(calls[4][2], t0 + dur + e.r),
        'release fades out over e.r');
    assertTrue(near(h.node(start.id)._stop, t0 + dur + e.r + 0.05),
        'the oscillator stops after the release tail');
    h.A.set_music(false);
});

test('audio: vibrato taps the shared voice LFO through a per-note fading depth gain', () => {
    const h = fake_audio('navigation');
    const c = h.A._music.contexts.navigation;
    const ev = c.score[0];
    // One LFO for the lead voice, started with the arrangement at rate 5.5 Hz.
    const lfoStart = h.starts.find(s => near(s.f, 5.5) && near(s.t, 0));
    assertTrue(!!lfoStart, 'the lead vibrato LFO starts with the arrangement');
    assertEqual(h.node(lfoStart.id).type, 'sine', 'the LFO is a sine');
    // The first lead note owns a depth gain wired LFO -> gain -> osc.detune.
    const noteStart = h.starts.find(s => near(s.t, 0.1) && near(s.f, ev.f));
    const vibGains = h.out(lfoStart.id).filter(gid => {
        const g = h.node(gid);
        return g.kind === 'gain' && h.out(gid).some(did => {
            const d = h.node(did);
            return d.kind === 'param' && d.name === 'detune' && d.owner._id === noteStart.id;
        });
    });
    assertEqual(vibGains.length, 1, 'exactly one depth gain feeds this note detune');
    const vib = h.node(vibGains[0]);
    const vb = c.voices.lead.vibrato;
    assertDeepEqual(vib.gain.calls, [
        ['set', 0, 0.1],
        ['set', 0, 0.1 + vb.delay],
        ['lin', vb.depth, 0.1 + vb.delay + vb.fade]
    ], 'depth stays silent during the delay then fades in linearly');
    // Bass notes never receive vibrato: no edge reaches their detune.
    const bassEv = c.bass[0];
    const bassStart = h.starts.find(s => near(s.t, 0.1) && near(s.f, bassEv.f));
    assertTrue(!!bassStart, 'the first bass note is scheduled');
    const bassDetuneFed = h.edges.some(e => {
        const d = h.node(e.to);
        return d.kind === 'param' && d.name === 'detune' && d.owner._id === bassStart.id;
    });
    assertEqual(bassDetuneFed, false, 'no vibrato wiring reaches the bass detune');
    h.A.set_music(false);
});

test('audio: the echo bus is a filtered feedback delay fed by per-voice sends', () => {
    const h = fake_audio('navigation');
    const delays = h.nodes.filter(n => n.kind === 'delay');
    assertEqual(delays.length, 1, 'exactly one echo delay on the music bus');
    const delay = delays[0];
    // Feedback loop: delay -> gain -> delay.
    const fbGain = h.out(delay._id).map(id => h.node(id))
        .find(n => n.kind === 'gain' && h.out(n._id).indexOf(delay._id) >= 0);
    assertTrue(!!fbGain, 'the delay output feeds back through a gain');
    assertTrue(near(fbGain.gain.value, 0.32), 'feedback gain is 0.32');
    // Darkening filter on the wet path: delay -> lowpass -> out gain.
    const wetFilter = h.out(delay._id).map(id => h.node(id))
        .find(n => n.kind === 'filter');
    assertTrue(!!wetFilter && wetFilter.type === 'lowpass', 'the wet path is lowpassed');
    assertTrue(near(wetFilter.frequency.value, 2600), 'cutoff at 2600 Hz');
    // One voice send per voice sums into the delay input, with the recipe
    // levels applied when the arrangement starts (navigation: lead 0.35,
    // harmony 0.12, tick 0.08, bass 0, counter 0.2, pad 0.25).
    const echoIn = h.nodes.filter(n => n.kind === 'gain' && h.out(n._id).indexOf(delay._id) >= 0 &&
        n !== fbGain)[0];
    assertTrue(!!echoIn, 'a sum gain feeds the delay input');
    const sends = h.nodes.filter(n => n.kind === 'gain' && h.out(n._id).indexOf(echoIn._id) >= 0);
    assertEqual(sends.length, E.AGAUDIO._music.voiceNames.length, 'one echo send per voice');
    const levels = sends.map(s => s.gain.calls.filter(c => c[0] === 'set').map(c => c[1])[0]).sort();
    assertDeepEqual(levels, [0, 0.08, 0.12, 0.2, 0.25, 0.35], 'send levels match the voice recipes');
    // The delay time is musical: one eighth note of the arrangement.
    const dtCalls = delay.delayTime.calls.filter(c => c[0] === 'set');
    assertTrue(dtCalls.some(c => near(c[1], 0.44)), 'navigation echo delay is 0.44 s');
    h.A.set_music(false);
});

test('audio: noise percussion routes through filtered buffer sources, kicks keep a pitch drop', () => {
    const h = fake_audio('running');
    const c = h.A._music.contexts.running;
    // Pump one full loop so every percussion event of the loop is emitted.
    const steps = Math.ceil(c.durationSeconds / 0.05);
    for (let i = 1; i <= steps; i++) { h.set_now(i * 0.05); h.pump(); }
    const loopEnd = 0.1 + c.durationSeconds;
    const inLoop = h.bufferStarts.filter(b => b.t >= 0.1 - 1e-7 && b.t < loopEnd - 1e-7);
    assertEqual(inLoop.filter(b => b.filter === 'highpass').length, 64, '64 highpassed hats per loop');
    assertEqual(inLoop.filter(b => b.filter === 'bandpass').length, 32, '32 bandpassed snares per loop');
    assertTrue(inLoop.every(b => near(b.freq, b.filter === 'highpass' ? 5000 : 1800)),
        'hat and snare filter frequencies match the recipes');
    // Kicks stay oscillator-based with the pitch drop automated. The fake
    // records the pitch at the start time (90 Hz), not the ramp target.
    const kicks = h.starts.filter(s => near(s.f, 90) && s.type === 'sine' &&
        s.t >= 0.1 - 1e-7 && s.t < loopEnd - 1e-7);
    assertEqual(kicks.length, 32, '32 pitched kicks per loop');
    const kick = h.node(kicks[0].id);
    assertTrue(kick.frequency.calls.some(call => call[0] === 'set' && near(call[1], 90)) &&
        kick.frequency.calls.some(call => call[0] === 'exp' && near(call[1], 60)),
        'the kick frequency drops from 90 Hz to 60 Hz');
    h.A.set_music(false);
});

test('audio: duty-cycle pulse waves use cached Fourier PeriodicWaves', () => {
    const h = fake_audio('navigation');
    const c = h.A._music.contexts.navigation;
    const ev = c.score[0];
    const start = h.starts.find(s => near(s.t, 0.1) && near(s.f, ev.f));
    assertEqual(start.type, 'custom', 'the lead oscillator is a custom periodic wave');
    assertTrue(!!start.wave, 'the start records its wave node');
    const wave = h.node(start.wave);
    assertEqual(wave.kind, 'wave', 'a periodic wave node was created');
    // Fourier coefficients of a 25% pulse: real[n] = (2 / n*pi) * sin(n*pi*0.25).
    for (let n = 1; n <= 8; n++) {
        const want = (2 / (n * Math.PI)) * Math.sin(n * Math.PI * 0.25);
        assertTrue(near(wave.real[n], want, 1e-6),
            'harmonic ' + n + ' coefficient matches the 25% pulse (' + wave.real[n] + ' vs ' + want + ')');
        assertEqual(wave.imag[n], 0, 'harmonic ' + n + ' has no imaginary part');
    }
    // The wave cache holds one wave per distinct duty, not one per note.
    const steps = Math.ceil(c.durationSeconds / 0.05);
    for (let i = 1; i <= steps; i++) { h.set_now(i * 0.05); h.pump(); }
    const waves = h.nodes.filter(n => n.kind === 'wave');
    assertEqual(waves.length, 2, 'two cached waves for the two duties in play (25% lead, 12.5% harmony)');
    h.A.set_music(false);
});

test('audio: switching arrangements rebuilds the echo chain and retunes the vibrato LFO', () => {
    const h = fake_audio('navigation');
    const currentDelay = () => h.nodes.filter(n => n.kind === 'delay').pop();
    const delay1 = currentDelay();
    assertTrue(delay1.delayTime.calls.some(c => near(c[1], 0.44)), 'navigation echo is 0.44 s');
    const lfo1 = h.starts.find(s => near(s.f, 5.5));
    assertTrue(!!lfo1, 'navigation vibrato LFO runs at 5.5 Hz');
    h.set_now(1);
    h.A.set_context('running');
    const delay2 = currentDelay();
    assertTrue(delay2 !== delay1, 'the switch builds a fresh delay line');
    assertEqual(h.out(delay1._id).length, 0, 'the old delay line is fully disconnected');
    const dtSets = delay2.delayTime.calls.filter(c => c[0] === 'set');
    assertTrue(near(dtSets[dtSets.length - 1][1], 0.22), 'running echo retunes to 0.22 s');
    assertEqual(h.out(lfo1.id).length, 0, 'the old vibrato LFO is disconnected');
    assertTrue(h.starts.some(s => near(s.f, 6.5) && near(s.t, 1)),
        'the running vibrato LFO starts at 6.5 Hz on the switch');
    h.A.set_context('navigation');
    const delay3 = currentDelay();
    assertTrue(delay3 !== delay2, 'switching back builds another fresh delay line');
    const dtSets2 = delay3.delayTime.calls.filter(c => c[0] === 'set');
    assertTrue(near(dtSets2[dtSets2.length - 1][1], 0.44), 'switching back restores 0.44 s');
    h.A.set_music(false);
});

test('audio: muting fades the echo wet path and restarting builds a fresh chain', () => {
    const h = fake_audio('navigation');
    const delays = () => h.nodes.filter(n => n.kind === 'delay');
    const wetOut = () => {
        const filter = h.nodes.filter(n => n.kind === 'filter' && n.type === 'lowpass').pop();
        return h.node(h.out(filter._id)[0]);
    };
    assertEqual(delays().length, 1, 'one delay line while playing');
    assertTrue(near(wetOut().gain.value, 0.5), 'wet output opens at 0.5');
    h.A.set_music(false);
    const fade = wetOut().gain.calls.filter(c => c[0] === 'exp');
    assertTrue(fade.some(c => near(c[1], 0.0001)), 'muting fades the wet output to silence');
    h.A.set_music(true);
    assertEqual(delays().length, 2, 'restarting builds a fresh delay line');
    assertEqual(h.out(delays()[0]._id).length, 0, 'the muted chain is torn down');
    assertTrue(near(wetOut().gain.value, 0.5), 'the fresh wet output reopens at 0.5');
    h.A.set_music(false);
});

test('audio: ended notes disconnect their whole subgraph, both directions of the vibrato tap', () => {
    const h = fake_audio('navigation');
    const c = h.A._music.contexts.navigation;
    const ev = c.score[0];
    const noteStart = h.starts.find(s => near(s.t, 0.1) && near(s.f, ev.f));
    const lfoStart = h.starts.find(s => near(s.f, 5.5) && near(s.t, 0));
    const vibGainId = h.out(lfoStart.id).find(gid => {
        const g = h.node(gid);
        return g.kind === 'gain' && h.out(gid).some(did => {
            const d = h.node(did);
            return d.kind === 'param' && d.name === 'detune' && d.owner._id === noteStart.id;
        });
    });
    assertTrue(!!vibGainId, 'the note taps the LFO through a depth gain');
    const osc = h.node(noteStart.id);
    const gainId = h.out(noteStart.id)[0];
    // Advance past the note's stop time: onended fires and cleans up.
    h.set_now(osc._stop + 0.01);
    assertEqual(h.out(lfoStart.id).indexOf(vibGainId), -1, 'the LFO tap is disconnected');
    assertEqual(h.out(vibGainId).length, 0, 'the depth gain output is disconnected');
    assertEqual(h.out(noteStart.id).length, 0, 'the oscillator output is disconnected');
    assertEqual(h.out(gainId).length, 0, 'the envelope gain output is disconnected');
    h.A.set_music(false);
});

test('audio: sound effects keep the plain oscillator path (no wave, no ADSR, no vibrato)', () => {
    const h = fake_audio('running');
    h.A.set_music(false);
    h.starts.length = 0;
    h.A.sfx('click'); // blip(660, 0.05, 'sine', 0.15)
    assertEqual(h.starts.length, 1, 'one oscillator for the click');
    const s = h.starts[0];
    assertEqual(s.type, 'sine', 'SFX keep their plain oscillator type');
    assertEqual(s.wave, null, 'SFX never use periodic waves');
    const gain = h.node(h.out(s.id)[0]);
    assertDeepEqual(gain.gain.calls, [
        ['set', 0.0001, 0],
        ['exp', 0.15, 0.012],
        ['exp', 0.0001, 0.05]
    ], 'SFX keep the original fixed attack/decay envelope');
    const detuneFed = h.edges.some(e => {
        const d = h.node(e.to);
        return d.kind === 'param' && d.name === 'detune' && d.owner._id === s.id;
    });
    assertEqual(detuneFed, false, 'SFX never receive vibrato wiring');
});

test('audio: every sound effect plays through the single sfx entry point', () => {
    const h = fake_audio('navigation');
    h.A.set_music(false);
    h.starts.length = 0;
    // UI sounds are sfx kinds just like game-event sounds.
    h.A.sfx('click');
    assertEqual(h.starts.length, 1, 'the click plays through sfx');
    assertEqual(h.starts[0].f, 660, 'the click keeps its pitch');
    h.starts.length = 0;
    // The launch whoosh rides the game-event path: event('launch') routes
    // the music context and plays the sound — no separate direct call.
    h.A.event('launch', {});
    assertEqual(h.A.current_context(), 'running', 'the launch event selects running');
    assertEqual(h.starts.length, 1, 'the launch event plays the whoosh through sfx');
    assertEqual(h.starts[0].f, 240, 'the whoosh keeps its pitch');
    h.starts.length = 0;
    h.A.event('auto_launch', {});
    assertEqual(h.starts.length, 1, 'auto_launch shares the same whoosh kind');
    assertEqual(h.starts[0].f, 240, 'auto_launch keeps the whoosh pitch');
    h.A.set_music(false);
});

test('audio: the composite move event fans out to one kind per side effect', () => {
    const h = fake_audio('navigation');
    h.A.set_music(false);
    const ev = { turn: 1, toggle: { x: 1, y: 0 }, carrot: true, coin: 2,
        vegetable: true, aimant_coins: [{ tier: 1 }, { tier: 3 }],
        mines_armed: [{ x: 1, y: 0 }], katana: { cut: [1] } };
    // The composite event must sound exactly like its atomic kinds played
    // in fan-out order — same pitches, same times, same sequence.
    h.starts.length = 0;
    h.A.sfx('move', ev);
    const composite = h.starts.map(s => ({ t: s.t, f: s.f, type: s.type }));
    h.starts.length = 0;
    ['step', 'turn', 'toggle', 'carrot', 'coin', 'vegetable', 'aimant', 'mine_arm', 'cut']
        .forEach(kind => h.A.sfx(kind, ev));
    const atomic = h.starts.map(s => ({ t: s.t, f: s.f, type: s.type }));
    assertDeepEqual(composite, atomic, 'move plays exactly its atomic kinds, in order');
    assertTrue(composite.length > 8, 'the full composite actually layers several sounds');
    // A move without side effects is just the step blip.
    h.starts.length = 0;
    h.A.sfx('move', {});
    assertEqual(h.starts.length, 1, 'a bare move is one step blip');
    assertEqual(h.starts[0].f, 340, 'the step keeps its pitch');
    h.A.set_music(false);
});

test('audio: the win fanfare is a composed one-shot score in C major resolving on the tonic', () => {
    const F = E.AGAUDIO._music.fanfare;
    const nf = E.AGAUDIO._music.note_freq;
    assertTrue(Math.abs(F.durationSeconds - 2.4) < 1e-9, 'fanfare lasts 2.4 s (three 4-beat bars at 0.2 s)');
    assertEqual(F.loop, false, 'the fanfare is a one-shot score');
    assertEqual(F.totalBeats, 12, 'three 4-beat bars');
    assertEqual(E.AGAUDIO._music.contexts.navigation.loop, true, 'the arrangements loop');
    assertTrue(F.events.length > 0, 'fanfare events are exposed for the gallery and tests');
    for (const n of F.events) {
        assertTrue(n.f >= 90 && n.f < 5000, 'fanfare frequency in range: ' + n.f.toFixed(1));
        assertTrue(n.at >= 0 && n.at < F.totalBeats, 'fanfare event inside the jingle');
    }
    // Same event shape as the looping arrangements: beat-based, with a gate.
    const shape = E.AGAUDIO._music.contexts.navigation.events[0];
    assertEqual(typeof F.events[0].gate, typeof shape.gate, 'fanfare events share the arrangement event shape');
    assertEqual(typeof F.events[0].seconds, typeof shape.seconds, 'fanfare events share the arrangement event shape');
    // Each pitched layer is contiguous and fills the whole jingle (gate 1).
    for (const voice of ['lead', 'harmony', 'bass']) {
        const layer = F.events.filter(n => n.voice === voice).sort((a, b) => a.at - b.at);
        assertTrue(layer.length > 0, voice + ' layer exists');
        let expected = 0;
        for (const n of layer) {
            assertTrue(Math.abs(n.at - expected) < 1e-9, voice + ': contiguous at ' + n.at.toFixed(2));
            expected += n.b * n.gate;
        }
        assertTrue(Math.abs(expected - F.totalBeats) < 1e-9, voice + ': fills the jingle');
    }
    // Resolution: the lead and bass end on the tonic, the harmony on the third.
    const lead = F.events.filter(n => n.voice === 'lead').sort((a, b) => a.at - b.at);
    const bass = F.events.filter(n => n.voice === 'bass').sort((a, b) => a.at - b.at);
    const harmony = F.events.filter(n => n.voice === 'harmony').sort((a, b) => a.at - b.at);
    assertTrue(Math.abs(lead[lead.length - 1].f - nf('C6')) < 1e-6, 'lead resolves on C6');
    assertTrue(Math.abs(bass[bass.length - 1].f - nf('C3')) < 1e-6, 'bass resolves on C3');
    assertTrue(Math.abs(harmony[harmony.length - 1].f - nf('E5')) < 1e-6,
        'harmony ends on E5, the major third of the final chord');
    // Percussion uses the shared recipe numbers.
    const kicks = F.events.filter(n => n.voice === 'tick' && !n.noise);
    assertTrue(kicks.length > 0 && kicks.every(n => n.slide_to === 60 && n.f === 90),
        'fanfare kicks share the running kick recipe');
    assertTrue(F.events.some(n => n.noise === 'snare') && F.events.some(n => n.noise === 'hat'),
        'fanfare has snare roll and hats');
});

test('audio: winning stops the music and plays the fanfare; the next music waits for the level to close', () => {
    const h = fake_audio('running');
    const nf = h.A._music.note_freq;
    assertTrue(h.A._dev.music_beat() >= 0, 'running music plays before the win');
    const delaysBefore = h.nodes.filter(n => n.kind === 'delay').length;
    const before = h.starts.length;
    h.A.event('won', {});
    assertEqual(h.A.current_context(), 'running', 'the context is unchanged at the win');
    assertEqual(h.A._dev.music_beat(), -1, 'background music stops for the fanfare');
    // The fanfare schedules through the music voices: pulse lead with the
    // base recipe, over a freshly rebuilt echo chain with its own LFO.
    assertTrue(h.starts.length > before, 'fanfare notes are scheduled');
    const firstLead = h.starts.find(s => near(s.t, 0.1) && near(s.f, nf('G4')));
    assertTrue(!!firstLead, 'the fanfare lead starts with the opening G4');
    assertEqual(firstLead.type, 'custom', 'fanfare lead plays through a pulse wave');
    assertTrue(!!firstLead.wave, 'fanfare lead carries its periodic wave');
    assertEqual(h.nodes.filter(n => n.kind === 'delay').length, delaysBefore + 1,
        'the fanfare gets a fresh echo chain');
    assertTrue(h.starts.some(s => near(s.f, 5.5) && near(s.t, 0)),
        'a vibrato LFO starts for the fanfare lead');
    assertTrue(h.bufferStarts.length > 0, 'fanfare percussion routes through noise buffers');
    assertTrue(h.A._dev.fanfare_beat() >= 0, 'the fanfare reports its playhead position');
    // Gestures and unmuting do NOT resume the music during the post-fanfare
    // silence — only the next context selection does.
    h.A.unlock();
    assertEqual(h.A._dev.music_beat(), -1, 'a gesture does not resume the music');
    h.A.set_music(false);
    h.A.set_music(true);
    assertEqual(h.A._dev.music_beat(), -1, 'unmuting does not resume the music');
    // Closing the level (leaving the game screen) resumes navigation music.
    h.A.set_level(false);
    assertTrue(h.A._dev.music_beat() >= 0, 'closing the level resumes the music');
    assertEqual(h.A.current_context(), 'navigation', 'resumed arrangement is navigation');
    h.A.set_music(false);
});

test('audio: replaying after the fanfare resumes with the selected context', () => {
    const h = fake_audio('running');
    h.A.event('won', {});
    assertEqual(h.A._dev.music_beat(), -1, 'silence after the win');
    // Replaying straight from the win modal: a new launch selects running.
    h.A.event('launch', {});
    assertTrue(h.A._dev.music_beat() >= 0, 'launching resumes the music');
    assertEqual(h.A.current_context(), 'running', 'resumed arrangement is running');
    h.A.set_music(false);
});

test('audio: the fanfare respects the music toggle (no fanfare while music is off)', () => {
    const h = fake_audio('running');
    h.A.set_music(false);
    const before = h.starts.length + h.bufferStarts.length;
    h.A.event('won', {});
    assertEqual(h.starts.length + h.bufferStarts.length, before, 'no fanfare notes while muted');
    assertEqual(h.A.current_context(), 'running', 'context unchanged while muted');
    assertEqual(h.A._dev.fanfare_beat(), -1, 'no fanfare playhead while muted');
});

test('audio: an arrangement can restart from any beat (debug gallery click-to-play)', () => {
    for (const name of E.AGAUDIO._music.order) {
        const h = fake_audio(name);
        const c = h.A._music.contexts[name];
        const key = (t, src, a, b) => t.toFixed(6) + '|' + src + '|' + a + '|' + (b === undefined ? '' : b);
        function freshKeys(oscMark, bufMark) {
            return h.starts.slice(oscMark).map(s => ({ t: s.t, src: 'osc', f: s.f, type: s.type }))
                .concat(h.bufferStarts.slice(bufMark).map(b => ({ t: b.t, src: 'noise', filter: b.filter })))
                .filter(n => n.t >= 0.1 - 1e-9)  // exclude the fresh vibrato LFO at t=0
                .map(n => n.src === 'osc' ? key(n.t, 'osc', n.f, n.type) : key(n.t, 'noise', n.filter))
                .sort();
        }
        // Events the first scheduler pass must emit after a seek: those at
        // or after the beat whose seek-shifted time falls inside the horizon.
        function expectedFrom(seek) {
            const origin = 0.1 - seek * c.beatSeconds;
            return c.events.filter(ev => ev.at >= seek && origin + ev.at * c.beatSeconds < 0.7)
                .map(ev => ev.noise
                    ? key(origin + ev.at * c.beatSeconds, 'noise', ev.noise === 'hat' ? 'highpass' : 'bandpass')
                    : key(origin + ev.at * c.beatSeconds, 'osc', ev.f,
                        c.voices[ev.voice].wave ? 'custom' : c.voices[ev.voice].type))
                .sort();
        }
        // Seek while playing: the first pass skips every event before the
        // beat; the first sounding event lands at now + 0.1 + (at - beat).
        let oscMark = h.starts.length, bufMark = h.bufferStarts.length;
        h.A.set_context(name, 16);
        assertDeepEqual(freshKeys(oscMark, bufMark), expectedFrom(16),
            name + ': seek to beat 16 schedules exactly the tail inside the horizon');
        assertTrue(Math.abs(h.A._dev.music_beat() - (16 - 0.1 / c.beatSeconds)) < 1e-6,
            name + ': the playhead reports the seek position');
        // A second seek restarts again from the new beat.
        oscMark = h.starts.length; bufMark = h.bufferStarts.length;
        h.A.set_context(name, 32);
        assertDeepEqual(freshKeys(oscMark, bufMark), expectedFrom(32),
            name + ': seek to beat 32 restarts from there');
        // Seeking past the last event wraps to the next loop downbeat.
        oscMark = h.starts.length; bufMark = h.bufferStarts.length;
        h.A.set_context(name, c.totalBeats - 0.25);
        const wrapped = h.starts.slice(oscMark).map(s => s.t)
            .concat(h.bufferStarts.slice(bufMark).map(b => b.t))
            .filter(t => t >= 0.1 - 1e-9);
        assertTrue(wrapped.length > 0, name + ': seeking past the last event still schedules the next downbeat');
        assertTrue(Math.abs(Math.min.apply(null, wrapped) - (0.1 + 0.25 * c.beatSeconds)) < 1e-9,
            name + ': the wrapped downbeat lands a fraction of a beat later');
        h.A.set_music(false);
    }
});

test('audio: the fanfare can start from any beat (debug gallery click-to-play)', () => {
    const h = fake_audio('running');
    const F = h.A._music.fanfare;
    const beat = 4;
    const oscMark = h.starts.length, bufMark = h.bufferStarts.length;
    h.A.play_fanfare(beat);
    const key = (t, src, a, b) => t.toFixed(6) + '|' + src + '|' + a + '|' + (b === undefined ? '' : b);
    const origin = 0.1 - beat * F.beatSeconds;
    const got = h.starts.slice(oscMark).map(s => ({ t: s.t, src: 'osc', f: s.f, type: s.type }))
        .concat(h.bufferStarts.slice(bufMark).map(b => ({ t: b.t, src: 'noise', filter: b.filter })))
        .filter(n => n.t >= 0.1 - 1e-9)  // exclude the fresh vibrato LFO at t=0
        .map(n => n.src === 'osc' ? key(n.t, 'osc', n.f, n.type) : key(n.t, 'noise', n.filter))
        .sort();
    const want = F.events.filter(ev => ev.at >= beat).map(ev => ev.noise
        ? key(origin + ev.at * F.beatSeconds, 'noise', ev.noise === 'hat' ? 'highpass' : 'bandpass')
        : key(origin + ev.at * F.beatSeconds, 'osc', ev.f,
            F.voices[ev.voice].wave ? 'custom' : F.voices[ev.voice].type)).sort();
    assertDeepEqual(got, want, 'only the fanfare tail from the beat plays, at seek-shifted times');
    assertTrue(Math.abs(h.A._dev.fanfare_beat() - (beat - 0.1 / F.beatSeconds)) < 1e-6,
        'the playhead reports the seek position');
    h.A.set_music(false);
});

test('audio: every voice has a recipe, a working gain and an audition', () => {
    const h = fake_audio('navigation');
    const names = h.A._music.voiceNames;
    assertTrue(names.length >= 6, 'the engine exposes its voice list');
    for (const v of names) {
        assertTrue(!!h.A._music.voices[v], v + ': recipe exists');
        h.A._dev.set_voice_gain(v, 0.5); // accepted for every voice
        const before = h.starts.length;
        assertEqual(h.A._dev.audition(v), true, v + ': audition plays');
        // The demo phrase is three notes; a vibrato LFO may start too.
        const phrase = h.starts.slice(before).filter(s => s.f > 100);
        assertEqual(phrase.length, 3, v + ': the demo phrase is three notes');
        assertTrue(near(phrase[0].f, 523.25), v + ': the phrase starts on C5');
    }
    assertEqual(h.A._dev.audition('bogus'), false, 'unknown voices are refused');
    const silent = E.createAudio();
    assertEqual(silent._dev.audition('lead'), false, 'no audition before unlock');
    // Auditioning works while the music is off and never starts the score
    // transport — the gallery must hear one instrument alone.
    h.A.set_music(false);
    const beforeOff = h.starts.length;
    assertEqual(h.A._dev.audition('lead'), true, 'audition plays while the music is off');
    assertEqual(h.starts.slice(beforeOff).filter(s => s.f > 100).length, 3,
        'the demo phrase sounds with the transport stopped');
    assertEqual(h.A._dev.music_beat(), -1, 'no score runs after an audition');
});

test('audio: every gallery sound entry maps to a real effect', () => {
    const gallery = E.sfxGallery;
    assertTrue(gallery.length >= 20, 'the gallery lists its sounds');
    for (const entry of gallery) {
        const label = entry[0], kind = entry[1], ev = entry[2];
        const h = fake_audio('navigation');
        // The fanfare needs the music toggle on; effects play with it off.
        if (kind !== 'won') { h.A.set_music(false); }
        const before = h.all_starts().length;
        if (kind === 'won') { h.A.event('won', ev || {}); }
        else { h.A.sfx(kind, ev); }
        assertTrue(h.all_starts().length > before, label + ' (' + kind + '): produces sound');
    }
});

test('audio: sfx schedules into a suspended offline context, not a realtime one', () => {
    const h = fake_audio('navigation');
    h.A.set_music(false);
    h.ac.state = 'suspended';
    const before = h.starts.length;
    h.A.sfx('click');
    assertEqual(h.starts.length, before, 'a suspended realtime context refuses sfx');
    h.ac.startRendering = function() { return Promise.resolve(null); };
    h.A.sfx('click');
    assertEqual(h.starts.length, before + 1, 'a suspended offline context accepts sfx');
});

test('audio: unlock leaves an offline context suspended and starts no music', () => {
    const h = fake_audio('navigation', { offline: true });
    assertEqual(h.ac.state, 'suspended', 'unlock does not resume an offline context');
    assertEqual(h.A._dev.music_beat(), -1, 'no transport starts on an offline context');
    const before = h.starts.length;
    h.A.sfx('click');
    assertEqual(h.starts.length, before + 1, 'sfx schedules while suspended-offline');
});

test('audio: a score can add composed tracks for more instruments', () => {
    const data = {
        label: 'Test', pattern: 'test', loop: true, beat: 0.5, leadGate: 0.8,
        mix: { lead: 0.2, counter: 0.1 },
        voice: {},
        bars: 2,
        progression: [[{ chord: 'C', beats: 4 }], [{ chord: 'G', beats: 4 }]],
        lead: ['C5:4', 'E5:4'],
        bass: { style: 'held', gate: 0.9 },
        arp: { step: 1, pattern: 'slow', barEvery: 1, gate: 0.7 },
        perc: null,
        extra: [{ voice: 'counter', lines: ['G4:4', 'B4:4'], gate: 0.75 }]
    };
    const s = E.compileArrangement('test', data);
    assertEqual(s.name, 'test', 'the injected score block compiles');
    assertEqual(s.totalBeats, 8, 'two bars');
    assertEqual(s.extra.length, 1, 'the extra track is exposed');
    const counter = s.events.filter(n => n.voice === 'counter');
    assertEqual(counter.length, 2, 'the counter lines become events');
    assertEqual(counter[0].vol, 0.1, 'the mix block sets the extra voice volume');
    assertEqual(counter[0].gate, 0.75, 'the extra track keeps its gate');
    assertEqual(counter[0].order, 4, 'extra tracks sort after the four base tracks');
    assertTrue(near(counter[0].f, E.AGAUDIO._music.note_freq('G4')), 'counter pitches compile');
    // A voice without a mix entry falls back to the quiet default.
    const data2 = Object.assign({}, data, { mix: { lead: 0.2 } });
    const s2 = E.compileArrangement('test2', data2);
    assertEqual(s2.events.filter(n => n.voice === 'counter')[0].vol, 0.12,
        'unmixed voices fall back to the default volume');
    // Scores without extra tracks are untouched, unknown scores refused.
    assertEqual(E.AGAUDIO._music.contexts.placing.extra, undefined,
        'scores without extra tracks carry no extra field');
    let threw = false;
    try { E.compileArrangement('bogus'); } catch (e) { threw = true; }
    assertTrue(threw, 'unknown scores are refused');
});

test('audio: the navigation theme layers counter-melody and pad over the base tracks', () => {
    const nav = E.AGAUDIO._music.contexts.navigation;
    assertEqual(nav.extra.length, 3, 'counter plus two pad lines');
    const counter = nav.events.filter(n => n.voice === 'counter');
    const pad = nav.events.filter(n => n.voice === 'pad');
    assertEqual(counter.length, 32, 'counter plays two half notes per bar');
    assertEqual(pad.length, 36, 'pad sustains roots and fifths (18 notes per line)');
    assertTrue(counter.every(n => n.vol === 0.09 && n.gate === 0.9),
        'counter sits under the lead at its mixed volume');
    assertTrue(pad.every(n => n.vol === 0.07 && n.gate === 1),
        'pad sustains full-length notes at its mixed volume');
    // The counter answers in chord tones; the pad holds roots and fifths.
    assertTrue(near(counter[0].f, E.AGAUDIO._music.note_freq('E4')), 'counter opens on E4');
    assertTrue(near(pad[0].f, E.AGAUDIO._music.note_freq('C4')) ||
        near(pad[0].f, E.AGAUDIO._music.note_freq('G4')), 'pad opens on a C chord tone');
    // Base tracks are untouched by the extra layers.
    assertEqual(nav.leadNotes, 91, 'lead count unchanged');
    assertEqual(nav.arpNotes, 64, 'arp count unchanged');
    assertEqual(nav.bassNotes, 18, 'bass count unchanged');
    assertEqual(nav.percNotes, 0, 'navigation still has no percussion');
});
