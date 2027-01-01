export function createAudioDebug({ AGAUDIO }) {
    function perc_score(c) {
        return c.perc.map(function(n) {
            if (n.noise === 'snare') { return { n: 'SNARE', m: 38, at: n.at, b: n.b }; }
            if (n.noise === 'hat') { return { n: 'HAT', m: 96, at: n.at, b: n.b }; }
            return { n: 'KICK', m: 36, at: n.at, b: n.b };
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
}
