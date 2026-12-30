/* rummikub-dump.mjs — on-demand game-state dumps, to capture positions where
   the move search (find_hint / ai_play_turn) may have missed a move. Pure
   and headless-safe: no DOM at load. In the browser it exposes two console
   entry points:

     rummikub_dump()           copy + return the current position (the console
                               shows the returned text once — no extra log)
     rummikub_dump({as: opp})  dump an AI opponent's point of view (the same
                               rack swap run_as performs), e.g.
                               rummikub_dump({as: state.opponents[0]})
     rummikub_load(text)       install a dumped position into the live game
                               and re-render; returns false on a bad dump

   In tests the functions are exported like every other top-level
   declaration: dump_state() -> string|null, parse_dump(str) -> object|null,
   load_dump(str) -> bool. load_dump never calls save_game, so loading a
   dump for inspection does not clobber the persisted real game — a reload
   restores it.

   Dump format (colors as letters N/R/B/O, J = joker; the pool is listed in
   array order, so the LAST token is the next tile drawn):

     rummikub/1 mode=ai diff=hard jokers=1 init=1 turn=14
     rack: 7N 3R 11B J
     table: [1N 1R 1B] [5B 6B 7B] [9O 10O J]
     pool: 13O 13B 12R ...
     opp: IA Camille init=0 rack=5N 6N 7N
     start-rack: ...      <- only when the turn has pending (unvalidated)
     start-table: [...]       changes: the committed position to restore
     played: 7N 3R       <- v14 diagnostic lines (bug reports): highlight
     moved: 11B#2            windows and AI-round flag, so a reported dot/undo
     moved-pending: J#1      bug reloads with the very state being reported
     ai-round: 1

   Tile identity: rack/table/pool/opp lines are plain tokens. References to
   existing tiles (start-*, played, moved, moved-pending) carry an optional
   #n occurrence suffix — the 1-based position of the tile among same-token
   tiles in the canonical traversal (rack line first, then table melds in
   order) — written whenever the token is duplicated, so duplicate tiles
   round-trip exactly even when the live and start layouts differ. Refs
   without a suffix resolve best-effort (legacy dumps). A loaded pending
   position seeds one turn_start undo snapshot (« Annuler le coup » reverts
   the loaded moves in a single step; the per-move history is not serialized).

   The compact text is the default because it is readable when shared; the
   localStorage save JSON is accepted too: rummikub_load() parses any string
   starting with '{' as a save payload and validates it through the same
   restore_saved_payload() as a real save (ids and history included), and
   rummikub_dump('json') emits exactly what save_game() persists.

   Automatic per-turn log: with a ?dumplog URL parameter (or
   rummikub_dumplog(true) in the console), every committed turn — save_game
   is the single commit point — and every AI opponent's decision point are
   appended to a localStorage ring buffer (last 50, key 'rummikub-dumps')
   and echoed to the console. rummikub_dumps() returns the buffered texts.

   Depends on rummikub-rules.mjs, rummikub-engine.mjs (run_as for the
   opponent view), rummikub-ui.mjs (render) and ../storage.mjs. */

import { COLORS, settings, make_tile } from './rummikub-rules.mjs';
import { load_json, save_json } from '../storage.mjs';
import {
    state, set_state, snapshot, run_as, has_pending_changes, save_payload,
    restore_saved_payload, set_selected, next_game_id, set_state_dump_logger,
    seed_loaded_pending_undo
} from './rummikub-engine.mjs';
import { render } from './rummikub-ui.mjs';

export var DUMP_HEADER = 'rummikub/1';

// color letter -> index into COLORS, built from COLORS (N/R/B/O)
export var DUMP_COLOR_LETTERS = {};
for (var dump_color_i = 0; dump_color_i < COLORS.length; dump_color_i++) {
    DUMP_COLOR_LETTERS[COLORS[dump_color_i].charAt(0).toUpperCase()] = dump_color_i;
}

export function dump_tile_token(tile) {
    return tile.color === 'joker' ? 'J' :
        tile.number + COLORS[tile.color].charAt(0).toUpperCase();
}

