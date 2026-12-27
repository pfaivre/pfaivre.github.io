/* ataxx-trace.mjs — the live "Recherche IA" panel: merges the search progress
   events streamed by the worker into `ai_trace` and renders the depth log,
   PV, eval breakdown and game sparkline, plus the violet/gold root-scan
   highlights on the board. Cosmetic only: the events never influence the
   search. Every DOM touch is runtime-only, so the file stays loadable
   headless by the tests. Loaded before ataxx-ui.mjs, whose boot runs last. */

import { RED, state, other, cell_name } from './ataxx-engine.mjs';
import { WIN_SCORE, evaluate_on, captures_on } from './ataxx-ai.mjs';
import { cell_buttons, ai_thinking, tap_feedback, render } from './ataxx-ui.mjs';
import { ataxx_tour_active } from './ataxx-tour.mjs';

/* ---------- AI search trace (near-real-time visualization) ----------
   While the AI thinks, the search (in the worker) streams progress events
   through the ctx.report hook: this UI merges them into `ai_trace` and
   re-renders the panel on a rAF (events can arrive much faster than frames).
   On the board, two outline colors follow the root scan: violet = the move
   currently being evaluated, gold = the best move found so far (gold marks
   the valuable one). Purely cosmetic: the events never influence the search,
   and they are dropped when their game_id is stale. */

export var ai_trace_on = false; // "Recherche IA" toggle, off by default, persisted in localStorage
try {
    if (typeof localStorage !== 'undefined' && localStorage.getItem('ataxx-ai-trace') === '1') {
        ai_trace_on = true;
    }
} catch (err) { /* storage unavailable (private mode): keep the default */ }

export var ai_trace = null; // merged progress of the latest search (null = none yet)
export var trace_raf = 0;   // pending requestAnimationFrame id
export var trace_marks = { cur: [-1, -1], best: [-1, -1] }; // highlighted cell indexes
export var TRACE_LOG_MAX = 8;  // rows kept in the per-depth log
export var TRACE_EVAL_SCALE = 120; // eval score mapping to half of the eval bar (and sparkline)
// Relative score over the whole game: one point per applied move plus the
// initial position, from Rouge's perspective. evaluate_on is zero-sum
// (verified: eval(RED) + eval(BLUE) === 0), so the sign alone says who has
// the advantage globally.
export var game_score_hist = [];

// Cross-module writers (the guided tour saves/restores these) cannot assign
// to an imported binding — ES module imports are read-only live bindings —
// so reassignments go through these setters. Reads use the imported live
// bindings directly, which always see the current value.
export function set_ai_trace(v) { ai_trace = v; }
export function set_ai_trace_on(v) { ai_trace_on = v; }
export function set_game_score_hist(v) { game_score_hist = v; }

export function trace_notation(from, to) {
    if (from < 0 || to < 0) {
        return '—';
    }
    var n = cell_name(from) + '-' + cell_name(to);
    if (state && state.board) {
        var caps = captures_on(state.board, to, other(state.turn));
        if (caps > 0) {
            n += 'x' + caps;
        }
    }
    return n;
}

export function trace_score_text(score) {
    if (typeof score !== 'number') {
        return '';
    }
    if (Math.abs(score) >= WIN_SCORE) {
        return score > 0 ? '+mat' : '-mat';
    }
    return (score > 0 ? '+' : '') + Math.round(score);
}

export function trace_fmt_nodes(n) {
    return Math.round(n).toLocaleString('fr-FR');
}

export function trace_fmt_time(ms) {
    if (ms >= 1000) {
        return (ms / 1000).toFixed(2).replace('.', ',') + ' s';
    }
    return Math.round(ms) + ' ms';
}

