import { AG_VERSION } from '../core/version.mjs';
import { createRunLoop } from '../core/run-loop.mjs';
import { createGuide } from './guide.mjs';
import { createSave, SAVE_VERSION, SAVE_KEY } from '../core/save.mjs';
import { createAudio } from '../audio/engine.mjs';

(function() {
    if (typeof document === 'undefined') { return; }

    var AGAUDIO = createAudio();
    var AGSave = createSave({
        LEVELS: LEVELS,
        VEGETABLES: VEGETABLES,
        BUYABLES: BUYABLES,
        default_options: default_options,
        credit_coin_wallet: credit_coin_wallet
    });
    var validate_save = AGSave.validate_save;
    var apply_win_rewards = AGSave.apply_win_rewards;
    var AGGuide = createGuide({
        LEVELS: LEVELS,
        CELL_CUT_GRASS: CELL_CUT_GRASS,
        CELL_CARROT_CUT: CELL_CARROT_CUT,
        CELL_BUSH_CUT: CELL_BUSH_CUT,
        CELL_MINE: CELL_MINE,
        CELL_TOGGLE: CELL_TOGGLE
    });
    var AGRunLoop = createRunLoop({ step_run: step_run, tick_timer: tick_timer });
    var els = {};
    var renderer = null;
    var save = null;
    var tier = 0;
    var map = null;
    var run = null;
    var run_loop = AGRunLoop.create(null);
    var selected = { type: 'arrow', dir: 1 };
    var last_ts = -1;
    var prev_state = 'placing';
    var screen = 'intro';
    var widgets = [];
    var widgets_cache_key = null;
    var focus_action = null;
    var hover_action = null;
    var last_pointer = null;
    var pressed_action = null;
    var pressed_at = 0;
    var modal = null;
    var win_pending = null;
    var scroll_gesture = AGGestures.create_scroll(['levels', 'shop', 'settings']);
    var layout_cache_key = null;
    var layout_cache = null;
    var guide_queue = [];

    // Screen-pair transition policy lives in AGTransition.for_pair (src/render/transition.js)
    // — the single source of truth for which switches animate and in which
    // direction. Nothing here duplicates it.

    var WIN_MODAL_DELAY_MS = 1200;
    var PAN_THRESHOLD_PX = 8;
    var pointer_down = false;
    var pointer_start_x = 0;
    var pointer_start_y = 0;

    var DIR_LABEL = ['haut', 'droite', 'bas', 'gauche'];
    var LOST_LABEL = {
        mur: 'Toudou a heurté un mur !',
        mine: 'Toudou a fait exploser une mine !',
        sortie: 'Toudou est sorti du plateau !',
        boucle: 'Toudou tourne en rond !',
        stop: 'Course arrêtée !',
        temps: 'Temps écoulé !'
    };

    function $(id) { return document.getElementById(id); }
    function coord_label(x, y) { return String.fromCharCode(65 + x) + (y + 1); }
    function ui_s() { return renderer.uiLayout.scale; }
    function guide_scale() { return AGLayout.guide_scale(fh(), ui_s()); }
    function ux(n) { return Math.round(n * renderer.uiLayout.scale); }
    function ts(n) { return Math.max(1, Math.round(n * renderer.uiLayout.scale)); }
    // The canvas is full-bleed; all UI geometry (layouts, widgets, drawing)
    // lives in the safe frame the renderer derives from the safe-area insets.
    // fw()/fh() are the FRAME size, and the UI draw runs translated by the
    // frame origin (Renderer.draw_ui_framed in src/ui/frame.js).
    // Conversions between canvas and frame space go through AGLayout.to_frame
    // / AGLayout.to_canvas — never hand-rolled arithmetic. The renderer
    // constructor always sets ui_frame, so no fallback here.
    function frame() { return renderer.ui_frame; }
    function fw() { return renderer.ui_frame.w; }
    function fh() { return renderer.ui_frame.h; }

    // Canonical input gate: while a transition overlay covers the canvas, no
    // pointer or keyboard input reaches the game. Named here so every handler
    // shares one policy instead of copy-pasting the check. No-op when the
    // transition module is absent (Renderer.prototype.transition_active
    // defaults to false). Handlers may do idempotent pre-gate side effects
    // (AGAUDIO.unlock, e.preventDefault) before checking — those are safe
    // during transitions; everything after the gate must not run.
    function input_blocked() {
        return renderer.transition_active();
    }

    function current_layout() {
        var status = screen === 'shop' && els.status ? els.status.textContent : '';
        // Frame-space layouts are origin-independent (the origin is applied
        // live at draw/hit-test time), so the cache key needs no frame origin.
        var key = [screen, fw(), fh(), ui_s(), status].join('|');
        if (key === layout_cache_key) { return layout_cache; }
        var w = fw(), h = fh(), s = ui_s();
        if (screen === 'levels') { layout_cache = AGLayout.levels(w, h, s, LEVELS.length); }
        else if (screen === 'game') { layout_cache = renderer.hudLayout || AGLayout.game(w, h, s); }
        else if (screen === 'shop') { layout_cache = AGLayout.shop(w, h, s, BUYABLES, status, wrap_text, renderer.text_line_height(ts(1))); }
        else if (screen === 'settings') { layout_cache = AGLayout.settings(w, h, s); }
        else if (screen === 'intro') { layout_cache = intro_layout(); }
        else { layout_cache = null; }
        layout_cache_key = key;
        return layout_cache;
    }

    // Title screen geometry over the full-screen meadow (backlog): the whole
    // layout lives in AGLayout.intro_screen (unit-tested in Node through the
    // injected measure callbacks); ui.js only supplies the renderer's text
    // measurement and the display strings. A pure function of the viewport +
    // ui scale, so the standard layout cache key covers it.
    var INTRO_TEXTS = { title: 'Ange gardien',
        footer: 'Hommage non officiel au jeu Ange gardien de Prizee',
        // Small build-version line under the title; the version itself lives
        // in src/core/version.js, the single source the service worker
        // cache name derives from.
        version: (typeof AG_VERSION !== 'undefined') ? 'beta build ' + AG_VERSION : null };
    function intro_layout() {
        // The meadow art is full-bleed (canvas space) while the title block
        // lives in the safe frame: AGLayout.intro_screen_frame shifts the
        // metrics the layout avoids (Toudou, ground line, sky) into frame
        // space — one pinned place, not a hand-rolled shift here.
        return AGLayout.intro_screen_frame(frame(), ui_s(), renderer.intro_ui_metrics(),
            INTRO_TEXTS, {
                width: function(text, scale, big) { return renderer.text_width(text, scale, big); },
                lineHeight: function(scale, big) { return renderer.text_line_height(scale, big); },
                fit: function(text, maxW, desired, big) {
                    return renderer.fit_text_scale(text, maxW, desired, big);
                }
            });
    }
    function scroll_offset() { return scroll_gesture.offset(screen); }
    function scroll_target() { return scroll_gesture.target(screen); }
    function set_scroll_target(name, offset, immediate) {
        scroll_gesture.set_target(name, current_layout(), offset, immediate, renderer && renderer.reduced);
    }
    // Gesture timing must stay on one clock: event.timeStamp shares its time
    // origin with performance.now() in modern browsers, but not with
    // Date.now() — mixing them corrupts drag velocity windows.
    function event_time(e) {
        if (e && typeof e.timeStamp === 'number' && e.timeStamp > 0) { return e.timeStamp; }
        if (typeof performance !== 'undefined' && performance &&
                typeof performance.now === 'function') {
            return performance.now();
        }
        return Date.now();
    }
    function clamp_current_scroll() {
        var layout = current_layout();
        if (!layout || layout.maxScroll === undefined) { return 0; }
        return scroll_gesture.clamp(screen, layout);
    }
    function scrollable_widget(w) {
        if (modal) { return false; }
        if (screen === 'levels') { return w.action.indexOf('level_') === 0; }
        if (screen === 'shop') { return w.action.indexOf('buy_') === 0; }
        if (screen === 'settings') { return w.action !== 'back'; }
        return false;
    }
    function make_widget(action, r, offset, props) {
        var w = { action: action, x: r.x, y: r.y - (offset || 0), w: r.w, h: r.h };
        if (props) {
            for (var k in props) { w[k] = props[k]; }
        }
        return w;
    }
    function rand_seed() { return (Math.random() * 0x7fffffff) >>> 0; }
    function seed_from_hash() {
        var m = /[#&]s=(\d+)/.exec(location.hash || '');
        return m ? (parseInt(m[1], 10) >>> 0) : rand_seed();
    }


    function fresh_save() {
        return {
            version: SAVE_VERSION,
            unlocked_level: 1,
            stars: {},
            best: {},
            total_score: 0,
            coin_wallet: 0,
            vegetable_levels: roll_vegetable_levels(rand_seed()),
            vegetables: [],
            jackpotager: false,
            options: default_options(),
            settings: { sound: true, music: true },
            help_seen: false,
            mechanics_seen: default_mechanics_seen()
        };
    }

    function load_save() {
        save = validate_save(load_json(SAVE_KEY)) || fresh_save();
        if (Object.keys(save.vegetable_levels).length !== VEGETABLES.length) {
            save.vegetable_levels = roll_vegetable_levels(rand_seed());
            persist();
        }
        AGAUDIO.set_sound(save.settings.sound);
        AGAUDIO.set_music(save.settings.music);
    }

    function veg_label(id) {
        var v = VEGETABLE_BY_ID[id];
        return v ? v.label : id;
    }

    function persist() {
        save_json(SAVE_KEY, save);
    }


    function announce(msg) { els.status.textContent = msg; }

    function update_mirror() {
        if (!run) { return; }
        var s = run.stock;
        var wallsUp = 0, wallsDown = 0;
        for (var wy = 0; wy < map.h; wy++) {
            for (var wx = 0; wx < map.w; wx++) {
                if (map.cells[wy][wx] === CELL_WALL) { wallsUp++; }
                else if (map.cells[wy][wx] === CELL_WALL_DOWN) { wallsDown++; }
            }
        }
        els.mirror.textContent =
            'Niveau ' + (tier + 1) + '. Grille ' + map.w + 'x' + map.h + '. ' +
            'Toudou case ' + coord_label(run.x, run.y) + ', face ' + DIR_LABEL[run.dir] + '. ' +
            'Carottes restantes : ' + run.carrots_left + ' sur ' + map.carrots_total + '. ' +
            'Pièces ramassées : ' + run.coins_collected.length + '. ' +
            'Murs levés : ' + wallsUp + ', murs baissés : ' + wallsDown +
            (map.toggle ? ', case interrupteur en ' + coord_label(map.toggle.x, map.toggle.y) : '') + '. ' +
            (map.vegetable ? 'Légume ' + veg_label(map.vegetable.id) + ' en ' +
                coord_label(map.vegetable.x, map.vegetable.y) +
                (run.vegetable_taken ? ' (récolté)' : '') + '. ' : '') +
            'Flèches restantes — haut : ' + s[0] + ', droite : ' + s[1] +
            ', bas : ' + s[2] + ', gauche : ' + s[3] +
            (run.stock_wild > 0 ? ' — plus ' + run.stock_wild + ' joker' +
                (run.stock_wild > 1 ? 's' : '') + ', utilisable' +
                (run.stock_wild > 1 ? 's' : '') + ' dans toute direction' : '') + '. ' +
            'Katanas restants : ' + (run.katana_stock === Infinity ? '∞' : run.katana_stock) + '.';
    }


    function show_screen(name, origin) {
        // The transition policy (style + push direction) comes from the
        // transition module's single source of truth; unmapped pairs and
        // pages without the module loaded switch instantly.
        if (typeof AGTransition !== 'undefined') {
            var policy = AGTransition.for_pair(screen, name);
            if (policy) {
                // Capture the old screen BEFORE any state changes; the switch
                // itself stays synchronous for callers. `origin` (the pressed
                // button's center, canvas CSS px) anchors the iris.
                renderer.begin_transition(policy.style, origin, policy.dir);
            }
        }
        if (screen === 'game' && name !== 'game') {
            // leaving a level: the run's last status message must not leak into
            // other screens (the boutique draws it) — reset it
            els.status.textContent = '';
        }
        if (name !== 'game') { guide_queue = []; }
        screen = name;
        modal = null;
        scroll_gesture.cancel();
        scroll_gesture.reset(name);
        els.canvas.style.cursor = '';
        layout_cache_key = null;
        widgets_cache_key = null;
        renderer.screen_name = name;
        renderer.guide_open = false;
        renderer.menu_bg = (name !== 'game');
        renderer.compute_ui_layout();
        renderer.cancel_pan();
        renderer.build_bg();
        focus_action = null;
        AGAUDIO.set_level(name === 'game');
    }

    function esc_back() {
        if (screen === 'levels') { show_screen('intro'); }
        else if (screen !== 'intro') { show_screen('levels'); }
    }


    function wrap_text(text, max_w, text_scale) {
        var words = String(text).split(/\s+/);
        var lines = [], cur = '';
        var scale = text_scale || ts(1);
        for (var i = 0; i < words.length; i++) {
            var t = cur ? cur + ' ' + words[i] : words[i];
            if (!cur || renderer.text_width(t, scale) <= max_w) { cur = t; }
            else { lines.push(cur); cur = words[i]; }
        }
        if (cur) { lines.push(cur); }
        return lines;
    }

    function open_modal(m) {
        // The title union (string or array) is normalized once, here; every
        // consumer (layout, drawing, debug state) uses modal.titleLines.
        var titleLines = Array.isArray(m.title) ? m.title : [m.title];
        var geo = AGLayout.modal(fw(), fh(), ui_s(), {
            title: titleLines, stars: m.stars, text: m.text, extra: m.extra,
            buttons: m.buttons
        }, wrap_text, renderer.text_line_height(ts(1)));
        modal = m;
        modal.titleLines = titleLines;
        modal.x = geo.x; modal.y = geo.y; modal.w = geo.w; modal.h = geo.h;
        modal.titleY0 = geo.titleY0;
        modal.titleLineH = geo.titleLineH;
        modal.lines = geo.lines;
        modal.widgets = geo.buttons.map(function(r, i) {
            return {
                action: 'modal_' + i, x: r.x, y: r.y, w: r.w, h: r.h,
                label: m.buttons[i].label, accent: !!m.buttons[i].accent
            };
        });
        focus_action = m.buttons.length ? 'modal_0' : null;
    }

    function activate_modal_button(i) {
        if (!modal) { return; }
        var b = modal.buttons[i];
        AGAUDIO.click();
        // The pressed button's center anchors the iris when the action
        // re-enters a level (win "Suivant", fail "Niveau 1"). Only computed
        // for buttons that opt in via wantsOrigin — the generic modal-button
        // contract stays clean for the many callbacks that ignore it.
        // Captured before modal is cleared.
        var origin = null;
        if (b && b.wantsOrigin) {
            var w = modal.widgets && modal.widgets[i];
            origin = w ? AGLayout.to_canvas({ x: w.x + w.w / 2, y: w.y + w.h / 2 }, frame()) : null;
        }
        if (b && b.keepOpen) {
            if (b.fn) { b.fn(origin); }
            return;
        }
        modal = null;
        if (b && b.fn) { b.fn(origin); }
    }


    function guide_page() {
        return modal && modal.guide ? modal.pages[modal.pageIndex] : null;
    }

    function announce_level() {
        if (screen === 'game' && run) {
            announce('Niveau ' + (tier + 1) + ' — placez vos flèches, puis lancez Toudou (espace).');
        }
    }

    function layout_guide(preserveFocus) {
        if (!modal || !modal.guide) { return; }
        var previousFocus = focus_action;
        var page = guide_page();
        if (modal.manual && page.group) { modal.viewedGroups[page.group] = true; }
        var scale = guide_scale();
        var textScale = Math.max(1, Math.round(scale));
        var titleScale = scale <= 1 ? 1 : Math.max(1, Math.floor(scale * 2));
        var scene = page.scene || null;
        modal.buttons = [
            { label: modal.pageIndex === 0 ? 'Fermer' : 'Précédent',
                fn: guide_previous, keepOpen: true },
            { label: modal.pageIndex === modal.pages.length - 1 ? 'Compris' : 'Suivant',
                accent: true, fn: guide_next, keepOpen: true }
        ];
        modal.pageLabel = (modal.pageIndex + 1) + ' / ' + modal.pages.length;
        var geo = AGLayout.guide(fw(), fh(), scale, {
            title: AGGuide.TITLE, subtitle: page.title, text: page.text,
            titleLineH: renderer.text_line_height(titleScale, true),
            subtitleLineH: renderer.text_line_height(textScale, true),
            pageLabel: modal.pageLabel, preview: !!scene, buttons: modal.buttons
        }, function(text, maxW) { return wrap_text(text, maxW, textScale); },
            renderer.text_line_height(textScale));
        modal.x = geo.x; modal.y = geo.y; modal.w = geo.w; modal.h = geo.h;
        modal.titleY = geo.titleY; modal.subtitleY = geo.subtitleY;
        modal.preview = geo.preview; modal.scene = scene;
        modal.textX = geo.textX; modal.lines = geo.lines; modal.pageY = geo.pageY;
        modal.headerW = geo.headerW || geo.textW;
        modal.textScale = textScale; modal.titleScale = titleScale; modal.subtitleScale = textScale;
        modal.widgets = geo.buttons.map(function(r, i) {
            return { action: 'modal_' + i, x: r.x, y: r.y, w: r.w, h: r.h,
                label: modal.buttons[i].label, accent: !!modal.buttons[i].accent,
                scale: textScale };
        });
        modal.titleLines = [AGGuide.TITLE, page.title];
        modal.layoutKey = [fw(), fh(), scale, modal.pageIndex].join('|');
        focus_action = preserveFocus && previousFocus ? previousFocus : 'modal_1';
    }

    function ensure_guide_layout() {
        if (!modal || !modal.guide) { return; }
        var key = [fw(), fh(), guide_scale(), modal.pageIndex].join('|');
        if (key !== modal.layoutKey) { layout_guide(true); }
    }

    function announce_guide_page() {
        var page = guide_page();
        if (page) { announce(page.title + '. ' + page.text); }
    }

    function open_guide(group, manual) {
        var pages = AGGuide.pages(group);
        if (!pages.length) { return; }
        scroll_gesture.cancel();
        renderer.cancel_pan();
        renderer.hover_cell = null;
        renderer.guide_open = true;
        modal = { guide: true, group: group, manual: !!manual, pages: pages,
            pageIndex: 0, titleLines: [AGGuide.TITLE], buttons: [], viewedGroups: {} };
        layout_guide(false);
        announce_guide_page();
    }

    // Single owner of "may a guide open now": no modal already open, queue
    // non-empty, and no transition overlay running (the iris into a level must
    // reveal the level itself, not a dimmed guide modal over it). All callers
    // invoke this unconditionally — it no-ops when the answer is no.
    function open_next_guide() {
        while (guide_queue.length && AGGuide.seen(save, guide_queue[0])) { guide_queue.shift(); }
        if (modal || !guide_queue.length || input_blocked()) { return; }
        open_guide(guide_queue.shift(), false);
    }

    function queue_guides() {
        guide_queue = AGGuide.due(map, save);
        open_next_guide(); // no-ops while a transition runs; tick_once retries
    }

    function set_guide_page(index) {
        if (!modal || !modal.guide) { return; }
        var next = Math.max(0, Math.min(modal.pages.length - 1, index));
        if (next === modal.pageIndex) { return; }
        modal.pageIndex = next;
        layout_guide(false);
        announce_guide_page();
    }

    function guide_previous() {
        if (!modal || !modal.guide) { return; }
        if (modal.pageIndex === 0) { close_guide(); }
        else { set_guide_page(modal.pageIndex - 1); }
    }

    function guide_next() {
        if (!modal || !modal.guide) { return; }
        if (modal.pageIndex >= modal.pages.length - 1) { close_guide(); }
        else { set_guide_page(modal.pageIndex + 1); }
    }

    function close_guide() {
        if (!modal || !modal.guide) { return; }
        var group = modal.group;
        var automatic = !modal.manual;
        var viewedGroups = modal.viewedGroups || {};
        modal = null;
        renderer.guide_open = false;
        focus_action = null;
        hover_action = null;
        pressed_action = null;
        var changed = false;
        if (automatic) {
            changed = AGGuide.mark_seen(save, group);
        } else {
            changed = AGGuide.mark_viewed(save, viewedGroups);
        }
        if (changed) { persist(); }
        if (automatic) {
            if (guide_queue.length) { open_next_guide(); }
            else { announce_level(); }
        }
    }


    function base_widget(w) {
        w.focused = (w.action === focus_action && !w.disabled);
        w.hover = (w.action === hover_action && !w.disabled);
        w.pressed = (w.action === pressed_action && renderer && renderer.elapsed - pressed_at < 150);
        return w;
    }

    // Cache key for the structural widget list: captures every input that
    // affects widget geometry or static properties (disabled, label, data).
    // Dynamic state (focused/hover/pressed) is NOT in the key — it is
    // re-applied to every widget on every build_widgets() call.
    function widget_cache_key(offset) {
        var parts = [screen, fw(), fh(), ui_s(), offset];
        if (screen === 'shop' && els.status) { parts.push(els.status.textContent); }
        if (screen === 'levels') {
            parts.push(save.unlocked_level);
        } else if (screen === 'game' && run) {
            parts.push(run.state, run.stock.join(','), run.stock_wild, run.katana_stock);
        } else if (screen === 'shop') {
            parts.push(save.coin_wallet);
            for (var id in save.options) { parts.push(save.options[id]); }
        }
        return parts.join('|');
    }

    // Structural widget build: pure geometry + static properties, no dynamic
    // state. Called only when the cache key changes (screen/resize/scroll/
    // game-state change), not every frame.
    function build_widgets_structural(layout, offset) {
        var list = [];
        var i, n;

        if (screen === 'intro') {
            var ib = layout.button;
            list.push({ action: 'jouer',
                x: ib.x, y: ib.y, w: ib.w, h: ib.h,
                label: 'Jouer', accent: true, text_scale: 1, big: true,
                // Draw the label at the layout's effective (height-capped)
                // scale, not the raw ui scale, so it matches the button.
                scale: Math.max(1, Math.round(layout.scale)) });
        } else if (screen === 'levels') {
            for (n = 1; n <= LEVELS.length; n++) {
                list.push(make_widget('level_' + n, layout.cells[n - 1], offset, {
                    disabled: n > save.unlocked_level, data: { n: n }
                }));
            }
            list.push(make_widget('settings', layout.settings, 0, { label: 'Réglages' }));
            list.push(make_widget('shop', layout.shop, 0, { label: 'Boutique' }));
        } else if (screen === 'game' && run) {
            for (i = 0; i < 5; i++) {
                var dis = run.state !== 'placing' ||
                    (i === 4 ? run.katana_stock <= 0 : run.stock[i] + run.stock_wild <= 0);
                list.push(make_widget('tool_' + i, layout.tools[i], 0, {
                    disabled: dis, data: { slot: i }
                }));
            }
            list.push(make_widget('launch_stop', layout.launch, 0, {
                label: run.state === 'running' ? 'Stop' : 'Lancer', accent: true,
                disabled: run.state !== 'running' && run.state !== 'placing'
            }));
            list.push(make_widget('levels', layout.levels, 0, { label: 'Niveaux' }));
            list.push(make_widget('timer', layout.timer, 0, { disabled: true }));
        } else if (screen === 'shop') {
            list.push(make_widget('back', layout.back, 0, { label: 'Retour' }));
            layout.rows.forEach(function(row) {
                var b = row.item;
                var lvl = option_level(save.options[b.id]);
                var maxed = lvl >= b.max;
                var price = maxed ? null : b.prices[lvl];
                var r = { x: row.buttonX, y: row.y + row.buttonY, w: row.buttonW, h: row.buttonH };
                list.push(make_widget('buy_' + b.id, r, offset, {
                    label: maxed ? 'Possédé' : String(price),
                    icon: maxed ? null : 'coin-1',
                    disabled: maxed || save.coin_wallet < price
                }));
            });
        } else if (screen === 'settings') {
            layout.rows.forEach(function(row) {
                list.push(make_widget(row.action, row.rect, offset));
            });
            list.push(make_widget('rules', layout.rules, offset, { label: 'Guide' }));
            list.push(make_widget('reset', layout.reset, offset, { label: 'Réinit.' }));
            list.push(make_widget('back', layout.back, 0, { label: 'Retour' }));
        }
        return list;
    }

    function build_widgets() {
        var layout = current_layout();
        var offset = clamp_current_scroll();
        var key = widget_cache_key(offset);
        if (key !== widgets_cache_key) {
            widgets = build_widgets_structural(layout, offset);
            widgets_cache_key = key;
        }
        // Dynamic state (focused/hover/pressed) is refreshed every call —
        // it changes on pointer/keyboard events and on the 150ms pressed
        // window, independently of the structural cache key.
        for (var i = 0; i < widgets.length; i++) { base_widget(widgets[i]); }
        return widgets;
    }

    function current_list() {
        if (!modal) { build_widgets(); }
        return modal ? modal.widgets : widgets;
    }

    function widget_by_action(action) {
        var list = current_list();
        for (var i = 0; i < list.length; i++) { if (list[i].action === action) { return list[i]; } }
        return null;
    }

    // Center of a widget in canvas CSS px — the iris origin when a button
    // triggers a screen transition (the black circle grows from the button
    // that was pressed). Widgets live in frame space, the iris in canvas
    // space, hence the frame origin add.
    function widget_center(action) {
        var w = widget_by_action(action);
        if (!w) { return null; }
        // Widgets are frame-space, the iris is canvas-space: one canonical
        // conversion (AGLayout.to_canvas), not hand-rolled origin arithmetic.
        return AGLayout.to_canvas({ x: w.x + w.w / 2, y: w.y + w.h / 2 }, frame());
    }

    function move_focus(dir) {
        var list = current_list().filter(function(w) { return !w.disabled; });
        if (!list.length) { return; }
        var idx = -1;
        for (var i = 0; i < list.length; i++) { if (list[i].action === focus_action) { idx = i; break; } }
        idx = (idx + dir + list.length) % list.length;
        focus_action = list[idx].action;
        if (scrollable_widget(list[idx])) {
            var layout = current_layout();
            var offset = scroll_gesture.reveal(screen, layout, list[idx], scroll_offset());
            set_scroll_target(screen, offset, false);
            build_widgets();
        }
    }

    function activate_focused() {
        if (focus_action) { activate(focus_action); }
    }


    function fb_coords(clientX, clientY) {
        var r = els.canvas.getBoundingClientRect();
        return { x: clientX - r.left, y: clientY - r.top };
    }

    // Same point in UI-frame coordinates: the space widgets, layouts and
    // scroll viewports are expressed in (the UI draw is translated by the
    // frame origin). Canvas-space users (the game world) keep fb_coords.
    function fcoords(clientX, clientY) {
        return AGLayout.to_frame(fb_coords(clientX, clientY), frame());
    }

    function pick(clientX, clientY) {
        // One getBoundingClientRect read per pick: canvas space for the world
        // gate, frame space (AGLayout.to_frame) for the widget hit-test. The
        // hit-test policy itself is pure and pinned in AGLayout.pick_widget.
        // Note the world gate checks BOTH axes: a tap that drifts outside the
        // canvas horizontally (pointer capture) must not place a cell — this
        // is a deliberate behavior change from the pre-full-bleed code, which
        // only gated vertically.
        var p = fb_coords(clientX, clientY);
        var fp = AGLayout.to_frame(p, frame());
        var layout = current_layout();
        var viewport = layout && layout.viewportH !== undefined
            ? { y: layout.viewportTop, h: layout.viewportH } : null;
        var w = AGLayout.pick_widget(current_list(), fp, viewport, scrollable_widget);
        if (w) { return { type: 'ui', action: w.action, widget: w }; }
        if (!modal && screen === 'game' && run) {
            var L = renderer.uiLayout;
            if (!AGLayout.point_in_rect(p, { x: L.worldX, y: L.worldY, w: L.worldW, h: L.worldH })) {
                return null;
            }
            var c = renderer.pick(clientX, clientY);
            if (c) { return { type: 'cell', x: c.x, y: c.y }; }
        }
        return null;
    }

    function on_pointer_down(e) {
        if (e.button === 2) { return; }
        AGAUDIO.unlock(); // idempotent, safe during transitions
        if (input_blocked()) { return; }
        renderer.cancel_pan();
        scroll_gesture.cancel(screen, current_layout());
        pointer_down = true;
        pointer_start_x = e.clientX;
        pointer_start_y = e.clientY;
        els.canvas.setPointerCapture(e.pointerId);
    }

    function on_pointer_move(e) {
        // Gate motion too: a pan/scroll drag must not start or continue on the
        // incoming screen while the overlay runs (a pointer held down before
        // the transition began would otherwise hit-test the new screen).
        if (input_blocked()) { return; }
        // Keep the event time on synthetic re-fires (refresh_hover) so they
        // stay on the same clock and carry no new motion sample.
        last_pointer = { clientX: e.clientX, clientY: e.clientY, timeStamp: event_time(e) };

        if (pointer_down && screen === 'game' && !modal) {
            var totalDx = e.clientX - pointer_start_x;
            var totalDy = e.clientY - pointer_start_y;
            if (!renderer.is_panning() &&
                    (totalDx * totalDx + totalDy * totalDy) > PAN_THRESHOLD_PX * PAN_THRESHOLD_PX) {
                renderer.start_pan(pointer_start_x, pointer_start_y, e.clientX, e.clientY, event_time(e));
                hover_action = null;
                renderer.hover_cell = null;
            }
            if (renderer.is_panning()) {
                renderer.move_pan(e.clientX, e.clientY, event_time(e));
                els.canvas.style.cursor = 'grabbing';
                return;
            }
        }

        if (pointer_down && !modal) {
            var layout = current_layout();
            if (layout && layout.viewportH !== undefined && layout.viewportH > 0) {
                var sTotalDy = e.clientY - pointer_start_y;
                if (!scroll_gesture.is_dragging(screen) && Math.abs(sTotalDy) > PAN_THRESHOLD_PX) {
                    var fp = fcoords(pointer_start_x, pointer_start_y);
                    if (fp.y >= layout.viewportTop && fp.y < layout.viewportTop + layout.viewportH) {
                        scroll_gesture.begin_drag(screen, pointer_start_y, e.clientY, event_time(e));
                        hover_action = null;
                    }
                }
                if (scroll_gesture.is_dragging(screen)) {
                    scroll_gesture.move_drag(screen, layout, e.clientY, event_time(e));
                    build_widgets();
                    els.canvas.style.cursor = 'grabbing';
                    return;
                }
            }
        }

        var p = pick(e.clientX, e.clientY);
        var h = null;
        if (p) {
            h = p.type === 'ui' ? p.action :
                (screen === 'game' && run && run.state === 'placing' ? 'cell' : null);
        }
        hover_action = h;
        renderer.hover_cell = (p && p.type === 'cell' && placeable_at(p.x, p.y))
            ? { x: p.x, y: p.y } : null;
        els.canvas.style.cursor = h ? 'pointer' : '';
    }

    function on_pointer_up(e) {
        if (!pointer_down) { return; }
        pointer_down = false;
        try { els.canvas.releasePointerCapture(e.pointerId); } catch (err) {}
        // A transition may have started AFTER this pointer went down (e.g.
        // mousedown then Escape): the release must not hit-test the incoming
        // screen's widgets through the overlay. Drop any pan/scroll drag too.
        if (input_blocked()) {
            renderer.cancel_pan();
            scroll_gesture.cancel(screen, current_layout());
            els.canvas.style.cursor = '';
            return;
        }
        if (renderer.is_panning()) {
            renderer.end_pan(event_time(e), true);
            els.canvas.style.cursor = '';
            return;
        }
        if (scroll_gesture.is_dragging(screen)) {
            scroll_gesture.end_drag(screen, current_layout(), event_time(e), true, renderer.reduced);
            els.canvas.style.cursor = '';
            return;
        }
        var p = pick(e.clientX, e.clientY);
        if (!p) { return; }
        if (p.type === 'cell') { try_place(p.x, p.y); return; }
        pressed_action = p.action;
        pressed_at = renderer.elapsed;
        activate(p.action);
    }

    function clear_pointer() {
        pointer_down = false;
        hover_action = null;
        renderer.hover_cell = null;
        last_pointer = null;
        els.canvas.style.cursor = '';
    }

    function on_pointer_leave() {
        if (renderer.is_panning()) { renderer.end_pan(event_time(null), false); }
        if (scroll_gesture.is_dragging(screen)) {
            scroll_gesture.end_drag(screen, current_layout(), event_time(null), false, renderer.reduced);
        }
        clear_pointer();
    }

    function on_pointer_cancel(e) {
        try { els.canvas.releasePointerCapture(e.pointerId); } catch (err) {}
        renderer.cancel_pan();
        scroll_gesture.cancel(screen, current_layout());
        clear_pointer();
    }

    // would a click on this cell place the selected object (or remove an
    // existing one)? Drives the mouse hover highlight on the board — the SAME
    // canonical engine decision (placement_decision) that try_place mutates
    // from, so hover and mutation can never disagree.
    function placeable_at(x, y) {
        return placement_decision(run, x, y, selected).action !== 'none';
    }

    function refresh_hover() {
        if (last_pointer) { on_pointer_move(last_pointer); }
    }

    function on_context(e) {
        e.preventDefault();
        if (input_blocked()) { return; }
        var p = pick(e.clientX, e.clientY);
        if (p && p.type === 'cell' && run && run.state === 'placing' &&
            occupied_at(run, p.x, p.y) === 'arrow') {
            var removedDir = run.arrows[p.y][p.x];
            remove_arrow(run, p.x, p.y);
            renderer.sync();
            renderer.arrow_fx(p.x, p.y, 'fx_arrow_shrink', removedDir);
            AGAUDIO.remove();
            announce('Flèche retirée en ' + coord_label(p.x, p.y) + '.');
        }
    }

    function on_wheel(e) {
        if (input_blocked()) { return; }
        if (modal || screen === 'game' || screen === 'intro') { return; }
        var layout = current_layout();
        if (!layout || layout.maxScroll === undefined || layout.maxScroll <= 0) { return; }
        var fp = fcoords(e.clientX, e.clientY);
        if (fp.y < layout.viewportTop || fp.y >= layout.viewportTop + layout.viewportH) { return; }
        e.preventDefault();
        var delta = e.deltaY;
        if (e.deltaMode === 1) { delta *= 16; }
        else if (e.deltaMode === 2) { delta *= layout.viewportH; }
        set_scroll_target(screen, scroll_target() + delta, false);
    }

    function move_cursor(dx, dy) {
        if (!map) { return; }
        var c = renderer.cursor || { x: map.start.x, y: map.start.y };
        renderer.set_cursor(
            Math.max(0, Math.min(map.w - 1, c.x + dx)),
            Math.max(0, Math.min(map.h - 1, c.y + dy)));
    }

    function toggle_sound() {
        save.settings.sound = !save.settings.sound;
        AGAUDIO.set_sound(save.settings.sound);
        persist();
        announce(save.settings.sound ? 'Son activé.' : 'Son coupé.');
        if (save.settings.sound) { AGAUDIO.click(); }
    }

    function on_key(e) {
        AGAUDIO.unlock(); // idempotent, safe during transitions
        if (input_blocked()) { return; }
        var k = e.key;
        if (k === 'm' || k === 'M') { toggle_sound(); e.preventDefault(); return; }
        if (modal) {
            if (k === 'Escape') {
                if (modal.guide) { close_guide(); } else { modal = null; }
                e.preventDefault();
                return;
            }
            if (modal.guide && (k === 'ArrowLeft' || k === 'ArrowRight')) {
                set_guide_page(modal.pageIndex + (k === 'ArrowRight' ? 1 : -1));
                e.preventDefault();
                return;
            }
            if (modal.guide && (k === 'Home' || k === 'End')) {
                set_guide_page(k === 'Home' ? 0 : modal.pages.length - 1);
                e.preventDefault();
                return;
            }
            if (k === 'Tab' || k === 'ArrowRight' || k === 'ArrowDown') { move_focus(e.shiftKey ? -1 : 1); e.preventDefault(); return; }
            if (k === 'ArrowLeft' || k === 'ArrowUp') { move_focus(-1); e.preventDefault(); return; }
            if (k === 'Enter' || k === ' ') { activate_focused(); e.preventDefault(); return; }
            return;
        }
        if (screen === 'game' && run) {
            if (k >= '1' && k <= '4') { selected = { type: 'arrow', dir: parseInt(k, 10) - 1 }; refresh_hover(); e.preventDefault(); }
            else if (k === '5') { selected = { type: 'katana' }; refresh_hover(); e.preventDefault(); }
            else if (k === 'ArrowUp') { move_cursor(0, -1); focus_action = null; e.preventDefault(); }
            else if (k === 'ArrowDown') { move_cursor(0, 1); focus_action = null; e.preventDefault(); }
            else if (k === 'ArrowLeft') { move_cursor(-1, 0); focus_action = null; e.preventDefault(); }
            else if (k === 'ArrowRight') { move_cursor(1, 0); focus_action = null; e.preventDefault(); }
            else if (k === 'Tab') { move_focus(e.shiftKey ? -1 : 1); e.preventDefault(); }
            else if (k === 'Enter') {
                if (focus_action) { activate_focused(); }
                else if (renderer.cursor && run.state === 'placing') { try_place(renderer.cursor.x, renderer.cursor.y); }
                e.preventDefault();
            }
            else if (k === ' ') {
                if (!e.repeat) {
                    if (run && run.state === 'running') { do_stop(); } else { do_launch(); }
                }
                e.preventDefault();
            }
            else if (k === 'n' || k === 'N') { new_attempt(rand_seed()); }
            else if (k === 'Escape') { show_screen('levels'); }
        } else {
            if (k === 'Tab' || k === 'ArrowRight' || k === 'ArrowDown') { move_focus(e.shiftKey ? -1 : 1); e.preventDefault(); }
            else if (k === 'ArrowLeft' || k === 'ArrowUp') { move_focus(-1); e.preventDefault(); }
            else if (k === 'Enter' || k === ' ') { activate_focused(); e.preventDefault(); }
            else if (k === 'Escape') { esc_back(); }
        }
    }


    function activate(action) {
        if (modal) {
            if (action === 'modal_0' || action === 'modal_1') { activate_modal_button(action === 'modal_0' ? 0 : 1); }
            return;
        }
        if (action === 'jouer') { AGAUDIO.click(); show_screen('levels'); return; }
        if (action === 'rules') { AGAUDIO.click(); open_guide('all', true); return; }
        if (action === 'settings') { AGAUDIO.click(); show_screen('settings'); return; }
        if (action === 'shop') { AGAUDIO.click(); show_screen('shop'); return; }
        if (action === 'back') {
            AGAUDIO.click();
            show_screen('levels');
            return;
        }
        if (action === 'reset') {
            AGAUDIO.click();
            open_modal({
                title: 'Réinitialiser ?',
                text: 'Tout sera effacé : niveaux, étoiles, records, pièces, légumes.',
                buttons: [
                    { label: 'Confirmer', accent: true, fn: do_reset_save },
                    { label: 'Annuler', fn: null }
                ]
            });
            return;
        }
        if (action === 'launch_stop') {
            if (run && run.state === 'running') { do_stop(); } else { do_launch(); }
            return;
        }
        if (action === 'levels') {
            AGAUDIO.click();
            show_screen('levels', widget_center(action));
            return;
        }
        if (action === 'toggle_sound') { toggle_sound(); return; }
        if (action === 'toggle_music') {
            save.settings.music = !save.settings.music;
            AGAUDIO.set_music(save.settings.music);
            persist();
            announce(save.settings.music ? 'Musique activée.' : 'Musique coupée.');
            return;
        }
        if (action.indexOf('level_') === 0) {
            var n = parseInt(action.slice(6), 10);
            if (n >= 1 && n <= LEVELS.length && n <= save.unlocked_level) {
                AGAUDIO.click();
                start_level(n - 1, widget_center(action));
            }
            return;
        }
        if (action.indexOf('tool_') === 0) {
            var d = parseInt(action.slice(5), 10);
            if (d === 4) { selected = { type: 'katana' }; } else { selected = { type: 'arrow', dir: d }; }
            refresh_hover();
            AGAUDIO.click();
            return;
        }
        if (action.indexOf('buy_') === 0) { buy_item(action.slice(4)); return; }
    }

    function do_reset_save() {
        remove_raw(SAVE_KEY);
        save = fresh_save();
        AGAUDIO.set_sound(true);
        AGAUDIO.set_music(true);
        persist();
        announce('Sauvegarde réinitialisée.');
        // Back to the title screen: a fresh save starts its journey there.
        show_screen('intro');
    }


    function buy_item(id) {
        var r = buy_option(save, id);
        if (r.ok) {
            AGAUDIO.buy();
            persist();
            announce(r.buyable.name + ' acheté pour ' + r.price + ' pièces — il s\'applique dès la prochaine partie !');
        } else if (r.reason === 'funds') {
            AGAUDIO.remove();
            announce('Pas assez de pièces : il en faut ' + r.price + ', vous en avez ' + save.coin_wallet + '.');
        } else {
            AGAUDIO.remove();
            announce('Option déjà au maximum.');
        }
    }


    function start_level(t, origin) {
        tier = t;
        show_screen('game', origin);
        new_attempt(seed_from_hash());
    }

    function new_attempt(seed) {
        var vegId = save.vegetable_levels[String(tier + 1)] || null;
        if (vegId && save.vegetables.indexOf(vegId) >= 0) { vegId = null; }
        map = generate_map(tier, seed, vegId);
        run = new_run(map, save.options);
        AGRunLoop.reset(run_loop, run);
        prev_state = 'placing';
        renderer.set_map(map, run);
        modal = null;
        renderer.guide_open = false;
        focus_action = null;
        hover_action = null;
        pressed_action = null;
        guide_queue = [];
        update_mirror();
        announce_level();
        queue_guides();
    }

    function try_place(x, y) {
        var d = placement_decision(run, x, y, selected);
        var had = occupied_at(run, x, y);
        if (d.action === 'none') {
            if (d.reason === 'stock') {
                announce(selected.type === 'katana' ? 'Plus de katana.'
                    : 'Plus de flèches ' + DIR_LABEL[selected.dir] + ' disponibles.');
            } else if (d.reason === 'cell') {
                announce(selected.type === 'katana'
                    ? 'On ne peut poser le katana que sur une case libre (pas un mur, un buisson, une mine, une herbe tondue ou le départ).'
                    : 'On ne peut pas poser de flèche ici.');
            }
            return;
        }
        if (selected.type === 'katana') {
            var swapDir = run.arrows[y][x];
            if (d.action === 'remove' ? remove_katana(run, x, y) : place_katana(run, x, y)) {
                renderer.sync();
                if (d.action !== 'remove' && swapDir >= 0) {
                    renderer.arrow_fx(x, y, 'fx_arrow_shrink', swapDir);
                }
                if (d.action === 'remove') {
                    AGAUDIO.remove();
                    announce('Katana retiré en ' + coord_label(x, y) + '.');
                } else if (had === 'arrow') {
                    AGAUDIO.place();
                    announce('Katana posé en ' + coord_label(x, y) + ' — la flèche est retirée (remboursée).');
                } else {
                    AGAUDIO.place();
                    announce('Katana posé en ' + coord_label(x, y) + ' — Toudou coupera le buisson devant lui en marchant dessus.');
                }
            }
            return;
        }
        var prevDir = run.arrows[y][x];
        if (d.action === 'remove' ? remove_arrow(run, x, y) : place_arrow(run, x, y, selected.dir)) {
            renderer.sync();
            if (d.action !== 'remove') {
                renderer.arrow_fx(x, y, 'fx_arrow_pop', selected.dir);
            }
            if (d.action === 'remove') {
                if (prevDir >= 0) { renderer.arrow_fx(x, y, 'fx_arrow_shrink', prevDir); }
                AGAUDIO.remove();
                announce('Flèche retirée en ' + coord_label(x, y) + '.');
            } else if (had === 'katana') {
                AGAUDIO.place();
                announce('Flèche ' + DIR_LABEL[selected.dir] + ' posée en ' + coord_label(x, y) + ' — le katana est retiré (remboursé).');
            } else {
                AGAUDIO.place();
                announce('Flèche ' + DIR_LABEL[selected.dir] + ' posée en ' + coord_label(x, y) + '.');
            }
        }
    }

    function do_launch() {
        if (!run || run.state !== 'placing') { return; }
        if (launch_run(run)) {
            renderer.cancel_pan();
            renderer.camera.mode = 'follow';
            renderer.apply_events([{ kind: 'launch' }]);
            AGAUDIO.launch_run();
            announce('Toudou est parti !');
        }
    }

    function do_stop() {
        var ev = stop_run(run);
        if (!ev) { return; }
        renderer.apply_events([ev]);
        on_state_change();
    }


    function on_state_change() {
        if (!run || run.state === prev_state) { return; }
        var from_state = prev_state;
        prev_state = run.state;
        if (run.state === 'won') {
            var s = score_run(map, run);
            var stars = stars_for(map, run);
            var level = tier + 1;
            var wr = apply_win_rewards(save, level, s.total, stars, s.coins,
                (run.vegetable_taken && map.vegetable) ? map.vegetable.id : null);
            persist();
            var last = tier === LEVELS.length - 1;
            win_pending = { run: run, at: last_ts + WIN_MODAL_DELAY_MS,
                last: last, level: level, s: s, stars: stars };
            var vegMsg = wr.veg ? (wr.jackpotager
                ? 'Jackpotager accompli — les 8 légumes sont récoltés ! ★'
                : 'Légume récolté : ' + veg_label(wr.veg) + ' ! (' + wr.count + '/' + VEGETABLES.length + ')')
                : null;
            announce('Niveau ' + level + ' réussi ! ' + s.total + ' points, ' + stars + ' étoiles.' +
                (vegMsg ? ' ' + vegMsg : ''));
        } else if (run.state === 'lost') {
            var forfeit = !!run.stop_forfeit;
            open_modal({
                title: forfeit ? LOST_LABEL.stop : (LOST_LABEL[run.reason] || 'Perdu !'),
                text: forfeit
                    ? 'Le temps est écoulé et vous avez arrêté la course : on retourne au niveau 1 (les niveaux restent débloqués).'
                    : 'Le temps est écoulé et la dernière course a échoué : on retourne au niveau 1 (les niveaux restent débloqués).',
                buttons: [
                    { label: 'Niveau 1', accent: true, wantsOrigin: true,
                      fn: function(origin) { start_level(0, origin); } },
                    { label: 'Niveaux', wantsOrigin: true,
                      fn: function(origin) { show_screen('levels', origin); } }
                ]
            });
            announce(forfeit ? 'Course arrêtée — temps écoulé, retour au niveau 1.'
                : (LOST_LABEL[run.reason] || 'Perdu !'));
        } else if (run.state === 'placing' && from_state === 'running') {
            announce((LOST_LABEL[run.reason] || 'Perdu !') + ' Toudou revient au départ — vous pouvez retenter.');
        }
        update_mirror();
    }

    function open_win_modal(wp) {
        var s = wp.s, stars = wp.stars, level = wp.level, last = wp.last;
        open_modal({
            title: last ? ['Partie', 'terminée !'] : ['Niveau ' + level, 'réussi !'],
            stars: stars,
            text: 'Pièces +' + s.coins + ' — temps +' + s.time_bonus + ' — niveau +' + s.completion,
            extra: [{ text: 'Total : ' + s.total + ' points', color: '#8a5a1a', scale: 1 }],
            buttons: [
                { label: last ? 'Niveaux' : 'Suivant', accent: true, wantsOrigin: true,
                  fn: function(origin) { last ? show_screen('levels', origin) : start_level(tier + 1, origin); } },
                { label: 'Niveaux', wantsOrigin: true,
                  fn: function(origin) { show_screen('levels', origin); } }
            ]
        });
    }


    // Stars, wood text and scroll-viewport drawing live on Renderer
    // (src/render/ui.js); text-scale fitting on Renderer too
    // (src/render/text.js).

    // Screen dispatch only. The safe-area frame translate is NOT here: it
    // lives in Renderer.draw_ui_framed (src/ui/frame.js), the single
    // choke point every ui_draw call path goes through (Renderer.draw x3 and
    // the transition's capture_content / draw_scroll_frame), so no path can
    // miss it.
    function draw_ui(r, dt) {
        if (modal && modal.guide) { ensure_guide_layout(); }
        build_widgets();
        if (screen === 'intro') { draw_intro(r); }
        else if (screen === 'levels') { draw_levels(r); }
        else if (screen === 'game') { draw_game_chrome(r); }
        else if (screen === 'shop') { draw_shop(r); }
        else if (screen === 'settings') { draw_settings(r); }
        if (modal) { draw_modal(r); }
    }

    function draw_intro(r) {
        var layout = current_layout();
        r.draw_text_sh(layout.title.cx, layout.title.y, layout.title.text,
            '#ffffff', layout.title.scale, true);
        if (layout.version) {
            r.draw_text_sh(layout.version.cx, layout.version.y, layout.version.text,
                '#eaf6ff', layout.version.scale);
        }
        var w = widget_by_action('jouer');
        if (w) { r.draw_button(w); }
        for (var i = 0; i < layout.footer.lines.length; i++) {
            r.draw_text_sh(layout.footer.cx, layout.footer.y + i * layout.footer.lineH,
                layout.footer.lines[i], '#eaf6ff', layout.footer.scale);
        }
    }

    function draw_current_scroll_fade(r, layout) {
        var offset = scroll_offset();
        r.draw_scroll_fade(0, layout.viewportTop, fw(), layout.viewportH,
            offset, layout.maxScroll);
    }

    function draw_levels(r) {
        var W = fw();
        var cx = Math.round(W / 2);
        var layout = current_layout();
        var narrow = layout.narrow;

        if (narrow) {
            r.draw_text_sh(cx, ux(8), 'Niveaux', '#ffffff', ts(1), true);
            var jtxt2 = 'Jackpotager : ' + save.vegetables.length + '/' + VEGETABLES.length;
            r.draw_text_sh(cx, ux(30), jtxt2, '#ffffff', ts(1));
            var vegSize2 = ux(20);
            var vegGap2 = ux(3);
            var vegTotal2 = VEGETABLES.length * vegSize2 + (VEGETABLES.length - 1) * vegGap2;
            var vx02 = Math.round((W - vegTotal2) / 2);
            for (var vi2 = 0; vi2 < VEGETABLES.length; vi2++) {
                var v2 = VEGETABLES[vi2];
                var ix2 = vx02 + vi2 * (vegSize2 + vegGap2), iy2 = ux(40);
                var collected2 = save.vegetables.indexOf(v2.id) >= 0;
                if (collected2) {
                    r.sprite_glow(v2.sprite, ix2, iy2, vegSize2, vegSize2, r.dpr / r.renderScale);
                    r.sprite(v2.sprite, ix2, iy2, vegSize2, vegSize2);
                } else {
                    r.sprite_flat(v2.sprite, 'rgba(0,0,0,0.35)', ix2, iy2, vegSize2, vegSize2);
                }
            }
        } else {
            var titleY = ux(12);
            r.draw_text_left_sh(ux(24), titleY, 'Niveaux', '#ffffff', ts(2), true);
            var jtxt = 'Jackpotager : ' + save.vegetables.length + '/' + VEGETABLES.length + ' légumes';
            var jw = r.text_width(jtxt, ts(1));
            var vegSize = ux(24);
            var vegGap = ux(4);
            var vegTotal = VEGETABLES.length * vegSize + (VEGETABLES.length - 1) * vegGap;
            var blockW = Math.max(jw, vegTotal);
            var blockX = W - ux(24) - blockW;
            r.draw_text_left_sh(blockX, titleY + ux(4), jtxt, '#ffffff', ts(1));
            if (save.jackpotager) {
                r.sprite('ui-star', blockX + jw + ux(4), titleY + ux(2), ux(16), ux(16));
            }
            var vx0 = blockX + Math.round((blockW - vegTotal) / 2);
            for (var vi = 0; vi < VEGETABLES.length; vi++) {
                var v = VEGETABLES[vi];
                var ix = vx0 + vi * (vegSize + vegGap), iy = titleY + ux(16);
                var collected = save.vegetables.indexOf(v.id) >= 0;
                if (collected) {
                    r.sprite_glow(v.sprite, ix, iy, vegSize, vegSize, r.dpr / r.renderScale);
                    r.sprite(v.sprite, ix, iy, vegSize, vegSize);
                } else {
                    r.sprite_flat(v.sprite, 'rgba(0,0,0,0.35)', ix, iy, vegSize, vegSize);
                }
            }
        }

        var clipped = r.clip_scroll(layout);
        for (var i = 0; i < widgets.length; i++) {
            var w = widgets[i];
            if (w.action.indexOf('level_') !== 0) { continue; }
            if (w.y + w.h < layout.viewportTop || w.y > layout.viewportTop + layout.viewportH) { continue; }
            var n = w.data.n;
            var locked = n > save.unlocked_level;
            var stars = save.stars[n] || 0;
            var best = save.best[n];
            r.draw_button({ x: w.x, y: w.y, w: w.w, h: w.h, disabled: locked, focused: w.focused, pressed: w.pressed, hover: w.hover, wood: true, wood_seed: n });
            if (locked) {
                r.draw_wood_text(w.x + w.w / 2, w.y + ux(6), String(n), '#9a94a0', 1, true);
                r.draw_stars(w.x + w.w / 2, w.y + ux(23), 0, ux(16));
            } else {
                r.draw_wood_text(w.x + w.w / 2, w.y + ux(6), String(n), '#fff6e2', 1, true);
                r.draw_stars(w.x + w.w / 2, w.y + ux(23), stars, ux(16));
                if (best) { r.draw_wood_text(w.x + w.w / 2, w.y + ux(43), String(best), '#f2ead8', 1); }
            }
        }
        r.restore_scroll_clip(clipped);
        draw_current_scroll_fade(r, layout);

        ['settings', 'shop'].forEach(function(a) {
            var w = widget_by_action(a);
            if (w) { r.draw_button(w); }
        });
    }

    function draw_game_chrome(r) {
        // Chrome painting (bar + outside-frame strips) lives on the renderer
        // as draw_chrome (src/render/ui.js), geometry pinned in
        // AGLayout.chrome_rects; this keeps the screen dispatch thin.
        r.draw_chrome(current_layout());
        draw_deck(r);
    }

    function draw_deck(r) {
        var ctx = r.ctx, i;
        var layout = current_layout();

        for (i = 0; i < 5; i++) {
            var w = widget_by_action('tool_' + i);
            if (!w) { continue; }
            var sx = w.x, sy = w.y, sz = w.w;
            var pad = ux(2);
            r.sprite('ui-slot-wood', sx - pad, sy - pad, sz + pad * 2, sz + pad * 2);
            if (w.hover && !w.disabled) {
                ctx.fillStyle = 'rgba(255,255,255,0.10)';
                ctx.fillRect(sx - pad, sy - pad, sz + pad * 2, sz + pad * 2);
            }
            var iconSize = sz - ux(8);
            var iconOff = ux(4);
            if (i === 4) { r.sprite('katana', sx + iconOff, sy + iconOff, iconSize, iconSize); }
            else { r.sprite_rot('arrow', sx + sz / 2, sy + sz / 2, arrow_angle_for(i), iconSize, iconSize); }
            var badge = i === 4 ? (run.katana_stock === Infinity ? '∞' : String(run.katana_stock))
                               : String(run.stock[i]);
            r.draw_text_left_sh(sx + sz - ux(14), sy + sz - ux(12), badge, '#ffffff', ts(1));
            if (w.disabled) {
                ctx.fillStyle = 'rgba(8,14,26,0.55)';
                ctx.fillRect(sx - pad, sy - pad, sz + pad * 2, sz + pad * 2);
            }
        }
        for (i = 0; i < 5; i++) {
            var w2 = widget_by_action('tool_' + i);
            if (!w2) { continue; }
            var sx2 = w2.x, sy2 = w2.y, sz2 = w2.w;
            var pad2 = ux(2);
            if (selected.type === (i === 4 ? 'katana' : 'arrow') && (i === 4 || selected.dir === i)) {
                ctx.strokeStyle = '#f2c14e';
                ctx.lineWidth = Math.max(1, ux(2));
                ctx.strokeRect(sx2 - pad2, sy2 - pad2, sz2 + pad2 * 2, sz2 + pad2 * 2);
            }
            if (w2.focused) {
                ctx.strokeStyle = '#ffd166';
                ctx.lineWidth = Math.max(1, ux(2));
                ctx.strokeRect(sx2 - ux(6), sy2 - ux(6), sz2 + ux(12), sz2 + ux(12));
                ctx.strokeStyle = '#ffffff';
                ctx.lineWidth = 1;
                ctx.strokeRect(sx2 - ux(8), sy2 - ux(8), sz2 + ux(16), sz2 + ux(16));
            }
        }

        var total = run.time_total || map.time;
        var pct = Math.max(0, Math.min(1, run.time_left / total));
        var tb = layout.timerBar;
        ctx.fillStyle = '#0f3350';
        ctx.fillRect(tb.x, tb.y, tb.w, tb.h);
        ctx.fillStyle = run.time_left < 10 ? '#d84b3b' : '#6cc47a';
        ctx.fillRect(tb.x + 1, tb.y + 1, Math.round((tb.w - 2) * pct), tb.h - 2);
        r.draw_text_sh(tb.x + tb.w / 2, tb.y + ux(5), Math.ceil(run.time_left) + ' s', '#ffffff', ts(1));
        if (r.elapsed < r.deck_flash && (((r.elapsed / 120) | 0) % 2 === 0)) {
            ctx.strokeStyle = '#ffd166';
            ctx.lineWidth = Math.max(1, ux(2));
            ctx.strokeRect(tb.x - ux(2), tb.y - ux(2), tb.w + ux(4), tb.h + ux(4));
        }
        if (run.stock_wild > 0) {
            var wx = layout.wild.x, wy = layout.wild.y;
            r.sprite('arrow-small', wx, wy, ux(20), ux(20));
            r.draw_text_left_sh(wx + ux(22), wy + ux(6), '+' + run.stock_wild, '#ffd166', ts(1));
        }
        ['launch_stop', 'levels'].forEach(function(a) {
            var w = widget_by_action(a);
            if (w) { r.draw_button(w); }
        });
    }

    function draw_shop(r) {
        var W = fw();
        var cx = Math.round(W / 2);
        var layout = current_layout();
        var offset = clamp_current_scroll();

        if (layout.narrow) {
            r.draw_text_sh(cx, ux(12), 'Boutique', '#ffffff', ts(1), true);
            var wtxt2 = 'Pièces : ' + save.coin_wallet;
            var tw2 = r.text_width(wtxt2, ts(1));
            var x02 = Math.round(cx - (ux(16) + ux(4) + tw2) / 2);
            r.sprite('coin-1', x02, ux(34), ux(16), ux(16));
            r.draw_text_left_sh(x02 + ux(20), ux(36), wtxt2, '#ffd166', ts(1));
        } else {
            r.draw_text_sh(cx, ux(16), 'Boutique', '#ffffff', ts(2), true);
            var wtxt = 'Pièces : ' + save.coin_wallet;
            var tw = r.text_width(wtxt, ts(1));
            var x0 = Math.round(cx - (ux(16) + ux(4) + tw) / 2);
            r.sprite('coin-1', x0, ux(44), ux(16), ux(16));
            r.draw_text_left_sh(x0 + ux(20), ux(46), wtxt, '#ffd166', ts(1));
        }
        layout.statusRows.forEach(function(line) {
            r.draw_text_sh(cx, line.y, line.text, '#eaf6ff', ts(1));
        });

        var clipped = r.clip_scroll(layout);
        layout.rows.forEach(function(row, rowIndex) {
            var b = row.item;
            var ry = row.y - offset;
            if (ry + row.h < layout.viewportTop || ry > layout.viewportTop + layout.viewportH) { return; }
            var lvl = option_level(save.options[b.id]);
            r.draw_wood_face(layout.cardX, ry, layout.cardW, row.h - ux(4), false, 100 + rowIndex);
            r.sprite(b.icon, row.iconX, ry + row.iconY, row.iconSize, row.iconSize);
            var nameY = ry + row.nameY;
            r.draw_wood_text_left(row.textX, nameY, b.name, '#fff6e2', 1);
            var pips = '●'.repeat(lvl) + '○'.repeat(b.max - lvl);
            var pipsW = r.text_width(pips, ts(1));
            r.draw_wood_text_left(row.textX + row.textW - pipsW, nameY, pips, '#ffd166', 1);
            row.lines.forEach(function(line, li) {
                r.draw_wood_text_left(row.textX, ry + row.descY + li * row.lineH, line, '#f2ead8', 1);
            });
            var w = widget_by_action('buy_' + b.id);
            if (w) { r.draw_button(w); }
        });
        r.restore_scroll_clip(clipped);
        draw_current_scroll_fade(r, layout);

        var back = widget_by_action('back');
        if (back) { r.draw_button(back); }
    }

    function draw_settings(r) {
        var cx = Math.round(fw() / 2);
        var layout = current_layout();
        var offset = clamp_current_scroll();
        var ctx = r.ctx;
        r.draw_text_sh(cx, ux(32), 'Réglages', '#ffffff', ts(2), true);

        var clipped = r.clip_scroll(layout);
        var panel = layout.panel;
        r.draw_panel(panel.x, panel.y - offset, panel.w, panel.h);
        layout.rows.forEach(function(row) {
            var w = widget_by_action(row.action);
            var ry = row.rect.y - offset;
            var on = row.action === 'toggle_sound' ? save.settings.sound : save.settings.music;
            r.draw_checkbox(panel.x + ux(44), ry, on, ux(14));
            r.draw_text_left(panel.x + ux(68), ry - ux(1), row.label, '#3a2f26', ts(1), true);
            if (w && w.focused) {
                ctx.strokeStyle = '#ffd166';
                ctx.lineWidth = Math.max(1, ux(2));
                ctx.strokeRect(panel.x + ux(36), ry - ux(8), panel.w - ux(72), ux(30));
                ctx.strokeStyle = '#ffffff';
                ctx.lineWidth = 1;
                ctx.strokeRect(panel.x + ux(34), ry - ux(10), panel.w - ux(68), ux(34));
            }
        });
        ['rules', 'reset'].forEach(function(a) {
            var w = widget_by_action(a);
            if (w) { r.draw_button(w); }
        });
        r.restore_scroll_clip(clipped);
        draw_current_scroll_fade(r, layout);

        var back = widget_by_action('back');
        if (back) { r.draw_button(back); }
    }

    function draw_guide(r) {
        var page = guide_page();
        if (!page) { return; }
        var cx = Math.round(modal.x + modal.w / 2);
        r.dim(0.55);
        r.draw_panel(modal.x, modal.y, modal.w, modal.h);
        var titleScale = r.fit_text_scale(AGGuide.TITLE, modal.headerW, modal.titleScale, true);
        var subtitleScale = r.fit_text_scale(page.title, modal.headerW, modal.subtitleScale, true);
        r.draw_text_sh(cx, modal.titleY, AGGuide.TITLE, '#3a2f26', titleScale, true);
        r.draw_text_sh(cx, modal.subtitleY, page.title, '#8a5a1a', subtitleScale, true);
        if (modal.preview) { r.draw_guide_preview(modal.preview, modal.scene); }
        modal.lines.forEach(function(line) {
            r.draw_text_left(modal.textX, line.y, line.text, '#3a2f26', modal.textScale);
        });
        r.draw_text(cx, modal.pageY, modal.pageLabel, '#8a5a1a', modal.textScale);
        modal.widgets.forEach(function(w) {
            r.draw_button({
                action: w.action, x: w.x, y: w.y, w: w.w, h: w.h,
                label: w.label, accent: w.accent, scale: w.scale,
                focused: w.action === focus_action,
                hover: w.action === hover_action
            });
        });
    }

    function draw_modal(r) {
        if (modal.guide) { draw_guide(r); return; }
        var W = fw();
        var cx = Math.round(W / 2);
        r.dim(0.55);
        r.draw_panel(modal.x, modal.y, modal.w, modal.h);
        modal.titleLines.forEach(function(t, i) {
            r.draw_text_sh(cx, modal.titleY0 + i * modal.titleLineH, t,
                '#3a2f26', ts(1), true);
        });
        modal.lines.forEach(function(ln) {
            if (ln.stars !== undefined) { r.draw_stars(cx, ln.y, ln.stars, ln.size); }
            else { r.draw_text(cx, ln.y, ln.text, ln.color, ts(ln.scale)); }
        });
        modal.widgets.forEach(function(w) {
            r.draw_button({
                action: w.action, x: w.x, y: w.y, w: w.w, h: w.h,
                label: w.label, accent: w.accent,
                focused: w.action === focus_action,
                hover: w.action === hover_action
            });
        });
    }


    function tick_once(ts) {
        var dt = last_ts < 0 ? 0 : Math.min(ts - last_ts, 100);
        last_ts = ts;
        scroll_gesture.update(screen, current_layout(), dt, renderer.reduced);
        var simulation_active = run && screen === 'game' && !renderer.simulation_paused();
        var tick_evs = AGRunLoop.advance_timer(run_loop, dt, simulation_active, function(evs) {
            renderer.apply_events(evs);
        });
        if (tick_evs.some(function(e) { return e.kind === 'auto_launch'; })) {
            renderer.cancel_pan();
            renderer.camera.mode = 'follow';
            announce('Temps écoulé — Toudou se met à courir !');
        }
        renderer.frame(ts, function(frame_dt) {
            AGRunLoop.advance_steps(run_loop, frame_dt, simulation_active, function(evs) {
                renderer.apply_events(evs);
            });
            renderer.move_progress = AGRunLoop.progress(run_loop);
        });
        on_state_change();
        // Retry the guide queue every frame — open_next_guide() no-ops until
        // any transition overlay clears and no modal is open. The queue is
        // emptied on screen exit (show_screen), so non-game screens no-op.
        open_next_guide();
        if (win_pending && ts >= win_pending.at) {
            var wp = win_pending;
            win_pending = null;
            if (run === wp.run && run.state === 'won' && screen === 'game' && !modal) {
                open_win_modal(wp);
            }
        }
    }

    function loop(ts) {
        requestAnimationFrame(loop);
        tick_once(ts);
    }


    function slice_header_logo() {
        var imgs = document.querySelectorAll('.header-logo img');
        if (!imgs.length || !renderer.atlas) { return; }
        var f = renderer.frames && renderer.frames['toudou-idle'];
        if (!f) { return; }
        var c = document.createElement('canvas');
        c.width = f.w; c.height = f.h;
        var cx = c.getContext('2d');
        cx.imageSmoothingEnabled = false;
        cx.drawImage(renderer.atlas, f.x, f.y, f.w, f.h, 0, 0, f.w, f.h);
        var uri = c.toDataURL('image/png');
        for (var i = 0; i < imgs.length; i++) { imgs[i].src = uri; }
    }

    function boot() {
        els = {
            canvas: $('board-canvas'),
            status: $('game-status'),
            mirror: $('board-mirror')
        };
        load_save();
        renderer = new Renderer(els.canvas);
        renderer.ui_draw = draw_ui;
        renderer.on_event = function(kind, ev) {
            AGAUDIO.event(kind, ev);
            if (kind === 'toggle' || kind === 'move' || kind === 'auto_launch') { update_mirror(); }
        };

        els.canvas.addEventListener('pointerdown', on_pointer_down);
        els.canvas.addEventListener('pointermove', on_pointer_move);
        els.canvas.addEventListener('pointerup', on_pointer_up);
        els.canvas.addEventListener('pointerleave', on_pointer_leave);
        els.canvas.addEventListener('pointercancel', on_pointer_cancel);
        els.canvas.addEventListener('contextmenu', on_context);
        els.canvas.addEventListener('wheel', on_wheel, { passive: false });
        document.addEventListener('keydown', on_key);
        document.addEventListener('pointerdown', function() { AGAUDIO.unlock(); });

        // Resize handling, coalesced: the ResizeObserver (canvas box) and the
        // window resize event (viewport + safe-area insets) often fire for the
        // SAME change, and renderer.resize() reads the insets through a DOM
        // probe — a forced style recalc. Requests only set a flag that the
        // renderer consumes at the top of its next frame(), BEFORE the draw:
        // assigning canvas.width/height clears the bitmap, and presenting that
        // cleared state for one composited frame was the blue flash on resize
        // (the old code resized in a standalone rAF that ran AFTER the draw).
        // No orientationchange listener: the trailing resize event covers
        // rotation (and firing earlier would read stale mid-rotation metrics).
        function schedule_resize() { renderer.request_resize(); }
        if (typeof ResizeObserver !== 'undefined') {
            var ro = new ResizeObserver(schedule_resize);
            ro.observe(els.canvas);
        }
        // The insets can change without the canvas box changing (orientation
        // swap, or the installed app growing to the full screen shortly after
        // launch), so viewport resizes must re-run resize() too.
        window.addEventListener('resize', schedule_resize);

        renderer.load(function() {
            slice_header_logo();
            show_screen('intro');
            // Attempt title autoplay when enabled; pointer/key retry if suspended.
            if (save.settings.music) { AGAUDIO.unlock(); }
            requestAnimationFrame(loop);
        });

        if (/[#&]debug/.test(location.hash || '')) {
            window.__AG = {
                audio: function() { return AGAUDIO; },
                place_at: function(x, y, dir) { selected = { type: 'arrow', dir: dir !== undefined ? dir : 1 }; try_place(x, y); },
                katana_at: function(x, y) { selected = { type: 'katana' }; try_place(x, y); },
                launch_run: do_launch,
                frame: tick_once,
                transitioning: function() {
                    return renderer.transition_active();
                },
                start_level: start_level,
                tap: function(fx, fy) {
                    var r = els.canvas.getBoundingClientRect();
                    on_pointer_down({ button: 0, clientX: r.left + fx, clientY: r.top + fy, pointerId: 1 });
                    on_pointer_up({ button: 0, clientX: r.left + fx, clientY: r.top + fy, pointerId: 1 });
                },
                tap_world: function(wx, wy) {
                    var r = els.canvas.getBoundingClientRect();
                    // World px -> canvas px via the canonical converter, with
                    // the world origin (worldX/worldY) as the offset.
                    var p = AGLayout.to_canvas({
                        x: (wx - renderer.camera.x) * renderer.zoom,
                        y: (wy - renderer.camera.y) * renderer.zoom
                    }, { x: renderer.uiLayout.worldX, y: renderer.uiLayout.worldY });
                    on_pointer_down({ button: 0, clientX: r.left + p.x, clientY: r.top + p.y, pointerId: 1 });
                    on_pointer_up({ button: 0, clientX: r.left + p.x, clientY: r.top + p.y, pointerId: 1 });
                },
                tap_action: function(action) {
                    var w = widget_by_action(action);
                    if (!w || w.disabled) { return false; }
                    var c = AGLayout.to_canvas({ x: w.x + w.w / 2, y: w.y + w.h / 2 }, frame());
                    window.__AG.tap(c.x, c.y);
                    return true;
                },
                key: function(k, opts) { on_key({ key: k, repeat: !!(opts && opts.repeat), preventDefault: function() {} }); },
                move: function(fx, fy) {
                    var r = els.canvas.getBoundingClientRect();
                    on_pointer_move({
                        clientX: r.left + fx,
                        clientY: r.top + fy
                    });
                },
                pick_fb: function(fx, fy) {
                    var r = els.canvas.getBoundingClientRect();
                    return pick(r.left + fx, r.top + fy);
                },
                widgets: function() {
                    // Canvas CSS px (AGLayout.to_canvas) so debug taps line up.
                    return current_list().map(function(w) {
                        var c = AGLayout.to_canvas({ x: w.x, y: w.y }, frame());
                        return { action: w.action, x: c.x, y: c.y, w: w.w, h: w.h, disabled: !!w.disabled, label: w.label || '' };
                    });
                },
                state: function() {
                    return {
                        screen: screen,
                        state: run && run.state,
                        reason: run && run.reason,
                        map: map,
                        run: run,
                        save: save,
                        level_label: 'Niveau ' + (tier + 1),
                        status: els.status.textContent,
                        modal_title: modal ? modal.titleLines.join(' ') : '',
                        modal_hidden: !modal,
                        focus: focus_action,
                        hover: hover_action,
                        toudou_anim: renderer ? renderer.toudou.anim : null,
                        toudou_poof: !!(renderer && renderer.toudou.poof),
                        intro_stroll: !!(renderer && renderer.introToudou),
                        intro_phaseT: renderer && renderer.introToudou ? renderer.introToudou.phaseT : null,
                        menu_glints: renderer ? renderer.waterGlints.length : -1,
                        butterfly: !!(renderer && renderer.butterfly),
                        butterfly_phaseT: renderer && renderer.butterfly ? renderer.butterfly.phaseT : null,
                        butterfly_mode: renderer && renderer.butterfly ? renderer.butterfly.mode : null
                    };
                }
            };
        }
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', boot);
    } else {
        boot();
    }
})();