// 'J' -> { color: 'joker', number: 0 }, '7R' -> { color: 1, number: 7 },
// '13N#2' -> the same plus occ: 2 (occurrence suffix, see the format notes
// at the top of this file). Anything else -> null.
export function parse_tile_token(tok) {
    var occ = null;
    var hash = tok.indexOf('#');
    if (hash !== -1) {
        var suffix = tok.slice(hash + 1);
        if (!/^[1-9]\d*$/.test(suffix)) {
            return null;
        }
        occ = parseInt(suffix, 10);
        tok = tok.slice(0, hash);
    }
    var spec;
    if (tok === 'J') {
        spec = { color: 'joker', number: 0 };
    } else {
        var m = /^([1-9]|1[0-3])([A-Z])$/.exec(tok);
        if (!m || DUMP_COLOR_LETTERS[m[2]] === undefined) {
            return null;
        }
        spec = { color: DUMP_COLOR_LETTERS[m[2]], number: parseInt(m[1], 10) };
    }
    if (occ !== null) {
        spec.occ = occ;
    }
    return spec;
}

export function dump_tile_list(tiles) {
    return tiles.map(dump_tile_token).join(' ');
}

// Parses a space-separated tile list into specs; null on any bad token.
// An empty string is a valid empty list.
export function parse_tile_list(text) {
    text = text.trim();
    if (text === '') {
        return [];
    }
    var toks = text.split(/\s+/);
    var specs = [];
    for (var i = 0; i < toks.length; i++) {
        var s = parse_tile_token(toks[i]);
        if (!s) {
            return null;
        }
        specs.push(s);
    }
    return specs;
}

export function dump_meld_list(table) {
    return table.map(function(meld) { return '[' + dump_tile_list(meld) + ']'; }).join(' ');
}

// Parses '[1N 1R 1B] [5B 6B 7B]' into arrays of specs; null on malformed input
// (including empty melds — the table never holds one).
export function parse_meld_list(text) {
    text = text.trim();
    if (text === '') {
        return [];
    }
    if (text.charAt(0) !== '[' || text.charAt(text.length - 1) !== ']') {
        return null;
    }
    var groups = text.slice(1, -1).split('] [');
    var melds = [];
    for (var i = 0; i < groups.length; i++) {
        var meld = parse_tile_list(groups[i]);
        if (!meld || meld.length === 0) {
            return null;
        }
        melds.push(meld);
    }
    return melds;
}

// Serialize a reference to an existing live tile: the plain token, plus a
// #n occurrence suffix when the token appears several times in the traversal
// (n = 1-based position among same-token tiles). Identity is matched by
// object reference — turn_start and the highlight windows hold the same
// objects as the live rack/table. The traversal must be the dumped rack line
// followed by the table melds in order: load_dump resolves suffixes against
// the same order.
function dump_tile_ref(tile, traversal) {
    var token = dump_tile_token(tile);
    var count = 0;
    var index = 0;
    for (var i = 0; i < traversal.length; i++) {
        if (dump_tile_token(traversal[i]) === token) {
            count++;
            if (traversal[i] === tile) {
                index = count;
            }
        }
    }
    return count > 1 && index > 0 ? token + '#' + index : token;
}

function dump_ref_list(tiles, traversal) {
    return tiles.map(function(t) { return dump_tile_ref(t, traversal); }).join(' ');
}

function dump_ref_melds(table, traversal) {
    return table.map(function(meld) {
        return '[' + dump_ref_list(meld, traversal) + ']';
    }).join(' ');
}

