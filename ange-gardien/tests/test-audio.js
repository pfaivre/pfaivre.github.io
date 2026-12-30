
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
        running: [63, 128, 32, 96]
    };
    for (const name of Object.keys(expected)) {
        const c = C[name];
        assertDeepEqual([c.leadNotes, c.arpNotes, c.bassNotes, c.percNotes], expected[name],
            name + ': lead/arp/bass/percussion counts');
    }
    assertTrue(C.running.arp.every(n => n.b === 0.5 && Number.isInteger(n.at * 2)),
        'running arpeggio uses eighth-note slots');
    assertTrue(C.running.perc.length === 96 && C.navigation.perc.length === 0 && C.placing.perc.length === 0,
        'percussion belongs only to running');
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
    const starts = [];
    let ac_instance = null;
    let timer_fn = null, timer_id = null, next_id = 1;
    function param() {
        return {
            value: 0,
            setValueAtTime(v) { this.value = v; },
            exponentialRampToValueAtTime(v) { this.value = v; },
            cancelAndHoldAtTime(v) { this.value = v; }
        };
    }
    class FakeAudioContext {
        constructor() {
            ac_instance = this;
            this.currentTime = 0;
            this.state = options.suspended ? 'suspended' : 'running';
            this.destination = {};
        }
        createGain() { return { gain: param(), connect() {} }; }
        createOscillator() {
            return {
                type: 'sine', frequency: param(),
                connect() {},
                start(t) { starts.push({ t: t, f: this.frequency.value, type: this.type }); },
                stop() {}
            };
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
        set_now(t) { ac_instance.currentTime = t; },
        pump() { if (timer_fn) { timer_fn(); } }
    };
}

test('audio: move events with a wall toggle route to the toggle sound', () => {
    const h = fake_audio('running');
    h.A.set_music(false);
    h.starts.length = 0;
    h.A.sfx('move', { toggle: { x: 1, y: 0, flipped: 2 } });
    assertDeepEqual(h.starts.map(n => n.f), [340, 90, 520]);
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
    assertDeepEqual(h.starts.map(n => n.f), [340, 120, 880]);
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
        const twoLoops = h.starts.filter(n => n.t >= origin - 1e-7 && n.t < loopEnd - 1e-7);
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
        const marked = h.starts.length;
        h.pump();
        const first = h.starts.slice(marked);
        assertTrue(first.length > 0,
            name + ': the first pump after a 100-loop jump schedules fresh notes');
        for (const n of first) {
            assertTrue(n.t >= jump - 0.02 - 1e-9 && n.t < jump + 0.7 + 1e-9,
                name + ': catch-up emits only inside [now - 0.02, now + 0.7)');
        }
        // Continuous pumping through two more loops must then reproduce the
        // score exactly: the catch-up loses no note and keeps the loop
        // ordering and seamlessness intact.
        const steps = Math.ceil((c.durationSeconds * 2) / 0.05);
        for (let i = 1; i <= steps; i++) {
            h.set_now(jump + i * 0.05);
            h.pump();
        }
        const expected = [];
        for (let loop = 100; loop < 102; loop++) {
            for (const ev of c.events) {
                expected.push([origin + (loop * 64 + ev.at) * c.beatSeconds, ev.f, ev.type]);
            }
        }
        const got = h.starts.slice(marked)
            .filter(n => n.t < jump + c.durationSeconds * 2 - 1e-7)
            .map(n => [n.t, n.f, n.type]);
        assertEqual(got.length, expected.length,
            name + ': every event sounds once per loop after the jump');
        for (let i = 0; i < expected.length; i++) {
            assertTrue(Math.abs(got[i][0] - expected[i][0]) < 1e-9 &&
                got[i][1] === expected[i][1] && got[i][2] === expected[i][2],
                name + ': event ' + i + ' after the jump matches the score');
        }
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