export function on_ai_progress(info, gid) {
    if (typeof document === 'undefined' || !info || !state || gid !== state.game_id) {
        return; // stale event from a previous game
    }
    if (!ai_trace || ai_trace.gid !== gid || info.type === 'start') {
        ai_trace = {
            gid: gid, log: [], done_depth: 0, cur_depth: 0, nodes: 0, ms: 0,
            root_index: -1, root_count: 0,
            cur_from: -1, cur_to: -1, cur_score: null,
            best_from: -1, best_to: -1, best_score: null, best_all: null,
            pv: null, eval: null
        };
    }
    var t = ai_trace;
    if (typeof info.nodes === 'number') {
        t.nodes = info.nodes;
    }
    if (typeof info.ms === 'number') {
        t.ms = info.ms;
    }
    if (info.type === 'root') {
        t.cur_depth = info.depth;
        t.root_index = info.index;
        t.root_count = info.count;
        t.cur_from = info.from;
        t.cur_to = info.to;
        t.cur_score = info.score;
        t.best_from = info.best_from;
        t.best_to = info.best_to;
        t.best_score = info.best_score;
    } else if (info.type === 'depth' || info.type === 'done') {
        if (info.depth) {
            t.cur_depth = info.depth;
            t.done_depth = info.depth;
        }
        if (typeof info.from === 'number') {
            t.best_from = info.from;
            t.best_to = info.to;
            t.best_score = info.score;
        }
        if (info.type === 'depth') {
            t.log.unshift({
                depth: info.depth, from: info.from, to: info.to,
                score: info.score, nodes: info.nodes, ms: info.ms
            });
            if (t.log.length > TRACE_LOG_MAX) {
                t.log.pop();
            }
        }
    } else if (info.type === 'nodes' && info.depth) {
        t.cur_depth = info.depth;
    }
    if (info.pv) {
        t.pv = info.pv; // principal variation of the best move so far
    }
    if (info.eval) {
        t.eval = info.eval; // eval-terms breakdown of the position after it
    }
    if (info.best_all) {
        t.best_all = info.best_all; // the whole tied best set (done: the move played)
    }
    schedule_trace_render();
}

export function schedule_trace_render() {
    if (!trace_raf && typeof requestAnimationFrame === 'function') {
        trace_raf = requestAnimationFrame(function() {
            trace_raf = 0;
            render_ai_trace();
        });
    }
}

// Move the violet (cur) / gold (best) outlines to the given cell indexes.
// The best mark takes a list: several root moves can tie for the best score,
// and all of them are highlighted (the final pick is random among the ties).
export function set_trace_mark(kind, cells) {
    var cls = kind === 'cur' ? 'ai-cur' : 'ai-best';
    var prev = trace_marks[kind];
    for (var k = 0; k < prev.length; k++) {
        if (prev[k] >= 0 && cell_buttons[prev[k]]) {
            cell_buttons[prev[k]].classList.remove(cls);
        }
    }
    var next = [];
    for (var j = 0; j < cells.length; j++) {
        if (cells[j] >= 0 && cell_buttons[cells[j]]) {
            cell_buttons[cells[j]].classList.add(cls);
            next.push(cells[j]);
        }
    }
    trace_marks[kind] = next;
}

export function clear_trace_marks() {
    set_trace_mark('cur', []);
    set_trace_mark('best', []);
}