// Serializes the current position. opts.as dumps an AI opponent's view
// instead of the human's (rack/init swapped like run_as does); the opponents
// lines are dumped either way, so a test can replay an AI decision with
// run_as(opp, ...). opts.format === 'json' (or opts === 'json') emits the
// exact save payload instead of the compact text. Returns null when there is
// no game.
export function dump_state(opts) {
    if (!state) {
        return null;
    }
    if (opts === 'json') {
        opts = { format: 'json' };
    }
    opts = opts || {};
    if (opts.format === 'json') {
        if (opts.as) {
            return JSON.stringify(run_as(opts.as, function() { return save_payload(); }), null, 1);
        }
        return JSON.stringify(save_payload(), null, 1);
    }
    var rack = state.rack;
    var initial = state.initial_done;
    if (opts && opts.as) {
        rack = opts.as.rack;
        initial = opts.as.initial_done;
    }
    var lines = [DUMP_HEADER + ' mode=' + settings.mode +
        ' diff=' + settings.ai_difficulty +
        ' jokers=' + (settings.include_jokers ? '1' : '0') +
        ' init=' + (initial ? '1' : '0') +
        ' turn=' + state.history.length];
    lines.push('rack: ' + dump_tile_list(rack));
    lines.push('table: ' + dump_meld_list(state.table));
    lines.push('pool: ' + dump_tile_list(state.pool));
    (state.opponents || []).forEach(function(opp) {
        lines.push('opp: ' + opp.name + ' init=' + (opp.initial_done ? '1' : '0') +
            ' rack=' + dump_tile_list(opp.rack));
    });
    // occurrence numbering traversal: the dumped rack line, then the table —
    // the same order load_dump traverses when resolving #n suffixes
    var traversal = rack.slice();
    state.table.forEach(function(meld) {
        meld.forEach(function(t) { traversal.push(t); });
    });
    if (has_pending_changes()) {
        lines.push('start-rack: ' + dump_ref_list(state.turn_start.rack, traversal));
        lines.push('start-table: ' + dump_ref_melds(state.turn_start.table, traversal));
    }
    // v14 diagnostic lines (bug reports): the highlight windows and the
    // AI-round flag, so a reported dot/undo bug reloads with the very state
    // being reported. Ids resolve to live tiles; stale ids are skipped.
    var by_id = {};
    traversal.forEach(function(t) { by_id[t.id] = t; });
    function dump_id_refs(ids) {
        var toks = [];
        (ids || []).forEach(function(id) {
            if (by_id[id]) {
                toks.push(dump_tile_ref(by_id[id], traversal));
            }
        });
        return toks.join(' ');
    }
    var played = dump_id_refs(state.last_played);
    if (played !== '') {
        lines.push('played: ' + played);
    }
    var moved = dump_id_refs(state.last_moved);
    if (moved !== '') {
        lines.push('moved: ' + moved);
    }
    var moved_pending = dump_id_refs(state.moved_pending);
    if (moved_pending !== '') {
        lines.push('moved-pending: ' + moved_pending);
    }
    if (state.ai_round_pending) {
        lines.push('ai-round: 1');
    }
    return lines.join('\n');
}

