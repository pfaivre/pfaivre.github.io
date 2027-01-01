// Score compiler for Ange Gardien audio: turns the score catalog
// (score-data.mjs) into score events. One common parser (parseScore)
// reads the NOTE:beats token format for every score — the looping
// arrangements and the one-shot win fanfare — and the builders derive
// the bass, arpeggio and percussion tracks from each score's own data,
// with no per-score branching. Pure functions: no Web Audio, no state.
// The engine (engine.mjs) imports the compiled scores and owns
// everything that makes sound.

import { SEMI, ORDER, VOICE_NAMES, VOICES, BEATS_PER_BAR, CHORDS, PERC_VOLS, PERC_SECONDS, PERC_PITCH, PERC_KICK_SLIDE, SCORES } from './score-data.mjs';

function note_freq(name) {
    if (name === 'R') { return 0; }
    var m = /^([A-G]#?)(\d)$/.exec(name);
    var midi = SEMI[m[1]] + (parseInt(m[2], 10) + 1) * 12;
    return 440 * Math.pow(2, (midi - 69) / 12);
}
function freq_midi(freq) {
    return Math.round(69 + 12 * Math.log(freq / 440) / Math.LN2);
}
// Merge a VOICES recipe with the score's voice overrides. Nested recipes
// (env, vibrato) merge field-wise so a score only repeats the fields it
// actually changes.
function merge_voice(name, data) {
    var base = VOICES[name], over = (data.voice || {})[name] || {};
    var m = {};
    for (var k in base) { m[k] = base[k]; }
    for (var k2 in over) {
        var bv = base[k2], ov = over[k2];
        if (bv && ov && typeof bv === 'object' && typeof ov === 'object') {
            var merged = {};
            for (var k3 in bv) { merged[k3] = bv[k3]; }
            for (var k4 in ov) { merged[k4] = ov[k4]; }
            m[k2] = merged;
        } else {
            m[k2] = ov;
        }
    }
    return m;
}
// Score entries stay pure pitch/rhythm data: the voice recipe is
// resolved at emission time from the active score (music_tone),
// never stamped onto the notes.
function make_note(name, at, beats, voice, vol, gate, seconds) {
    var freq = name && name !== 'R' ? note_freq(name) : 0;
    return {
        n: freq ? name : null, m: freq ? freq_midi(freq) : null,
        f: freq, at: at, b: beats, voice: voice,
        vol: vol, gate: gate === undefined ? 0.8 : gate, seconds: seconds || 0
    };
}
// Common score parser: reads NOTE:beats token lines (one line per bar,
// 'R' for rests) into beat-based score events. Shared by every score —
// looping arrangements and the one-shot fanfare alike. Rests stay in the
// tracks as silent events so scores remain contiguous; the transport and
// the gallery filter them out via sounding().
// options: voice, vol, gate.
function parseScore(lines, options) {
    var opts = options || {};
    var notes = [];
    lines.forEach(function(line, bar) {
        var at = bar * BEATS_PER_BAR;
        line.trim().split(/\s+/).forEach(function(tok) {
            var parts = tok.split(':');
            var beats = parseFloat(parts[1]);
            notes.push(make_note(parts[0], at, beats, opts.voice, opts.vol, opts.gate));
            at += beats;
        });
    });
    return notes;
}
// Walk the chord progression segment by segment, in beats.
function each_segment(progression, fn) {
    progression.forEach(function(segments, bar) {
        var at = bar * BEATS_PER_BAR;
        segments.forEach(function(seg) {
            fn(seg, at, bar);
            at += seg.beats;
        });
    });
}
// Bass track from the score's bass style: 'held' plays one note per
// chord segment, 'pulse' repeats a step-long note every `every` beats.
function build_bass(data) {
    var notes = [];
    var style = data.bass;
    each_segment(data.progression, function(seg, at) {
        var chord = CHORDS[seg.chord];
        if (style.style === 'pulse') {
            for (var offset = 0; offset < seg.beats; offset += style.every) {
                notes.push(make_note(chord.bass, at + offset, style.step, 'bass', mix_vol(data, 'bass'), style.gate));
            }
        } else {
            notes.push(make_note(chord.bass, at, seg.beats, 'bass', mix_vol(data, 'bass'), style.gate));
        }
    });
    return notes;
}
// Arpeggio track from the score's arp style: one note every `step`
// beats from the chord's slow/fast pattern, on bars divisible by
// `barEvery` (1 = every bar).
function build_arp(data) {
    var notes = [];
    var style = data.arp;
    each_segment(data.progression, function(seg, at, bar) {
        if (bar % style.barEvery !== 0) { return; }
        var chord = CHORDS[seg.chord];
        var pattern = style.pattern === 'fast' ? chord.fast : chord.slow;
        for (var i = 0; i < seg.beats / style.step; i++) {
            notes.push(make_note(pattern[i % 4], at + i * style.step, style.step,
                'harmony', mix_vol(data, 'harmony'), style.gate));
        }
    });
    return notes;
}
// Percussion track from the score's perc pattern: per-bar offset lists
// for kicks, snares and hats, with per-kind note lengths. SPC700 noise
// channel style: pitched kick with a pitch drop, bandpassed noise snare,
// highpassed noise hats. The nominal f keeps the score sortable and
// auditable; the noise kind and slide are performance data resolved at
// emission time (noise_hit / music_tone).
function build_perc(data) {
    var notes = [];
    var pattern = data.perc;
    if (!pattern) { return notes; }
    for (var bar = 0; bar < data.bars; bar++) {
        var at = bar * BEATS_PER_BAR;
        pattern.kicks.forEach(function(offset) {
            var kick = make_note(null, at + offset, pattern.lengths.kick, 'tick', PERC_VOLS.kick, 1, PERC_SECONDS.kick);
            kick.f = PERC_PITCH.kick;
            kick.slide_to = PERC_KICK_SLIDE;
            notes.push(kick);
        });
        pattern.snares.forEach(function(offset) {
            var snare = make_note(null, at + offset, pattern.lengths.snare, 'tick', PERC_VOLS.snare, 1, PERC_SECONDS.snare);
            snare.f = PERC_PITCH.snare;
            snare.noise = 'snare';
            notes.push(snare);
        });
        pattern.hats.forEach(function(offset) {
            var hat = make_note(null, at + offset, pattern.lengths.hat, 'tick', PERC_VOLS.hat, 1, PERC_SECONDS.hat);
            hat.f = PERC_PITCH.hat;
            hat.noise = 'hat';
            notes.push(hat);
        });
    }
    return notes;
}
function sounding(notes) {
    return notes.filter(function(n) { return n.f > 0; });
}
// Volume of a voice in a score: the score's mix block wins; a voice
// without a mix entry (percussion, or an instrument not yet mixed into
// the score) falls back to a quiet default.
var DEFAULT_MIX_VOL = 0.12;
function mix_vol(data, voice) {
    return data.mix[voice] === undefined ? DEFAULT_MIX_VOL : data.mix[voice];
}
// Shared score assembly: stamp the track order on every sounding event and
// sort them for the transport — same for looping arrangements and one-shot
// scores.
function assemble_events(tracks) {
    var events = [];
    tracks.forEach(function(track, trackIndex) {
        sounding(track).forEach(function(n) {
            n.order = trackIndex;
            events.push(n);
        });
    });
    events.sort(function(a, b) { return a.at - b.at || a.order - b.order; });
    return events;
}
// A looping arrangement: composed lead lines over the shared progression,
// with generated bass, arpeggio and percussion tracks from the score's
// own styles, plus any extra composed tracks (more instruments) declared
// in the score's `extra` list. The optional second argument injects a
// score block directly (tests and tooling); by default the catalog block
// for `name` is used.
function build_arrangement(name, data) {
    data = data || SCORES[name];
    if (!data) { throw new Error('unknown score: ' + name); }
    var specs = {};
    VOICE_NAMES.forEach(function(v) { specs[v] = merge_voice(v, data); });
    var lead = parseScore(data.lead, { voice: 'lead', vol: mix_vol(data, 'lead'), gate: data.leadGate });
    var bass = build_bass(data);
    var arp = build_arp(data);
    var perc = build_perc(data);
    var extras = (data.extra || []).map(function(t) {
        return parseScore(t.lines, { voice: t.voice, vol: mix_vol(data, t.voice), gate: t.gate });
    });
    var totalBeats = data.bars * BEATS_PER_BAR;
    var pitches = sounding(lead).map(function(n) { return n.m; });
    var score = {
        name: name, label: data.label, pattern: data.pattern,
        beatSeconds: data.beat, bpm: 60 / data.beat,
        beats: totalBeats, totalBeats: totalBeats,
        durationSeconds: totalBeats * data.beat,
        coreSeconds: (data.bars / 2) * BEATS_PER_BAR * data.beat,
        loop: data.loop,
        score: lead, bass: bass, arp: arp, perc: perc,
        voices: specs, echoSeconds: data.beat / 2,
        lo: Math.min.apply(null, pitches), hi: Math.max.apply(null, pitches),
        leadNotes: sounding(lead).length, arpNotes: arp.length,
        bassNotes: bass.length, percNotes: perc.length,
        events: assemble_events([lead, arp, bass, perc].concat(extras))
    };
    if (extras.length) { score.extra = extras; }
    return score;
}
var CONTEXTS = {};
ORDER.forEach(function(name) { CONTEXTS[name] = build_arrangement(name); });

// The win fanfare: a one-shot score whose three pitched layers are fully
// composed lines (no generated tracks) and whose percussion is an
// explicit hit list.
function build_fanfare() {
    var data = SCORES.fanfare;
    var specs = {};
    VOICE_NAMES.forEach(function(v) { specs[v] = merge_voice(v, data); });
    var lead = parseScore(data.lead, { voice: 'lead', vol: mix_vol(data, 'lead'), gate: data.leadGate });
    var harmony = parseScore(data.harmony, { voice: 'harmony', vol: mix_vol(data, 'harmony'), gate: data.leadGate });
    var bass = parseScore(data.bass, { voice: 'bass', vol: mix_vol(data, 'bass'), gate: data.leadGate });
    var perc = data.perc.hits.map(function(p) {
        var ev = make_note(null, p.beat, data.perc.length, 'tick', PERC_VOLS[p.kind], 1, PERC_SECONDS[p.kind]);
        ev.f = PERC_PITCH[p.kind];
        ev.noise = p.kind === 'kick' ? null : p.kind;
        ev.slide_to = p.kind === 'kick' ? PERC_KICK_SLIDE : null;
        return ev;
    });
    var totalBeats = data.bars * BEATS_PER_BAR;
    var pitches = sounding(lead).map(function(n) { return n.m; });
    return {
        name: 'fanfare', label: data.label, pattern: data.pattern,
        beatSeconds: data.beat, bpm: 60 / data.beat,
        beats: totalBeats, totalBeats: totalBeats,
        durationSeconds: totalBeats * data.beat,
        loop: data.loop,
        score: lead, arp: harmony, bass: bass, perc: perc,
        voices: specs, echoSeconds: data.echo,
        lo: Math.min.apply(null, pitches), hi: Math.max.apply(null, pitches),
        leadNotes: sounding(lead).length, arpNotes: harmony.length,
        bassNotes: bass.length, percNotes: perc.length,
        events: assemble_events([lead, harmony, bass, perc])
    };
}
var FANFARE_SCORE = build_fanfare();

export { note_freq, parseScore, CONTEXTS, FANFARE_SCORE, build_arrangement };
