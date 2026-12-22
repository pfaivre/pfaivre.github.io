/* ange-gardien-audio-debug.js — DEV ONLY, loaded by debug-audio.html alone.
   Gallery adapter for the shipped three-context music engine. Score data and
   scheduling stay in ange-gardien-audio.js; this file only exposes the small
   player/transport interface used by the dev page. */

var AGDEBUG = (function() {
    // Display-only rows for the two percussion timbres; live audio is unchanged.
    function perc_score(c) {
        return c.perc.map(function(n) {
            var kick = n.f < 200;
            return { n: kick ? 'KICK' : 'HAT', m: kick ? 36 : 96, at: n.at, b: n.b };
        });
    }

    function context_info() {
        return AGAUDIO._music.order.map(function(name) {
            var c = AGAUDIO._music.contexts[name];
            return {
                name: name, label: c.label, pattern: c.pattern,
                beatSeconds: c.beatSeconds, bpm: c.bpm,
                beats: c.beats, totalBeats: c.totalBeats,
                durationSeconds: c.durationSeconds, coreSeconds: c.coreSeconds,
                score: c.score, arp: c.arp, bass: c.bass, perc: perc_score(c), lo: c.lo, hi: c.hi,
                leadNotes: c.leadNotes, arpNotes: c.arpNotes,
                bassNotes: c.bassNotes, percNotes: c.percNotes
            };
        });
    }

    function play_context(name) {
        if (!AGAUDIO.set_context(name)) { return false; }
        AGAUDIO.set_music(true);
        return AGAUDIO._dev.running() && AGAUDIO._dev.music_beat() >= 0;
    }
    function stop_context() { AGAUDIO.set_music(false); }
    function context_playing() {
        return AGAUDIO._dev.music_beat() >= 0 ? AGAUDIO.current_context() : null;
    }
    function context_beat() { return AGAUDIO._dev.music_beat(); }

    return {
        context_info: context_info,
        play_context: play_context,
        stop_context: stop_context,
        context_playing: context_playing,
        context_beat: context_beat
    };
})();