// Parses a dump back into plain specs ({ color, number } per tile).
// Returns null on any malformed line, unknown header key, illegal tile
// multiset (more than two copies of a color/number, or more than two
// jokers — start-* lines reference the same tiles as rack/table and are
// not counted). Meld legality is NOT checked: a dump may capture a pending
// (not yet validated) position.
export function parse_dump(str) {
    if (typeof str !== 'string') {
        return null;
    }
    var lines = str.split('\n');
    while (lines.length > 0 && lines[lines.length - 1].trim() === '') {
        lines.pop();
    }
    if (lines.length === 0 || lines[0].trim().indexOf(DUMP_HEADER) !== 0) {
        return null;
    }
    var fields = {};
    var pairs = lines[0].trim().slice(DUMP_HEADER.length).trim().split(/\s+/);
    for (var i = 0; i < pairs.length; i++) {
        if (pairs[i] === '') {
            continue;
        }
        var eq = pairs[i].indexOf('=');
        if (eq <= 0) {
            return null;
        }
        fields[pairs[i].slice(0, eq)] = pairs[i].slice(eq + 1);
    }
    if (fields.mode !== 'training' && fields.mode !== 'ai') {
        return null;
    }
    if (['easy', 'normal', 'hard'].indexOf(fields.diff) === -1) {
        return null;
    }
    if (fields.jokers !== '0' && fields.jokers !== '1') {
        return null;
    }
    if (fields.init !== '0' && fields.init !== '1') {
        return null;
    }
    if (fields.turn !== undefined && !/^\d+$/.test(fields.turn)) {
        return null;
    }
    var known = { mode: true, diff: true, jokers: true, init: true, turn: true };
    for (var f in fields) {
        if (!known[f]) {
            return null;
        }
    }
    var d = {
        mode: fields.mode,
        diff: fields.diff,
        jokers: fields.jokers === '1',
        init: fields.init === '1',
        turn: fields.turn === undefined ? null : parseInt(fields.turn, 10),
        rack: null,
        table: null,
        pool: null,
        opponents: [],
        start: null,
        // v14 diagnostic lines (tile refs with optional #n suffixes)
        played: null,
        moved: null,
        moved_pending: null,
        ai_round: null
    };
    var have = { rack: false, table: false, pool: false };
    var start_rack = null;
    var start_table = null;
    for (var li = 1; li < lines.length; li++) {
        var line = lines[li].trim();
        if (line === '') {
            return null; // no blank lines inside a dump
        }
        var colon = line.indexOf(':');
        if (colon === -1) {
            return null;
        }
        var key = line.slice(0, colon);
        var rest = line.slice(colon + 1).trim();
        if (key === 'rack' || key === 'pool') {
            if (have[key]) {
                return null;
            }
            have[key] = true;
            var specs = parse_tile_list(rest);
            if (!specs) {
                return null;
            }
            d[key] = specs;
        } else if (key === 'table') {
            if (have.table) {
                return null;
            }
            have.table = true;
            var melds = parse_meld_list(rest);
            if (!melds) {
                return null;
            }
            d.table = melds;
        } else if (key === 'opp') {
            var om = /^(.+) init=([01]) rack=(.*)$/.exec(rest);
            if (!om) {
                return null;
            }
            var orack = parse_tile_list(om[3]);
            if (!orack) {
                return null;
            }
            d.opponents.push({ name: om[1], init: om[2] === '1', rack: orack });
        } else if (key === 'start-rack') {
            start_rack = parse_tile_list(rest);
            if (!start_rack) {
                return null;
            }
        } else if (key === 'start-table') {
            start_table = parse_meld_list(rest);
            if (!start_table) {
                return null;
            }
        } else if (key === 'played' || key === 'moved' || key === 'moved-pending') {
            var field = key === 'moved-pending' ? 'moved_pending' : key;
            if (d[field] !== null) {
                return null; // duplicate line
            }
            var refs = parse_tile_list(rest);
            if (!refs) {
                return null;
            }
            d[field] = refs;
        } else if (key === 'ai-round') {
            if (d.ai_round !== null || (rest !== '0' && rest !== '1')) {
                return null;
            }
            d.ai_round = rest === '1';
        } else {
            return null;
        }
    }
    if (!have.rack || !have.table || !have.pool) {
        return null;
    }
    if ((start_rack === null) !== (start_table === null)) {
        return null; // the pair is all or nothing
    }
    if (start_rack !== null) {
        d.start = { rack: start_rack, table: start_table };
    }
    // tile multiset legality: at most two copies of each color/number and two
    // jokers, across pool + racks + table
    var counts = {};
    function count_all(specs) {
        for (var i = 0; i < specs.length; i++) {
            var k = specs[i].color === 'joker' ? 'J' :
                specs[i].color + ':' + specs[i].number;
            counts[k] = (counts[k] || 0) + 1;
            if (counts[k] > 2) {
                return false;
            }
        }
        return true;
    }
    var legal = count_all(d.pool) && count_all(d.rack);
    for (var mi = 0; legal && mi < d.table.length; mi++) {
        legal = count_all(d.table[mi]);
    }
    for (var oi = 0; legal && oi < d.opponents.length; oi++) {
        legal = count_all(d.opponents[oi].rack);
    }
    if (!legal) {
        return null;
    }
    return d;
}

export function spec_to_tile(spec) {
    return spec.color === 'joker' ? make_tile('joker', 0) : make_tile(spec.color, spec.number);
}

export function spec_token(spec) {
    return spec.color === 'joker' ? 'J' :
        spec.number + COLORS[spec.color].charAt(0).toUpperCase();
}

