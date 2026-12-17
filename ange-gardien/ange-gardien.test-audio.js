// Test cases: music-box pieces (menu + game) structure and loop arithmetic. The
// audio module is pure JS at load time (no AudioContext until the first gesture),
// so gjs can load it and inspect the generated pieces.
// Run by ange-gardien.test.js (gjs) — do not run standalone.

test('audio: note_freq is exact (A4 = 440 Hz, octave = x2, rest = 0)', () => {
    const nf = E.AGAUDIO._piece.note_freq;
    assertTrue(Math.abs(nf('A4') - 440) < 1e-9, 'A4 = 440 Hz');
    assertTrue(Math.abs(nf('A5') - 880) < 1e-9, 'A5 = 880 Hz (octave up = x2)');
    assertTrue(Math.abs(nf('A3') - 220) < 1e-9, 'A3 = 220 Hz (octave down = /2)');
    assertTrue(Math.abs(nf('C5') - 523.251) < 0.001, 'C5 ≈ 523.25 Hz');
    assertEqual(nf('R'), 0, 'rest = 0 Hz');
});

test('audio: both pieces have all melody notes in the music-box range', () => {
    for (const name of ['menu', 'game']) {
        const freqs = E.AGAUDIO._piece.pieces[name].MELODY.map(n => n[0]).filter(f => f > 0);
        assertTrue(freqs.length > 0, name + ' melody has notes');
        for (const f of freqs) {
            assertTrue(f > 100 && f < 5000, name + ' note freq in range: ' + f.toFixed(1));
        }
    }
});

// bass notes land on NOTE BOUNDARIES that fall on a multiple of bassEvery —
// half-beat notes can shift the phase, so count boundaries, don't assume
function count_bass_boundaries(piece) {
    let b = 0, n = 0;
    for (const note of piece.MELODY) {
        if (b % piece.bassEvery === 0) { n++; }
        b += note[1];
    }
    assertEqual(b, piece.TOTAL_BEATS, 'melody beats sum to totalBeats');
    return n;
}

test('audio: menu piece stats — ~3 min, 24 sections, lively (tick, fast beat)', () => {
    const p = E.AGAUDIO._piece.pieces.menu;
    assertEqual(p.sections, 24, '24 sections');
    const dur = p.TOTAL_BEATS * p.BEAT;
    assertTrue(dur >= 170 && dur <= 190, 'menu piece ~180 s, got ' + dur.toFixed(1));
    assertTrue(p.BEAT < 0.3, 'menu beat is brisk: ' + p.BEAT.toFixed(3));
    assertTrue(p.tick, 'menu piece has the governor tick');
    assertEqual(p.bassEvery, 4, 'bass every bar');
    assertEqual(p.BASS_AT.length, count_bass_boundaries(p), 'bass note at each bar-line boundary');
    const BASS = p.BASS_AT;
    for (let i = 0; i < BASS.length; i++) {
        assertEqual(BASS[i].beat % 4, 0, 'bass beat on a bar line');
        assertTrue(BASS[i].beat >= 0 && BASS[i].beat < p.TOTAL_BEATS, 'inside the piece');
        if (i > 0) { assertTrue(BASS[i].beat > BASS[i - 1].beat, 'strictly increasing'); }
        assertTrue(BASS[i].freq > 0, 'bass freq set');
    }
});

test('audio: game piece stats — calm: slow beat, long legato, no tick, sparse bass', () => {
    const g = E.AGAUDIO._piece.pieces.game;
    const menu = E.AGAUDIO._piece.pieces.menu;
    const dur = g.TOTAL_BEATS * g.BEAT;
    assertTrue(dur >= 140 && dur <= 180, 'game piece ~160 s, got ' + dur.toFixed(1));
    assertTrue(g.BEAT >= 0.5, 'game beat is slow (calm): ' + g.BEAT.toFixed(3));
    assertTrue(g.BEAT > menu.BEAT, 'game piece is slower than the menu piece');
    assertTrue(!g.tick, 'no governor tick in the calm piece');
    assertTrue(g.legato >= 0.95, 'long legato notes: ' + g.legato);
    assertTrue(g.leadVol <= menu.leadVol, 'game piece is softer than the menu piece');
    assertEqual(g.bassEvery, 8, 'bass every two bars (sparse)');
    assertEqual(g.BASS_AT.length, count_bass_boundaries(g), 'bass at each 8-beat boundary');
    for (const be of g.BASS_AT) {
        assertEqual(be.beat % 8, 0, 'bass on an 8-beat boundary');
        assertTrue(be.beat >= 0 && be.beat < g.TOTAL_BEATS, 'inside the piece');
    }
    // the calm piece is diatonic and restrained: no note shorter than 1 beat
    for (const n of g.MELODY) {
        assertTrue(n[1] >= 1, 'game piece notes are long (>= 1 beat), got ' + n[1]);
    }
});

test('audio: the loop wrap keeps the bass in sync across loops — both pieces (regression)', () => {
    // Simulate the scheduler's position arithmetic over 3 full loops, without
    // audio: same counters and same wrap logic as schedule(). Before the wrap fix,
    // music_beat kept growing past TOTAL_BEATS so no bass note matched
    // be.beat >= music_beat after the first loop and the bass went silent.
    for (const name of ['menu', 'game']) {
        const P = E.AGAUDIO._piece.pieces[name];
        const MELODY = P.MELODY, BASS = P.BASS_AT, TB = P.TOTAL_BEATS;
        let music_step = 0, music_beat = 0, bass_ptr = 0;
        let scheduled = 0, loops = 0;
        const steps = MELODY.length * 3;
        for (let i = 0; i < steps; i++) {
            const n = MELODY[music_step % MELODY.length];
            while (bass_ptr < BASS.length && BASS[bass_ptr].beat < music_beat + n[1]) {
                const be = BASS[bass_ptr];
                if (be.beat >= music_beat) { scheduled++; }
                bass_ptr++;
            }
            music_beat += n[1];
            music_step++;
            if (music_step >= MELODY.length) {
                music_step %= MELODY.length;
                music_beat -= TB;
                bass_ptr = 0;
                loops++;
            }
        }
        assertEqual(loops, 3, name + ': three loops simulated');
        assertEqual(scheduled, 3 * BASS.length,
            name + ': every bass note scheduled in every loop: ' + scheduled + ' vs ' + 3 * BASS.length);
        assertTrue(Math.abs(music_beat) < 1, name + ': music_beat back in [0,1) after wrap: ' + music_beat);
    }
});

test('audio: piece_info reports both pieces and the current one', () => {
    const info = E.AGAUDIO.piece_info();
    assertEqual(info.current, 'menu', 'menu piece is the default (level-select screen)');
    assertEqual(info.menu.sections, 24);
    assertEqual(info.game.sections, 6);
    assertTrue(info.menu.durationSeconds >= 170 && info.menu.durationSeconds <= 190, 'menu ~180 s');
    assertTrue(info.game.durationSeconds >= 140 && info.game.durationSeconds <= 180, 'game ~160 s');
    assertEqual(info.menu.bassNotes, E.AGAUDIO._piece.pieces.menu.BASS_AT.length);
    assertEqual(info.game.bassNotes, E.AGAUDIO._piece.pieces.game.BASS_AT.length);
});
