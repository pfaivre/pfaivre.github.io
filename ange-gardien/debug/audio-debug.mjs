import { createAudio } from '../src/audio/engine.mjs';

// The gallery's sound catalog as data: [label, kind, ev?]. Kind 'won'
// routes through event('won') (the win fanfare), every other kind through
// sfx(kind, ev) — the same calls the gallery buttons make, so the
// waveforms always show what the buttons play.
export const SFX_GALLERY = [
    ['Clic UI', 'click'],
    ['Poser une flèche', 'place'],
    ['Retirer une flèche', 'remove'],
    ['Lancer Toudou (whoosh)', 'launch'],
    ['Katana (coupe)', 'cut'],
    ['Pas (hop)', 'step'],
    ['Virage sur flèche', 'turn'],
    ['Carotte (miam)', 'carrot'],
    ['Pièce verte (10)', 'coin', { coin: 1 }],
    ['Pièce bleue (25)', 'coin', { coin: 2 }],
    ['Pièce rouge (50)', 'coin', { coin: 3 }],
    ['Légume Jackpotager (jingle)', 'vegetable'],
    ['Pièces aimantées (aimant)', 'aimant', { aimant_coins: [{ tier: 1 }, { tier: 3 }] }],
    ['Pas composé (virage + carotte + pièce)', 'move', { turn: 1, carrot: true, coin: 2 }],
    ['Achat boutique (cha-ching)', 'buy'],
    ['Rebond buisson (boing)', 'bounce', {}],
    ['Mine armée', 'move', { mines_armed: [{ x: 1, y: 0 }] }],
    ['Armement mine (clic)', 'mine_arm'],
    ['Explosion mine', 'mine', { mine: { x: 1, y: 0 } }],
    ['Mur', 'wall', {}],
    ['Sortie du plateau', 'off_grid', {}],
    ['Boucle', 'loop', {}],
    ['Bascule des murs (clunk)', 'toggle', { toggle: { flipped: 6 } }],
    ['Auto-lancement à 0 s', 'auto_launch', {}],
    ['Poof (sortie du plateau)', 'poof', { reason: 'sortie' }],
    ['Défaite (glissade descendante)', 'lost', { reason: 'mur' }],
    ['Victoire (fanfare)', 'won', {}]
];

// Render one gallery sound to PCM for its waveform: a throwaway engine
// instance runs the same graph and effect code inside an OfflineAudioContext,
// which stays suspended until startRendering — the engine's schedulable()
// gate exists for exactly this. Resolves to { samples, rate } or null when
// offline rendering is unavailable.
export function render_sound(entry, seconds) {
    var Offline = typeof OfflineAudioContext !== 'undefined' ? OfflineAudioContext
        : (typeof webkitOfflineAudioContext !== 'undefined' ? webkitOfflineAudioContext : null);
    if (!Offline) { return Promise.resolve(null); }
    var rate = 44100;
    var offline = null;
    var A = createAudio({ AudioContext: function() {
        offline = new Offline(1, Math.ceil(rate * seconds), rate);
        return offline;
    } });
    return A.unlock().then(function() {
        if (entry[1] === 'won') { A.event('won', entry[2] || {}); }
        else { A.sfx(entry[1], entry[2]); }
        return offline.startRendering();
    }).then(function(buf) {
        return buf ? { samples: buf.getChannelData(0), rate: rate } : null;
    });
}

export function createAudioDebug({ AGAUDIO }) {
    function perc_score(c) {
        return c.perc.map(function(n) {
            if (n.noise === 'snare') { return { n: 'SNARE', m: 38, at: n.at, b: n.b }; }
            if (n.noise === 'hat') { return { n: 'HAT', m: 96, at: n.at, b: n.b }; }
            return { n: 'KICK', m: 36, at: n.at, b: n.b };
        });
    }

    // Display mapping shared by every score — the looping arrangements and
    // the one-shot win fanfare — since both compile to the same shape.
    function score_info(s) {
        return {
            name: s.name, label: s.label, pattern: s.pattern,
            beatSeconds: s.beatSeconds, bpm: s.bpm,
            beats: s.beats, totalBeats: s.totalBeats,
            durationSeconds: s.durationSeconds,
            score: s.score, arp: s.arp, bass: s.bass, perc: perc_score(s),
            // Extra composed tracks (counter-melody, pad...): one entry
            // per track so the gallery can render a lane per instrument.
            extra: (s.extra || []).map(function(notes) {
                return { voice: notes.length ? notes[0].voice : '?', notes: notes };
            }),
            lo: s.lo, hi: s.hi,
            leadNotes: s.leadNotes, arpNotes: s.arpNotes,
            bassNotes: s.bassNotes, percNotes: s.percNotes
        };
    }

    function context_info() {
        return AGAUDIO._music.order.map(function(name) {
            var c = AGAUDIO._music.contexts[name];
            var info = score_info(c);
            info.coreSeconds = c.coreSeconds;
            return info;
        });
    }

    function play_context(name, fromBeat) {
        // Auditioning always re-enables music — the page's first-gesture
        // helper (ensure_audio) mutes it, and stop_context leaves it off —
        // first, so a seek restart (click-to-play) is audible immediately.
        AGAUDIO.set_music(true);
        if (!AGAUDIO.set_context(name, fromBeat)) { return false; }
        return AGAUDIO._dev.running() && AGAUDIO._dev.music_beat() >= 0;
    }
    function stop_context() { AGAUDIO.set_music(false); }
    function context_playing() {
        return AGAUDIO._dev.music_beat() >= 0 ? AGAUDIO.current_context() : null;
    }
    function context_beat() { return AGAUDIO._dev.music_beat(); }

    // The win fanfare is a one-shot score (loop: false) displayed on the
    // same lanes as the arrangements; it plays through event('won').
    function fanfare_info() { return score_info(AGAUDIO._music.fanfare); }
    function play_fanfare(fromBeat) {
        // Like play_context: auditioning always re-enables music — the page's
        // first-gesture helper (ensure_audio) mutes it, and stop_context
        // leaves it off, so without this the engine guard would silently
        // reject the fanfare.
        AGAUDIO.set_music(true);
        AGAUDIO.play_fanfare(fromBeat);
        return AGAUDIO._dev.fanfare_beat() >= 0;
    }
    function fanfare_beat() { return AGAUDIO._dev.fanfare_beat(); }
    // Audition one instrument through its recipe (voice board demo button).
    function audition_voice(voice) { return AGAUDIO._dev.audition(voice); }

    return {
        context_info: context_info,
        play_context: play_context,
        stop_context: stop_context,
        context_playing: context_playing,
        context_beat: context_beat,
        fanfare_info: fanfare_info,
        play_fanfare: play_fanfare,
        fanfare_beat: fanfare_beat,
        audition_voice: audition_voice
    };
}