// Installs a dumped position into the live state. A string starting with '{'
// is treated as a localStorage save payload and goes through the same
// restore_saved_payload() validation as a real save (ids and history kept);
// anything else is parsed as the compact text format (fresh tile ids,
// history reset, selection cleared). When a text dump has start-* lines,
// turn_start references the SAME tile objects as the live rack/table
// (matched by token), exactly like a real committed position. Returns
// false — leaving the current state untouched — on a malformed dump.
// Never saves: the persisted game must survive loading a dump for
// inspection.
export function load_dump(str) {
    if (typeof str === 'string' && str.trim().charAt(0) === '{') {
        var data = null;
        try {
            data = JSON.parse(str);
        } catch (e) {
            return false;
        }
        return restore_saved_payload(data);
    }
    var d = parse_dump(str);
    if (!d) {
        return false;
    }
    settings.mode = d.mode;
    settings.ai_difficulty = d.diff;
    settings.include_jokers = d.jokers;
    set_state({
        pool: d.pool.map(spec_to_tile),
        rack: d.rack.map(spec_to_tile),
        table: d.table.map(function(m) { return m.map(spec_to_tile); }),
        initial_done: d.init,
        turn_start: null,
        over: false,
        won: false,
        win_by: null,
        winner: null,
        opponents: d.opponents.map(function(o) {
            return {
                name: o.name,
                rack: o.rack.map(spec_to_tile),
                initial_done: o.init,
                thinking: false
            };
        }),
        game_id: next_game_id(),
        history: [],
        // every state constructor must initialize these: render() and the
        // input handlers read them unguarded (move_stack.length etc.)
        move_stack: [],
        last_played: [],
        moved_pending: [],
        last_moved: [],
        ai_round_pending: false
    });
    // live tiles queued by token in the canonical traversal order (rack
    // first, then the table melds in order): #n occurrence suffixes and the
    // legacy fallback both resolve against this order
    var live_by_token = {};
    state.rack.forEach(function(t) {
        (live_by_token[dump_tile_token(t)] = live_by_token[dump_tile_token(t)] || []).push(t);
    });
    state.table.forEach(function(meld) {
        meld.forEach(function(t) {
            (live_by_token[dump_tile_token(t)] = live_by_token[dump_tile_token(t)] || []).push(t);
        });
    });
    // pristine copy for the diagnostic ref lines: take_live consumes from
    // live_by_token, but played:/moved: refs must resolve against the
    // original occurrence numbering
    var ref_by_token = {};
    for (var tok in live_by_token) {
        ref_by_token[tok] = live_by_token[tok].slice();
    }
    // turn_start tiles are the same physical tiles as the live ones: match
    // by token (and exact occurrence when the dump carries a #n suffix) so
    // ids and object identity line up
    function take_live(spec) {
        var arr = live_by_token[spec_token(spec)];
        if (spec.occ != null) {
            if (arr && arr.length >= spec.occ) {
                var tile = arr[spec.occ - 1];
                arr.splice(spec.occ - 1, 1);
                return tile;
            }
            return spec_to_tile(spec); // cannot happen for a real dump
        }
        if (arr && arr.length > 0) {
            // legacy dump without suffixes: take from the front (rack-first
            // order keeps duplicate tokens in their listed container)
            return arr.shift();
        }
        return spec_to_tile(spec); // cannot happen for a real dump
    }
    // diagnostic refs resolve WITHOUT consuming: they point at tiles that
    // start-* may also reference (the same physical tile)
    function resolve_ref(spec) {
        var arr = ref_by_token[spec_token(spec)];
        if (!arr || arr.length === 0) {
            return null;
        }
        if (spec.occ != null) {
            return arr.length >= spec.occ ? arr[spec.occ - 1] : null;
        }
        // no suffix: unambiguous only for a single-copy token (the dumper
        // always suffixes duplicated tokens; anything else is hand-edited)
        return arr.length === 1 ? arr[0] : null;
    }
    function resolve_id_list(specs) {
        var ids = [];
        (specs || []).forEach(function(spec) {
            var t = resolve_ref(spec);
            if (t) {
                ids.push(t.id);
            }
        });
        return ids;
    }
    if (d.start) {
        state.turn_start = {
            rack: d.start.rack.map(take_live),
            table: d.start.table.map(function(m) { return m.map(take_live); })
        };
    } else {
        state.turn_start = snapshot();
    }
    // v14 diagnostic lines (bug reports): restore the highlight windows and
    // the AI-round flag so a reported dot/undo bug reloads with the very
    // state being reported; unresolvable refs are dropped
    state.last_played = resolve_id_list(d.played);
    state.last_moved = resolve_id_list(d.moved);
    state.moved_pending = resolve_id_list(d.moved_pending);
    state.ai_round_pending = d.ai_round === true;
    set_selected([]);
    // a dump can capture a pending turn: seed one turn_start undo snapshot
    // so « Annuler le coup » reverts the loaded moves in a single step
    seed_loaded_pending_undo();
    return true;
}