export function render_ai_trace() {
    if (typeof document === 'undefined') {
        return;
    }
    var panel = document.getElementById('ai-trace');
    if (!panel) {
        return;
    }
    var t = ai_trace;
    document.getElementById('trace-depth').textContent =
        t ? 'prof. ' + (t.done_depth || t.cur_depth || 1) : 'prof. —';
    document.getElementById('trace-nodes').textContent =
        t ? trace_fmt_nodes(t.nodes) + ' nœuds' : '—';
    document.getElementById('trace-time').textContent = t ? trace_fmt_time(t.ms) : '—';
    var speed = t && t.ms > 0 ? t.nodes / t.ms * 1000 : 0;
    document.getElementById('trace-speed').textContent = speed > 0 ? trace_fmt_nodes(speed) + ' n/s' : '';
    var fill = document.getElementById('trace-bar-fill');
    fill.style.width = (t && t.root_count > 0) ?
        Math.min(100, (t.root_index + 1) / t.root_count * 100) + '%' : '0%';
    document.getElementById('trace-current').textContent = t ? trace_notation(t.cur_from, t.cur_to) : '—';
    document.getElementById('trace-current-score').textContent = t ? trace_score_text(t.cur_score) : '';
    document.getElementById('trace-best').textContent = t ? trace_notation(t.best_from, t.best_to) : '—';
    var best_txt = t ? trace_score_text(t.best_score) : '';
    if (t && t.best_all && t.best_all.length > 1) {
        // several moves tie for the best score: the played one is random among them
        best_txt += ' · ' + (t.best_all.length - 1) + ' autre' + (t.best_all.length > 2 ? 's' : '') + ' à égalité';
    }
    document.getElementById('trace-best-score').textContent = best_txt;
    // eval bar: centered on 0 (the AI's perspective), half bar = ±TRACE_EVAL_SCALE, mat = full
    // (named eval_el: `eval` is a restricted identifier in strict mode, and
    // ES modules are always strict)
    var eval_el = document.getElementById('trace-eval-fill');
    var sc = t ? t.best_score : null;
    if (typeof sc === 'number') {
        var half = Math.abs(sc) >= WIN_SCORE ? 1 : Math.min(1, Math.abs(sc) / TRACE_EVAL_SCALE);
        eval_el.style.width = (half * 50) + '%';
        eval_el.style.left = sc >= 0 ? '50%' : (50 - half * 50) + '%';
        eval_el.classList.toggle('pos', sc >= 0);
        eval_el.classList.toggle('neg', sc < 0);
    } else {
        eval_el.style.width = '0%';
        eval_el.classList.remove('pos', 'neg');
    }
    // PV line of the best move so far (plain notation: capture counts would
    // need each ply's own board, not the current one)
    var pv_el = document.getElementById('trace-pv');
    if (t && t.pv && t.pv.length) {
        var parts = [];
        for (var p = 0; p < t.pv.length && p < 10; p++) {
            parts.push(cell_name(t.pv[p].from) + '-' + cell_name(t.pv[p].to));
        }
        pv_el.textContent = parts.join(' → ') + (t.pv.length > 10 ? ' …' : '');
    } else {
        pv_el.textContent = '—';
    }
    // eval-terms breakdown of the position after the best move: why the score
    var terms_el = document.getElementById('trace-eval-terms');
    terms_el.innerHTML = '';
    if (t && t.eval) {
        var order = ['piece', 'mob', 'hang', 'corner', 'edge', 'pot'];
        var labels = { piece: 'pièces', mob: 'mobilité', hang: 'suspendus', corner: 'coins', edge: 'bords', pot: 'potentiel' };
        for (var q = 0; q < order.length; q++) {
            var key = order[q];
            var v = Math.round(t.eval[key]);
            var chip = document.createElement('span');
            chip.className = 'term';
            var name = document.createElement('span');
            name.className = 'term-name';
            name.textContent = labels[key];
            var val = document.createElement('span');
            val.className = 'term-val ' + (v >= 0 ? 'pos' : 'neg');
            val.textContent = (v > 0 ? '+' : '') + v;
            chip.appendChild(name);
            chip.appendChild(val);
            terms_el.appendChild(chip);
        }
    }
    // sparkline of the relative score over the whole game: one point per
    // applied move, from Rouge's perspective (up = Rouge advantage, mid line
    // = 0). Clamped to ±TRACE_EVAL_SCALE so a mate sits on the edge, like the
    // eval bar. The last point is the current position.
    var spark = document.getElementById('trace-spark-line');
    var hist = game_score_hist;
    if (hist.length) {
        var n = hist.length;
        var pts = [];
        for (var s2 = 0; s2 < n; s2++) {
            var sc2 = hist[s2].score;
            if (typeof sc2 !== 'number') {
                continue;
            }
            var cl = Math.max(-1, Math.min(1, sc2 / TRACE_EVAL_SCALE));
            var x = n > 1 ? s2 / (n - 1) * 100 : 50;
            var y = 12 - cl * 10; // up = Rouge advantage
            pts.push(x.toFixed(1) + ',' + y.toFixed(1));
        }
        spark.setAttribute('points', pts.join(' '));
    } else {
        spark.setAttribute('points', '');
    }
    var log = document.getElementById('trace-log');
    log.innerHTML = '';
    if (t) {
        for (var i = 0; i < t.log.length; i++) {
            var e = t.log[i];
            var li = document.createElement('li');
            li.textContent = 'prof. ' + e.depth + ' — ' + trace_notation(e.from, e.to) + ' — ' +
                trace_score_text(e.score) + ' — ' + trace_fmt_nodes(e.nodes) + ' nœuds, ' + trace_fmt_time(e.ms);
            log.appendChild(li);
        }
    }
    // board highlights only make sense while a search is in flight
    if (t && ai_trace_on && ai_thinking) {
        set_trace_mark('cur', [t.cur_from, t.cur_to]);
        var best_cells = [t.best_from, t.best_to];
        if (t.best_all) {
            best_cells = [];
            for (var b = 0; b < t.best_all.length; b++) {
                best_cells.push(t.best_all[b].from, t.best_all[b].to);
            }
        }
        set_trace_mark('best', best_cells);
    } else {
        clear_trace_marks();
    }
}

export function reset_ai_trace() {
    ai_trace = null;
    clear_trace_marks();
    // seed the game sparkline with the initial position
    game_score_hist = state ? [{ ply: state.move_count, score: evaluate_on(state.board, RED) }] : [];
    render_ai_trace();
}

export function on_toggle_trace() {
    if (ataxx_tour_active) {
        return;
    }
    ai_trace_on = !ai_trace_on;
    try {
        localStorage.setItem('ataxx-ai-trace', ai_trace_on ? '1' : '0');
    } catch (err) { /* storage unavailable: the toggle just won't persist */ }
    tap_feedback();
    render();
}

