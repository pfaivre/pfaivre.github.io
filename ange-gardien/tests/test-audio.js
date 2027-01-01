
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
        assertEqual(c.events.length, c.leadNotes + c.arpNotes + c.bassNotes + c.percNotes,
            name + ': event count matches all four layers');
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
    assertEqual(A.current_context(), 'navigation', 'win resolves to navigation');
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
            this.state = options.suspended ? 'suspended' : 'running';
            this.destination = node('destination');
            this.sampleRate = 44100;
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
    ['move', 'bounce', 'toggle', 'auto_launch', 'poof', 'lost', 'mine', 'mine_boom',
        'wall', 'off_grid', 'loop', 'won'].forEach(kind => h.A.sfx(kind, ev));
    h.A.click(); h.A.place(); h.A.remove(); h.A.launch_run(); h.A.cut(); h.A.buy();
    h.A.event('move', ev);
    assertEqual(h.starts.length, 0, 'no oscillator is created while muted, on any path');
    h.A.set_sound(true);
    h.A.sfx('won', {});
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
    assertDeepEqual(Object.keys(V).sort(), ['bass', 'harmony', 'lead', 'tick'], 'four voice recipes');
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
        assertDeepEqual(Object.keys(C[name].voices).sort(), ['bass', 'harmony', 'lead', 'tick'],
            name + ': merged recipes for all four voices');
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
    assertTrue(kicks.every(n => n.f === 90 && n.slide_to === 42),
        'kicks are pitched with a drop to 42 Hz');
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
    // Four voice sends sum into the delay input, with the recipe levels
    // applied when the arrangement starts (navigation: 0.35/0.12/0.08/0).
    const echoIn = h.nodes.filter(n => n.kind === 'gain' && h.out(n._id).indexOf(delay._id) >= 0 &&
        n !== fbGain)[0];
    assertTrue(!!echoIn, 'a sum gain feeds the delay input');
    const sends = h.nodes.filter(n => n.kind === 'gain' && h.out(n._id).indexOf(echoIn._id) >= 0);
    assertEqual(sends.length, 4, 'one echo send per voice');
    const levels = sends.map(s => s.gain.calls.filter(c => c[0] === 'set').map(c => c[1])[0]).sort();
    assertDeepEqual(levels, [0, 0.08, 0.12, 0.35], 'send levels match the voice recipes');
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
    assertTrue(inLoop.every(b => near(b.freq, b.filter === 'highpass' ? 6500 : 1800)),
        'hat and snare filter frequencies match the recipes');
    // Kicks stay oscillator-based with the pitch drop automated. The fake
    // records the pitch at the start time (90 Hz), not the ramp target.
    const kicks = h.starts.filter(s => near(s.f, 90) && s.type === 'sine' &&
        s.t >= 0.1 - 1e-7 && s.t < loopEnd - 1e-7);
    assertEqual(kicks.length, 32, '32 pitched kicks per loop');
    const kick = h.node(kicks[0].id);
    assertTrue(kick.frequency.calls.some(call => call[0] === 'set' && near(call[1], 90)) &&
        kick.frequency.calls.some(call => call[0] === 'exp' && near(call[1], 42)),
        'the kick frequency drops from 90 Hz to 42 Hz');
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
    h.A.click(); // blip(660, 0.05, 'sine', 0.15)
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
