// Pure score data for Ange Gardien audio. Data only: no functions, no Web
// Audio, no state. The score compiler (score.mjs) turns this catalog into
// score events; the engine (engine.mjs) owns everything that makes sound.

// ===== Shared tables — drawn on by every score =====

var ECHO_FEEDBACK = 0.32, ECHO_CUTOFF = 2600, ECHO_OUTPUT = 0.5;

var SEMI = { C: 0, 'C#': 1, D: 2, 'D#': 3, E: 4, F: 5, 'F#': 6, G: 7, 'G#': 8, A: 9, 'A#': 10, B: 11 };

// Voice list — every instrument the engine can play. Adding an instrument
// means: a recipe below, a name here, and (optionally) composed lines in a
// score's `extra` tracks plus a mix volume.
var VOICE_NAMES = ['lead', 'harmony', 'tick', 'bass', 'counter', 'pad'];
// SPC700-style voice recipes: duty-cycle pulse wave (Fourier PeriodicWave),
// ADSR envelope, vibrato (shared per-voice LFO into the note detune) and an
// echo send level into the music-bus feedback delay. Each score's voice
// overrides merge field-wise, so a score only repeats the fields it changes.
// Recipes are resolved at emission time from the active score; score
// entries stay pure pitch/rhythm data.
var VOICES = {
lead: {
    wave: 0.25, type: 'triangle',
    env: { a: 0.01, d: 0.09, s: 0.65, r: 0.15 },
    vibrato: { rate: 5.5, depth: 12, delay: 0.15, fade: 0.25 },
    echo: 0.35
},
harmony: {
    wave: 0.125, type: 'sine',
    env: { a: 0.005, d: 0.05, s: 0.65, r: 0.08 },
    vibrato: null,
    echo: 0.12
},
bass: {
    wave: null, type: 'triangle',
    env: { a: 0.005, d: 0.06, s: 0.85, r: 0.06 },
    vibrato: null,
    echo: 0
},
tick: {
    wave: null, type: 'sine',
    env: null,
    vibrato: null,
    echo: 0.08
},
// Counter-melody: a plain square wave — reedy and distinct from the pulse
// lead and the arpeggio — no vibrato, moderate echo.
counter: {
    wave: null, type: 'square',
    env: { a: 0.005, d: 0.07, s: 0.55, r: 0.12 },
    vibrato: null,
    echo: 0.2
},
// Pad: a soft sustained triangle with a slow attack and long release,
// for held harmonies under a track.
pad: {
    wave: null, type: 'triangle',
    env: { a: 0.06, d: 0.2, s: 0.7, r: 0.35 },
    vibrato: null,
    echo: 0.25
}
};

var BEATS_PER_BAR = 4;

// Chord dictionary: the bass note and the slow/fast arpeggio patterns.
var CHORDS = {
    C:  { bass: 'C3', slow: ['C4', 'G4', 'E4', 'G4'], fast: ['C4', 'E4', 'G4', 'E4'] },
    Am: { bass: 'A2', slow: ['A3', 'E4', 'C4', 'E4'], fast: ['A3', 'C4', 'E4', 'C4'] },
    F:  { bass: 'F2', slow: ['F3', 'C4', 'A3', 'C4'], fast: ['F3', 'A3', 'C4', 'A3'] },
    G:  { bass: 'G2', slow: ['G3', 'D4', 'B3', 'D4'], fast: ['G3', 'B3', 'D4', 'B3'] },
    Dm: { bass: 'D3', slow: ['D4', 'A4', 'F4', 'A4'], fast: ['D4', 'F4', 'A4', 'F4'] }
};

// The chord progression the three looping arrangements share: 8 bars
// played twice (16 bars per loop).
var PROGRESSION_CORE = [
    [{ chord: 'C', beats: 4 }],
    [{ chord: 'Am', beats: 4 }],
    [{ chord: 'F', beats: 4 }],
    [{ chord: 'G', beats: 4 }],
    [{ chord: 'C', beats: 4 }],
    [{ chord: 'Am', beats: 4 }],
    [{ chord: 'Dm', beats: 2 }, { chord: 'G', beats: 2 }],
    [{ chord: 'C', beats: 4 }]
];
var PROGRESSION = PROGRESSION_CORE.concat(PROGRESSION_CORE);