/* ---------- automatic per-turn dump log ---------- */

export var RUMMIKUB_DUMPLOG_KEY = 'rummikub-dumps';
export var DUMPLOG_MAX = 50;
export var dump_log_enabled = false;

export function set_dump_log(on) {
    dump_log_enabled = !!on;
}

export function dump_log_on() {
    return dump_log_enabled;
}

// Appends the current position to the dump log (localStorage ring buffer +
// console echo). No-op unless the log is enabled (?dumplog URL parameter
// or set_dump_log(true)). Called from save_game — the single turn-commit
// point — via the logger hook this module registers below, and, with
// {as: opp}, at each AI opponent's decision point.
export function log_state_dump(opts) {
    if (!dump_log_enabled || !state) {
        return;
    }
    var text = dump_state(opts);
    if (text === null) {
        return;
    }
    try {
        console.log('[rummikub dump, turn ' + state.history.length + ']\n' + text);
    } catch (e) { /* the console may be unavailable; the ring buffer still works */ }
    var log = load_json(RUMMIKUB_DUMPLOG_KEY);
    if (!Array.isArray(log)) {
        log = [];
    }
    log.push(text);
    while (log.length > DUMPLOG_MAX) {
        log.shift();
    }
    save_json(RUMMIKUB_DUMPLOG_KEY, log);
}

// The buffered dump texts, oldest first.
export function read_dump_log() {
    var log = load_json(RUMMIKUB_DUMPLOG_KEY);
    return Array.isArray(log) ? log : [];
}

// Connect save_game's commit-point logging to this module's log_state_dump
// (rummikub-engine.mjs cannot import this module back: it would cycle).
set_state_dump_logger(log_state_dump);

/* ---------- browser console entry points ---------- */

if (typeof window !== 'undefined' && !globalThis.__RUMMIKUB_NO_BOOT__) {
    // rummikub_dump() returns the current position (compact text, or the
    // save JSON with rummikub_dump('json')) and copies it to the clipboard
    // when allowed — the console displays the returned text once, so there
    // is no console.log here (it would print the dump a second time).
    // rummikub_load(text) installs a dumped position — either format — into
    // the live game and re-renders. load_dump leaves the persisted save
    // untouched, so reloading the page restores the real game.
    window.rummikub_dump = function(opts) {
        var text = dump_state(opts);
        if (text === null) {
            return null;
        }
        if (typeof navigator !== 'undefined' && navigator.clipboard &&
            typeof navigator.clipboard.writeText === 'function') {
            navigator.clipboard.writeText(text).catch(function() { /* clipboard is optional */ });
        }
        return text;
    };
    window.rummikub_load = function(text) {
        var ok = load_dump(text);
        if (ok && typeof render === 'function') {
            render();
        }
        return ok;
    };
    // ?dumplog enables the automatic per-turn dump log at boot;
    // rummikub_dumplog(on) toggles it at runtime, rummikub_dumps() reads it.
    if (typeof location !== 'undefined' && /[?&]dumplog\b/.test(location.search)) {
        set_dump_log(true);
    }
    window.rummikub_dumplog = function(on) {
        set_dump_log(on);
        return dump_log_on();
    };
    window.rummikub_dumps = function() {
        return read_dump_log();
    };
}
