/* ange-gardien-audio-debug.js — DEV ONLY, loaded by debug-audio.html alone
   (never by the game): the motif audition player. Every hand-written melody
   pattern (motif) played alone on the music-box voice, looped until stopped —
   same lead/harmony/tick/bass voices as the piece that owns the motif, bass on
   the piece's bassEvery grid.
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

    function stop_motif() {
        if (timer) { clearInterval(timer); timer = null; }
        current = null;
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
        var pump = function() {
            if (!current) { return; }
            while (next < AGAUDIO._dev.now() + 0.7) {
                var n = notes[step];
                if (n[0] > 0) {
                    AGAUDIO._dev.note(n[0], next, n[1] * cfg.BEAT * cfg.legato, 'triangle', cfg.leadVol);
                    if (cfg.harmonyVol > 0) {
                        AGAUDIO._dev.note(n[0] * cfg.harmonyDown, next, n[1] * cfg.BEAT * cfg.legato,
                            'sine', cfg.harmonyVol);
                    }
                }
                if (cfg.tick && (beat % 1) === 0) {
                    AGAUDIO._dev.note(2800, next, 0.03, 'triangle', (beat % 4) === 0 ? 0.05 : 0.03);
                }
                if ((beat % cfg.bassEvery) === 0) {
                    AGAUDIO._dev.note(bassFreq, next, 3.6 * cfg.BEAT, 'sine', cfg.bassVol);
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

    // motif metadata for the dev gallery player list
    function motif_info() {
        return Object.keys(MOTIF_AUDITION).map(function(name) {
            var def = MOTIF_AUDITION[name];
            var cfg = AGAUDIO._piece.pieces[def.piece];
            var notes = AGAUDIO._piece.motifs[name];
            var beats = 0, count = 0;
            notes.forEach(function(n) { beats += n[1]; if (n[0] > 0) { count++; } });
            return {
                name: name, piece: def.piece, bass: def.bass,
                notes: count, beats: beats,
                seconds: Math.round(beats * cfg.BEAT)
            };
        });
    }

    function motif_playing() { return current; }

    return {
        play_motif: play_motif,
        stop_motif: stop_motif,
        motif_info: motif_info,
        motif_playing: motif_playing
    };
})();