// Percussion recipe numbers, shared by the running arrangement and the win
// fanfare so both sit in the same mix.
var PERC_VOLS = { kick: 0.48, snare: 0.38, hat: 0.20 };
var PERC_SECONDS = { kick: 0.12, snare: 0.15, hat: 0.05 };
var PERC_PITCH = { kick: 90, snare: 190, hat: 3000 };
var PERC_KICK_SLIDE = 60;

// Noise percussion recipes (SPC700 noise channel approximation): the shared
// white-noise buffer through a kind-specific filter and a fast decay
// envelope. Unknown kinds are refused rather than silently rendered as
// another instrument. Each hit disconnects its whole chain when ended.
var NOISE_RECIPES = {
    hat: { filter: 'highpass', freq: 5000, q: 0 },
    snare: { filter: 'bandpass', freq: 1800, q: 0.9 }
};

// ===== Score catalog — one block per score =====
// Each block identifies its score completely: display metadata (label,
// pattern), playback policy (loop), tempo (beat, seconds per beat), lead
// articulation (leadGate), mix (per-voice volumes), voice recipe overrides,
// length (bars), and its note material — composed lines (lead; harmony and
// bass for the fanfare) or generated tracks (bass/arp styles, perc pattern)
// over the shared progression. A score can add composed tracks for more
// instruments via `extra`: one { voice, lines, gate } entry per additional
// voice, appended after the four base tracks. Arrangements echo at half a
// beat; the fanfare sets its own echo time.
var SCORES = {
    navigation: {
        label: 'Navigation — thème complet',
        pattern: 'lead pulse 25 % vibrato écho, arpège lent racine - quinte - tierce - quinte, basse triangle, contre-chant et nappe',
        loop: true,
        beat: 0.88,
        leadGate: 0.82,
        mix: { lead: 0.17, harmony: 0.13, bass: 0.22, counter: 0.09, pad: 0.07 },
        voice: {},
        bars: 16,
        progression: PROGRESSION,
        lead: [
            'E5:.5 G5:.5 A5:1 G5:.5 E5:.5 D5:1',
            'C5:.5 E5:.5 A5:1 G5:.5 E5:.5 C5:1',
            'D5:.5 F5:.5 A5:1 G5:.5 F5:.5 E5:1',
            'D5:.5 G5:.5 B5:1 A5:.5 G5:.5 D5:1',
            'E5:.5 G5:.5 C6:1 B5:.5 G5:.5 E5:1',
            'A5:.5 G5:.5 E5:1 D5:.5 C5:.5 A4:1',
            'D5:.5 F5:.5 A5:1 G5:.5 F5:.5 D5:1',
            'E5:.5 D5:.5 C5:2 R:1',
            'E5:.5 G5:.5 A5:1 G5:.5 E5:.5 D5:1',
            'C5:.5 E5:.5 A5:1 G5:.5 E5:.5 C5:1',
            'D5:.5 F5:.5 A5:1 G5:.5 F5:.5 E5:1',
            'D5:.5 G5:.5 B5:1 A5:.5 G5:.5 D5:1',
            'E5:.5 G5:.5 C6:1 B5:.5 G5:.5 E5:1',
            'A5:.5 G5:.5 E5:1 D5:.5 C5:.5 A4:1',
            'D5:.5 F5:.5 A5:1 B5:.5 G5:.5 D5:1',
            'G5:.5 E5:.5 D5:1 C5:2'
        ],
        bass: { style: 'held', gate: 0.94 },
        arp: { step: 1, pattern: 'slow', barEvery: 1, gate: 0.68 },
        perc: null,
        // Counter-melody: half notes in E4-D5, chord tones with passing
        // notes, answering the lead's phrases. Pad: sustained chord roots
        // and fifths (two lines sounding together) gluing each bar.
        extra: [
            { voice: 'counter', gate: 0.9, lines: [
                'E4:2 G4:2',
                'A4:2 C5:2',
                'A4:2 G4:2',
                'B4:2 D5:2',
                'C5:2 G4:2',
                'E4:2 A4:2',
                'F4:2 B4:2',
                'G4:2 E4:2',
                'E4:2 G4:2',
                'A4:2 C5:2',
                'C5:2 A4:2',
                'D5:2 B4:2',
                'C5:2 D5:2',
                'C5:2 A4:2',
                'A4:2 B4:2',
                'G4:2 C5:2'
            ] },
            { voice: 'pad', gate: 1, lines: [
                'C4:4',
                'A3:4',
                'F3:4',
                'G3:4',
                'C4:4',
                'A3:4',
                'D4:2 G3:2',
                'C4:4',
                'C4:4',
                'A3:4',
                'F3:4',
                'G3:4',
                'C4:4',
                'A3:4',
                'D4:2 G3:2',
                'C4:4'
            ] },
            { voice: 'pad', gate: 1, lines: [
                'G4:4',
                'E4:4',
                'C4:4',
                'D4:4',
                'G4:4',
                'E4:4',
                'A4:2 D4:2',
                'G4:4',
                'G4:4',
                'E4:4',
                'C4:4',
                'D4:4',
                'G4:4',
                'E4:4',
                'A4:2 D4:2',
                'G4:4'
            ] }
        ]
    },
    placing: {
        label: 'Placement — motif espacé',
        pattern: 'motif espacé, lead pulse 25 % vibrato écho, arpège en début de phrase, basse tenue',
        loop: true,
        beat: 0.88,
        leadGate: 0.82,
        mix: { lead: 0.15, harmony: 0.11, bass: 0.18 },
        voice: {},
        bars: 16,
        progression: PROGRESSION,
        lead: [
            'E5:1 G5:1 R:2',
            'R:1 A5:1 G5:1 R:1',
            'R:2 F5:1 E5:1',
            'D5:2 R:2',
            'R:4',
            'E5:1 D5:1 R:2',
            'R:2 D5:1 F5:1',
            'E5:1 D5:1 C5:2',
            'E5:1 G5:1 R:2',
            'R:1 A5:1 G5:1 R:1',
            'R:2 F5:1 E5:1',
            'D5:2 R:2',
            'R:4',
            'R:4',
            'R:2 D5:1 R:1',
            'R:1 E5:1 D5:1 C5:1'
        ],
        bass: { style: 'held', gate: 0.94 },
        arp: { step: 1, pattern: 'fast', barEvery: 4, gate: 0.68 },
        perc: null
    },
    running: {
        label: 'Course — double tempo',
        pattern: 'double tempo : lead pulse 12,5 % vibrato rapide, arpège de croches, basse temps 1/3, kick snare hat bruités',
        loop: true,
        beat: 0.44,
        leadGate: 0.82,
        mix: { lead: 0.14, harmony: 0.10, bass: 0.20 },
        voice: {
            lead: { wave: 0.125,
                vibrato: { rate: 6.5, depth: 14, delay: 0.1, fade: 0.18 } },
            harmony: { wave: 0.25 }
        },
        bars: 16,
        progression: PROGRESSION,
        lead: [
            'E5:.5 R:.5 G5:.5 R:.5 A5:.5 R:.5 G5:.5 R:.5',
            'C5:.5 R:.5 E5:.5 R:.5 A5:.5 R:.5 G5:.5 R:.5',
            'D5:.5 R:.5 F5:.5 R:.5 A5:.5 R:.5 G5:.5 R:.5',
            'D5:.5 R:.5 G5:.5 R:.5 B5:.5 R:.5 A5:.5 R:.5',
            'E5:.5 R:.5 G5:.5 R:.5 C6:.5 R:.5 B5:.5 R:.5',
            'A5:.5 R:.5 G5:.5 R:.5 E5:.5 R:.5 D5:.5 R:.5',
            'D5:.5 R:.5 F5:.5 R:.5 A5:.5 R:.5 G5:.5 R:.5',
            'E5:.5 R:.5 D5:.5 R:.5 C5:1 R:1',
            'E5:.5 R:.5 G5:.5 R:.5 A5:.5 R:.5 G5:.5 R:.5',
            'C5:.5 R:.5 E5:.5 R:.5 A5:.5 R:.5 G5:.5 R:.5',
            'D5:.5 R:.5 F5:.5 R:.5 A5:.5 R:.5 G5:.5 R:.5',
            'D5:.5 R:.5 G5:.5 R:.5 B5:.5 R:.5 A5:.5 R:.5',
            'E5:.5 R:.5 G5:.5 R:.5 C6:.5 R:.5 B5:.5 R:.5',
            'A5:.5 R:.5 G5:.5 R:.5 E5:.5 R:.5 D5:.5 R:.5',
            'D5:.5 R:.5 F5:.5 R:.5 B5:.5 R:.5 G5:.5 R:.5',
            'G5:.5 R:.5 E5:.5 R:.5 D5:1 C5:1'
        ],
        bass: { style: 'pulse', every: 2, step: 1, gate: 0.78 },
        arp: { step: 0.5, pattern: 'fast', barEvery: 1, gate: 0.62 },
        perc: {
            kicks: [0, 2], snares: [1, 3], hats: [0.5, 1.5, 2.5, 3.5],
            lengths: { kick: 0.25, snare: 0.25, hat: 0.125 }
        }
    },
    // Win fanfare: a one-shot composed jingle played on 'won' through the
    // music voices, then the music stays silent until the next context
    // selection. C major, three 4-beat bars at 0.2 s per beat (2.4 s
    // total, landing just before the win modal). Bar 1 arpeggiates up the
    // tonic chord to a held C6, bar 2 rises through the dominant to a
    // held D6, bar 3 flourishes down and resolves on a held C6 over a
    // final C major sonority, with a snare roll into the last hit.
    fanfare: {
        label: 'Fanfare de victoire',
        pattern: 'do majeur : arpège montant, dominante, résolution sur do tenu — reprise à la fermeture du niveau',
        loop: false,
        beat: 0.2,
        echo: 0.3,
        leadGate: 1,
        // Same mix as navigation, on purpose: the fanfare sits in the
        // navigation sound world.
        mix: { lead: 0.17, harmony: 0.13, bass: 0.22 },
        voice: {},
        bars: 3,
        lead: [
            'G4:.5 C5:.5 E5:.5 G5:.5 C6:2',
            'B4:.5 D5:.5 G5:.5 B5:.5 D6:2',
            'E6:.5 D6:.5 C6:.5 G5:.5 C6:2'
        ],
        harmony: [
            'E5:2 G5:2',
            'D5:2 G5:2',
            'G5:2 E5:2'
        ],
        bass: [
            'C3:2 G2:2',
            'G2:4',
            'C3:4'
        ],
        perc: {
            length: 0.5,
            hits: [
                { beat: 0, kind: 'kick' }, { beat: 2, kind: 'snare' },
                { beat: 4, kind: 'kick' }, { beat: 6, kind: 'snare' },
                { beat: 8, kind: 'kick' }, { beat: 8, kind: 'hat' },
                { beat: 8.5, kind: 'hat' }, { beat: 9, kind: 'hat' }, { beat: 9, kind: 'snare' },
                { beat: 9.5, kind: 'hat' }, { beat: 9.5, kind: 'snare' },
                { beat: 10, kind: 'kick' }, { beat: 10, kind: 'snare' }
            ]
        }
    }
};

// The looping arrangements, in context-switch order.
var ORDER = ['navigation', 'placing', 'running'];

export { SEMI, ORDER, VOICE_NAMES, VOICES, BEATS_PER_BAR, CHORDS, PERC_VOLS, PERC_SECONDS, PERC_PITCH, PERC_KICK_SLIDE, ECHO_FEEDBACK, ECHO_CUTOFF, ECHO_OUTPUT, NOISE_RECIPES, SCORES };
