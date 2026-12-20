/* ange-gardien-audio-debug.js — DEV ONLY, loaded by debug-audio.html alone
   (never by the game): the motif audition player plus the score data behind
   the gallery's piano-roll strips. Every hand-written melody pattern (motif)
   played alone on the music-box voice, looped until stopped — same
   lead/harmony/tick/bass voices as the piece that owns the motif, bass on
   the piece's bassEvery grid. motif_info() feeds the per-motif two-lane
   strips (melody + bass line), piece_score() the per-piece two-lane strips
   (melody + bass + section markers). Both players route through the shipped
   module's shared note_voices emission and per-voice buses (the gallery's
   solo/mute buttons set the bus gains), so no scheduling logic is duplicated
   here and the two can never drift (thermos review 2026-12-21).
   The note data and piece configs come from AGAUDIO._piece and the voice from
   AGAUDIO._dev, so no scheduling logic is duplicated in the shipped audio
   module (ange-gardien-audio.js keeps only generic primitives). */

var AGDEBUG = (function() {
    // motif -> [bass note, owning piece] (the piece's section bass for it)
    var MOTIF_AUDITION = {
        A: { bass: 'C3', piece: 'menu' },
        B: { bass: 'G2', piece: 'menu' },
        C: { bass: 'A2', piece: 'menu' },
        D: { bass: 'G2', piece: 'menu' },
        E: { bass: 'E2', piece: 'menu' },
        P: { bass: 'C3', piece: 'game' },
        Q: { bass: 'A2', piece: 'game' },
        R: { bass: 'G2', piece: 'game' }
    };
    var timer = null, current = null;
    // playhead: when the loop's beat 0 sounds, seconds per beat, loop length
    var play = null;

    // inverse of AGAUDIO._piece.note_freq: Hz -> MIDI number (nearest semitone)
    function freq_midi(freq) {
        return Math.round(69 + 12 * Math.log(freq / 440) / Math.LN2);
    }
    var NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
    function note_name(freq) {
        var midi = freq_midi(freq);
        return NAMES[((midi % 12) + 12) % 12] + (Math.floor(midi / 12) - 1);
    }

    function stop_motif() {
        if (timer) { clearInterval(timer); timer = null; }
        current = null;
        play = null;
        // cut notes already scheduled ahead on the music bus, else the motif
        // keeps ringing for up to a second (plus long bass notes) after stop
        AGAUDIO._dev.silence_music();
    }

    // returns false when the audio context is not running yet — chain on
    // AGAUDIO.unlock()'s promise from the click gesture first: resume()
    // settles asynchronously, and playing before 'running' would drop the
    // gesture's first motif
    function play_motif(name) {
        stop_motif();
        var def = MOTIF_AUDITION[name];
        var notes = AGAUDIO._piece.motifs[name];
        if (!def || !notes || !AGAUDIO._dev.running()) { return false; }
        var cfg = AGAUDIO._piece.pieces[def.piece];
        var bassFreq = AGAUDIO._piece.note_freq(def.bass);
        var total = 0;
        notes.forEach(function(n) { total += n[1]; });
        var step = 0, beat = 0, next = AGAUDIO._dev.now() + 0.1;
        current = name;
        play = { origin: next, beatSec: cfg.BEAT, total: total };
        var pump = function() {
            if (!current) { return; }
            while (next < AGAUDIO._dev.now() + 0.7) {
                var n = notes[step];
                // shared per-note voice emission (lead/harmony/tick) — the
                // SAME code path as the shipped scheduler (thermos review
                // 2026-12-21: the old copy had lost the bar-start accent);
                // solo/mute act on the per-voice buses, so no gain
                // multiplication here
                AGAUDIO._dev.note_voices(n[0], n[1], beat, next, cfg, AGAUDIO._dev.note);
                if ((beat % cfg.bassEvery) === 0) {
                    AGAUDIO._dev.note('bass', bassFreq, next, 3.6 * cfg.BEAT, 'sine', cfg.bassVol);
                }
                next += n[1] * cfg.BEAT;
                beat += n[1];
                step++;
                if (step >= notes.length) { step = 0; beat -= total; } // seamless loop
            }
        };
        timer = setInterval(pump, 250);
        pump();
        return true;
    }

    // motif metadata for the dev gallery player list; score = one entry per
    // token ({ n: note name or null for a rest, m: MIDI number or null,
    // b: beats, at: start beat }) plus the lo/hi MIDI bounds used to scale
    // the piano-roll strip; bassLine = the bass onsets exactly as play_motif
    // schedules them (note boundaries whose cumulative beat is a multiple of
    // the piece's bassEvery — a note spanning a multiple skips it)
    function motif_info() {
        return Object.keys(MOTIF_AUDITION).map(function(name) {
            var def = MOTIF_AUDITION[name];
            var cfg = AGAUDIO._piece.pieces[def.piece];
            var notes = AGAUDIO._piece.motifs[name];
            var count = 0, at = 0, lo = Infinity, hi = -Infinity;
            var score = notes.map(function(n) {
                var midi = n[0] > 0 ? freq_midi(n[0]) : null;
                var entry = { n: midi === null ? null : note_name(n[0]), m: midi, b: n[1], at: at };
                at += n[1];
                if (midi !== null) {
                    count++;
                    if (midi < lo) { lo = midi; }
                    if (midi > hi) { hi = midi; }
                }
                return entry;
            });
            var bassMidi = freq_midi(AGAUDIO._piece.note_freq(def.bass));
            var bassLine = [], beat = 0;
            notes.forEach(function(n) {
                if ((beat % cfg.bassEvery) === 0) {
                    bassLine.push({ n: def.bass, m: bassMidi, at: beat, b: 3.6 });
                }
                beat += n[1];
            });
            return {
                name: name, piece: def.piece, bassName: def.bass, bassEvery: cfg.bassEvery,
                notes: count, beats: at,
                seconds: Math.round(at * cfg.BEAT),
                score: score, lo: lo, hi: hi, bassLine: bassLine
            };
        });
    }

    // full-piece score for the dev gallery piece rows: the piece's MELODY
    // (section transpositions already applied by make_piece) as score entries
    // (same shape as motif_info's), the bass onsets (BASS_AT, each sounding
    // 3.6 beats), the loop length and the melody/bass MIDI bounds used to
    // scale the two-lane piano-roll strip
    function piece_score(name) {
        var p = AGAUDIO._piece.pieces[name];
        if (!p) { return null; }
        var at = 0, lo = Infinity, hi = -Infinity, blo = Infinity, bhi = -Infinity;
        var score = p.MELODY.map(function(n) {
            var midi = n[0] > 0 ? freq_midi(n[0]) : null;
            var entry = { n: midi === null ? null : note_name(n[0]), m: midi, b: n[1], at: at };
            at += n[1];
            if (midi !== null) {
                if (midi < lo) { lo = midi; }
                if (midi > hi) { hi = midi; }
            }
            return entry;
        });
        var bass = p.BASS_AT.map(function(be) {
            var midi = freq_midi(be.freq);
            if (midi < blo) { blo = midi; }
            if (midi > bhi) { bhi = midi; }
            return { n: note_name(be.freq), m: midi, at: be.beat, b: 3.6 };
        });
        return {
            name: name, score: score, bass: bass, beats: p.TOTAL_BEATS,
            lo: lo, hi: hi, bassLo: blo, bassHi: bhi, beatSec: p.BEAT,
            sections: p.SECTION_AT
        };
    }

    function motif_playing() { return current; }

    // current beat inside the loop (0..total), or -1 when no motif plays;
    // beat 0 sounds at play.origin, the loop wraps every play.total beats
    function motif_beat() {
        if (!current || !play || !AGAUDIO._dev.running()) { return -1; }
        var elapsed = AGAUDIO._dev.now() - play.origin;
        if (elapsed < 0) { return 0; }
        return (elapsed / play.beatSec) % play.total;
    }

    return {
        play_motif: play_motif,
        stop_motif: stop_motif,
        motif_info: motif_info,
        motif_playing: motif_playing,
        motif_beat: motif_beat,
        piece_score: piece_score
    };
})();
