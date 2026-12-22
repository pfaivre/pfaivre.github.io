/* ange-gardien-ui.js — M9: the entire game in the single 544x384 canvas (SPEC §7.6).
   Loaded last, after ../storage.js, sprites-pixel-data.js, ange-gardien-engine.js,
   ange-gardien-gen.js, ange-gardien-save.js, ange-gardien-render.js,
   ange-gardien-audio.js, in one shared global scope.
   Owns: the screen state machine (intro / levels / game / shop / settings / help),
   all drawn in the canvas framebuffer by renderer.ui_draw; the widget hit rects and
   pointer/keyboard routing (pick() -> {type:'cell'} | {type:'ui',action}); the save
   (load_json/SAVE_KEY + validate_save, persisted with save_json); progression (win
   unlocks the next level; a loss sends the player back to level 1 — original rule);
   in-canvas modals (win / fail / save-reset confirm); the sr-only board mirror +
   aria-live status (the only DOM left besides site chrome); the rAF loop driving
   engine timer + renderer; audio wiring. Boots only in a browser. */

(function() {
    if (typeof document === 'undefined') { return; }

    var els = {};
    var renderer = null;
    var save = null;
    var tier = 0;          // current level index, 0-based
    var map = null;
    var run = null;
    var selected = { type: 'arrow', dir: 1 }; // or { type: 'katana' }
    var last_ts = -1;
    var prev_state = 'placing';
    var screen = 'intro';  // intro | levels | game | shop | settings | help
    var widgets = [];      // hit rects of the current screen, rebuilt every frame
    var focus_action = null; // action id of the in-canvas focus ring
    var hover_action = null;  // action id under the pointer (hover highlight)
    var last_pointer = null;  // last pointermove client coords (hover re-check on tool switch)
    var pressed_action = null;
    var pressed_at = 0;
    var modal = null;      // { title, lines, stars, buttons, widgets, x, y, w, h }
    var win_pending = null; // { run, at, last, level, s, stars } — win modal not yet open

    // delay between the last carrot being eaten and the win modal (frame-driven,
    // see tick_once): the landing glide on the carrot cell + the eat/win FX play
    // out on the board before the modal covers it
    var WIN_MODAL_DELAY_MS = 1200;

    var DIR_LABEL = ['haut', 'droite', 'bas', 'gauche'];
    var LOST_LABEL = {
        mur: 'Toudou a heurté un mur !',
        mine: 'Toudou a fait exploser une mine !',
        sortie: 'Toudou est sorti du plateau !',
        boucle: 'Toudou tourne en rond !',
        stop: 'Course arrêtée !', // voluntary STOP button (owner decision 2026-12-20)
        temps: 'Temps écoulé !' // game over: only reachable when the clock is out (A15)
    };

    // condensed in-canvas rules (pixel font, scale 1 — see SPEC §7.6 help screen)
    var HELP_LINES = [
        'GUIDEZ TOUDOU LE LAPIN SUR TOUTES LES CAROTTES AVANT LA FIN DU TEMPS.',
        '',
        'CLIC SUR UNE CASE : POSE LA FLECHE CHOISIE (1-4) OU LE KATANA (5).',
        'CLIC SUR UN OBJET POSE (OU CLIC DROIT) : LE RETIRE ;',
        'AVEC L\'AUTRE OUTIL SELECTIONNE : ECHANGE (ANCIEN RENDU).',
        'ESPACE LANCE TOUDOU ; IL AVANCE CASE PAR CASE DANS SA DIRECTION.',
        'FLECHE POSEE : CHANGE LA DIRECTION DE TOUDOU QUI MARCHE DESSUS,',
        'PUIS ELLE EST CONSOMMEE.',
        'BUISSON : DEMI-TOUR. MUR LEVE, MINE, SORTIE OU BOUCLE : POOF,',
        'RETOUR AU DEPART — VOUS POUVEZ RETENTER, AUCUN ECHEC N\'EXISTE.',
        'MINE : S\'ARME EN PASSANT A COTE, EXPLOSE AU 2E PASSAGE.',
        'KATANA : COUPE LE BUISSON DEVANT TOUDOU.',
        'HERSE : BASCULE LES MURS LEVES/BAISSES (BAISSES = FRANCHISSABLES).',
        'HERBE COUPEE : FRANCHISSABLE, RIEN NE S\'Y POSE.',
        'TEMPS ECOULE : TOUDOU SE LANCE TOUT SEUL ; SI CETTE COURSE ECHOUE',
        'OU SI VOUS L\'ARRATEZ (STOP) : PERDU, RETOUR AU NIVEAU 1 (NIVEAUX',
        'DEBLOQUES CONSERVES).',
        'TOUTES LES CAROTTES = NIVEAU REUSSI. PIECES V/B/R = POINTS.',
        '8 NIVEAUX PORTENT UN LEGUME (JACKPOTAGER) : LES 8 = SUCCES SPECIAL.',
        'BOUTIQUE : OPTIONS PERMANENTES ACHETEES EN PIECES.',
        'ESPACE : LANCER / ARRETER. N : NOUVELLE CARTE. M : SON. ESC : RETOUR.'
    ];

    function $(id) { return document.getElementById(id); }
    function coord_label(x, y) { return String.fromCharCode(65 + x) + (y + 1); }
    function rand_seed() { return (Math.random() * 0x7fffffff) >>> 0; }
    function seed_from_hash() {
        var m = /[#&]s=(\d+)/.exec(location.hash || '');
        return m ? (parseInt(m[1], 10) >>> 0) : rand_seed();
    }

    /* ---------- save ---------- */

    function fresh_save() {
        return {
            version: SAVE_VERSION,
            unlocked_level: 1,
            stars: {},
            best: {},
            total_score: 0,
            coin_wallet: 0, // A19: boutique currency, fed by coin pickups only
            // Jackpotager (A18): which 8 levels carry a vegetable is rolled once
            // per save and persisted
            vegetable_levels: roll_vegetable_levels(rand_seed()),
            vegetables: [],
            jackpotager: false,
            options: default_options(),
            settings: { sound: true, music: true }
        };
    }

    function load_save() {
        save = validate_save(load_json(SAVE_KEY)) || fresh_save();
        // saves written before M5 have no vegetable_levels: roll them once, persist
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

    /* ---------- accessibility (the only DOM UI left: sr-only mirror + status) ---------- */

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
            (map.toggle ? ', case herse en ' + coord_label(map.toggle.x, map.toggle.y) : '') + '. ' +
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

    /* ---------- screens ---------- */

    function show_screen(name) {
        if (screen === 'game' && name !== 'game') {
            // leaving a level: the run's last status message must not leak into
            // other screens (the boutique draws it) — reset it
            els.status.textContent = '';
        }
        screen = name;
        modal = null;
        renderer.screen_name = name;
        renderer.menu_bg = (name !== 'game'); // menu screens: no island shore / deck
        // M12 slice 12: build_bg derives the title meadow from screen_name
        // (no separate flag to keep in sync)
        renderer.build_bg();
        focus_action = null;
        // Music (SPEC §10): three 64-beat (16-bar) looping contexts share one
        // motif — navigation, placing, running — with lead/arp/bass/perc layers
        // (perc only in running). Events switch context (launch/auto_launch ->
        // running, poof -> placing, won/lost -> navigation); menus rest on
        // navigation, a level starts on placing. The AudioContext is created at
        // title boot or first gesture; autoplay policy may keep it suspended
        // until pointer/key handlers retry resume().
        AGAUDIO.set_level(name === 'game');
    }

    function esc_back() {
        if (screen === 'levels') { show_screen('intro'); }
        else if (screen !== 'intro') { show_screen('levels'); }
    }

    /* ---------- modals (in-canvas) ---------- */

    function wrap_text(text, max_w) {
        var words = String(text).toUpperCase().split(/\s+/);
        var lines = [], cur = '';
        for (var i = 0; i < words.length; i++) {
            var t = cur ? cur + ' ' + words[i] : words[i];
            if (!cur || renderer.text_width(t, 1) <= max_w) { cur = t; }
            else { lines.push(cur); cur = words[i]; }
        }
        if (cur) { lines.push(cur); }
        return lines;
    }

    // m: { title, text?, stars?, extra?, buttons: [{label, accent?, fn?}] }
    function open_modal(m) {
        modal = m;
        modal.x = 82; modal.w = 380;
        modal.lines = [];
        if (m.stars) { modal.lines.push({ stars: m.stars, h: 36 }); } // rating stars as sprites (32 px)
        if (m.text) {
            wrap_text(m.text, 340).forEach(function(ln) {
                modal.lines.push({ text: ln, color: '#3a2f26', scale: 1, h: 11 });
            });
        }
        if (m.extra) {
            m.extra.forEach(function(ln) { modal.lines.push(ln); });
        }
        // layout: panel height from content, buttons row at the bottom
        var h = 14 + 20 + 6; // top pad + title (scale 2) + gap
        modal.lines.forEach(function(ln) { h += ln.h + 2; });
        h += 8 + 32 + 12; // gap + buttons + bottom pad
        modal.h = Math.min(h, 340); // cap fits the 384 px framebuffer (was 372 @ 416)
        modal.y = Math.max(20, Math.round((RENDER_H - modal.h) / 2));
        var bw = 150, bh = 32, gap = 12;
        var total = modal.buttons.length * bw + (modal.buttons.length - 1) * gap;
        var x0 = Math.round(272 - total / 2);
        modal.widgets = modal.buttons.map(function(b, i) {
            return {
                action: 'modal_' + i, x: x0 + i * (bw + gap), y: modal.y + modal.h - 46,
                w: bw, h: bh, label: b.label, accent: !!b.accent
            };
        });
        // line y positions
        var ly = modal.y + 38;
        modal.lines.forEach(function(ln) { ln.y = ly; ly += ln.h + 2; });
        focus_action = modal.buttons.length ? 'modal_0' : null;
    }

    function activate_modal_button(i) {
        if (!modal) { return; }
        var b = modal.buttons[i];
        AGAUDIO.click();
        modal = null;
        if (b && b.fn) { b.fn(); }
    }

    /* ---------- widgets (hit rects of the current screen) ---------- */

    function base_widget(w) {
        w.focused = (w.action === focus_action && !w.disabled);
        w.hover = (w.action === hover_action && !w.disabled);
        w.pressed = (w.action === pressed_action && renderer && renderer.elapsed - pressed_at < 150);
        return w;
    }

    function build_widgets() {
        widgets = [];
        var i, n;
        if (screen === 'intro') {
            widgets.push(base_widget({ action: 'jouer', x: 192, y: 280, w: 160, h: 40, label: 'JOUER', accent: true, text_scale: 2 }));
        } else if (screen === 'levels') {
            for (n = 1; n <= LEVELS.length; n++) {
                var col = (n - 1) % 6, row = Math.floor((n - 1) / 6);
                widgets.push(base_widget({
                    action: 'level_' + n, x: 24 + col * 84, y: 140 + row * 64, w: 76, h: 56,
                    disabled: n > save.unlocked_level, data: { n: n }
                }));
            }
            widgets.push(base_widget({ action: 'rules',    x: 66,  y: 338, w: 88,  h: 32, label: 'RÈGLES' }));
            widgets.push(base_widget({ action: 'settings', x: 162, y: 338, w: 100, h: 32, label: 'RÉGLAGES' }));
            widgets.push(base_widget({ action: 'shop',     x: 270, y: 338, w: 104, h: 32, label: 'BOUTIQUE' }));
            widgets.push(base_widget({ action: 'reset',    x: 382, y: 338, w: 96,  h: 32, label: 'RÉINIT.' }));
        } else if (screen === 'game' && run) {
            // HUD row = bottom tile (rows 352-383, review 2026-12-21: one tile up)
            for (i = 0; i < 5; i++) {
                var sx = 8 + i * 27;
                var dis = run.state !== 'placing' || (i === 4 ? run.katana_stock <= 0 : run.stock[i] + run.stock_wild <= 0);
                widgets.push(base_widget({
                    action: 'tool_' + i, x: sx - 4, y: 352, w: 32, h: 32,
                    disabled: dis, data: { slot: i }
                }));
            }
            // LANCER becomes STOP while Toudou runs (owner decision 2026-12-20).
            // ONE stable action ('launch_stop') for the button's whole life — only
            // the label changes — so the focus ring, Enter activation and hover
            // survive the launch<->stop toggle (thermos review: a per-state action
            // ID left focus_action pointing at a widget that no longer exists).
            // STOP poofs back to the start cell while time remains and forfeits
            // the run (lost/temps) once the clock is out (engine stop_run). The
            // old RECOMMENCER button is removed — an instant same-map retry with
            // a fresh timer made the game too easy; N (nouvelle carte) still rerolls.
            var running = run.state === 'running';
            widgets.push(base_widget({ action: 'launch_stop', x: 440, y: 352, w: 44, h: 32,
                label: running ? 'STOP' : 'LANCER', accent: true,
                disabled: !running && run.state !== 'placing' }));
            widgets.push(base_widget({ action: 'levels',  x: 488, y: 352, w: 48, h: 32, label: 'NIVEAUX' }));
        } else if (screen === 'shop') {
            widgets.push(base_widget({ action: 'back', x: 432, y: 36, w: 88, h: 28, label: 'RETOUR' }));
            for (i = 0; i < BUYABLES.length; i++) {
                (function(b, row) {
                    var lvl = option_level(save.options[b.id]);
                    var maxed = lvl >= b.max;
                    var price = maxed ? null : b.prices[lvl];
                    widgets.push(base_widget({
                        // 8 px margin from the row panel's right edge (panel: x 24..520)
                        action: 'buy_' + b.id, x: 440, y: row + 7, w: 72, h: 32,
                        label: maxed ? 'POSSÉDÉ' : String(price),
                        icon: maxed ? null : 'coin-1',
                        disabled: maxed || save.coin_wallet < price
                    }));
                })(BUYABLES[i], 98 + i * 51);
            }
        } else if (screen === 'settings') {
            widgets.push(base_widget({ action: 'toggle_sound', x: 120, y: 104, w: 220, h: 40 }));
            widgets.push(base_widget({ action: 'toggle_music', x: 120, y: 152, w: 220, h: 40 }));
            widgets.push(base_widget({ action: 'back', x: 212, y: 300, w: 120, h: 36, label: 'RETOUR' }));
        } else if (screen === 'help') {
            widgets.push(base_widget({ action: 'back', x: 212, y: 340, w: 120, h: 36, label: 'RETOUR' }));
        }
        return widgets;
    }

    function current_list() {
        if (!modal) { build_widgets(); } // keep hit rects fresh even outside draw
        return modal ? modal.widgets : widgets;
    }

    function widget_by_action(action) {
        var list = current_list();
        for (var i = 0; i < list.length; i++) { if (list[i].action === action) { return list[i]; } }
        return null;
    }

    function move_focus(dir) {
        var list = current_list().filter(function(w) { return !w.disabled; });
        if (!list.length) { return; }
        var idx = -1;
        for (var i = 0; i < list.length; i++) { if (list[i].action === focus_action) { idx = i; break; } }
        idx = (idx + dir + list.length) % list.length;
        focus_action = list[idx].action;
    }

    function activate_focused() {
        if (focus_action) { activate(focus_action); }
    }

    /* ---------- input routing: pick() -> board cell or UI hit rect ---------- */

    function fb_coords(clientX, clientY) {
        var r = els.canvas.getBoundingClientRect();
        return {
            x: (clientX - r.left) * RENDER_W / r.width,
            y: (clientY - r.top) * RENDER_H / r.height
        };
    }

    // pointer coords -> {type:'ui', action} for the current screen's hit rects
    // (modal first), or {type:'cell', x, y} for a board cell on the game screen
    function pick(clientX, clientY) {
        var p = fb_coords(clientX, clientY);
        var list = current_list();
        for (var i = 0; i < list.length; i++) {
            var w = list[i];
            if (w.disabled) { continue; }
            if (p.x >= w.x && p.x < w.x + w.w && p.y >= w.y && p.y < w.y + w.h) {
                return { type: 'ui', action: w.action, widget: w };
            }
        }
        if (!modal && screen === 'game' && run) {
            var c = renderer.pick(clientX, clientY);
            if (c) { return { type: 'cell', x: c.x, y: c.y }; }
        }
        return null;
    }

    function on_pointer(e) {
        if (e.button === 2) { return; }
        AGAUDIO.unlock();
        var p = pick(e.clientX, e.clientY);
        if (!p) { return; }
        if (p.type === 'cell') { try_place(p.x, p.y); return; }
        pressed_action = p.action;
        pressed_at = renderer.elapsed;
        activate(p.action);
    }

    // would a click on this cell place the selected object (or remove an
    // existing one)? Drives the mouse hover highlight on the board — the SAME
    // canonical engine decision (placement_decision) that try_place mutates
    // from, so hover and mutation can never disagree.
    function placeable_at(x, y) {
        return placement_decision(run, x, y, selected).action !== 'none';
    }

    // hover highlight on interactive widgets + pointer cursor over them
    function on_pointer_move(e) {
        last_pointer = { clientX: e.clientX, clientY: e.clientY };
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

    function on_pointer_leave() {
        hover_action = null;
        renderer.hover_cell = null;
        last_pointer = null;
        els.canvas.style.cursor = '';
    }

    // re-evaluate the hover highlight after a tool switch (the pointer may rest)
    function refresh_hover() {
        if (last_pointer) { on_pointer_move(last_pointer); }
    }

    function on_context(e) {
        e.preventDefault();
        var p = pick(e.clientX, e.clientY);
        if (p && p.type === 'cell' && run && run.state === 'placing' &&
            occupied_at(run, p.x, p.y) === 'arrow') {
            var removedDir = run.arrows[p.y][p.x]; // before the mutation
            remove_arrow(run, p.x, p.y);
            renderer.sync();
            // M11b (thermos review 2026-12-21): shrink out on removal too —
            // entity-clocked, at the arrow's hovered position
            renderer.arrow_fx(p.x, p.y, 'fx_arrow_shrink', removedDir);
            AGAUDIO.remove();
            announce('Flèche retirée en ' + coord_label(p.x, p.y) + '.');
        }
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
        AGAUDIO.unlock();
        var k = e.key;
        // M toggles the sound from anywhere (SPEC §5), persisted in the save
        if (k === 'm' || k === 'M') { toggle_sound(); e.preventDefault(); return; }
        if (modal) {
            if (k === 'Escape') { modal = null; e.preventDefault(); return; }
            if (k === 'Tab' || k === 'ArrowRight' || k === 'ArrowDown') { move_focus(e.shiftKey ? -1 : 1); e.preventDefault(); return; }
            if (k === 'ArrowLeft' || k === 'ArrowUp') { move_focus(-1); e.preventDefault(); return; }
            if (k === 'Enter' || k === ' ') { activate_focused(); e.preventDefault(); return; }
            return;
        }
        if (screen === 'game' && run) {
            // §5 game-screen shortcuts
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
                // space mirrors the deck button: LANCER while placing, STOP while
                // running. Ignore auto-repeat (thermos review): holding space must
                // not toggle launch/stop rapidly — preventDefault still applies so
                // the page never scrolls.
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

    /* ---------- actions ---------- */

    function activate(action) {
        if (modal) {
            if (action === 'modal_0' || action === 'modal_1') { activate_modal_button(action === 'modal_0' ? 0 : 1); }
            return;
        }
        if (action === 'jouer') { AGAUDIO.click(); show_screen('levels'); return; }
        if (action === 'rules') { AGAUDIO.click(); show_screen('help'); return; }
        if (action === 'settings') { AGAUDIO.click(); show_screen('settings'); return; }
        if (action === 'shop') { AGAUDIO.click(); show_screen('shop'); return; }
        if (action === 'back') { AGAUDIO.click(); show_screen('levels'); return; }
        if (action === 'reset') {
            AGAUDIO.click();
            open_modal({
                title: 'RÉINITIALISER ?',
                text: 'Tout sera effacé : niveaux, étoiles, records, pièces, légumes.',
                buttons: [
                    { label: 'CONFIRMER', accent: true, fn: do_reset_save },
                    { label: 'ANNULER', fn: null }
                ]
            });
            return;
        }
        if (action === 'launch_stop') {
            // one stable action for the LANCER/STOP button: the run state decides
            if (run && run.state === 'running') { do_stop(); } else { do_launch(); }
            return;
        }
        if (action === 'levels') { AGAUDIO.click(); show_screen('levels'); return; }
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
            if (n >= 1 && n <= LEVELS.length && n <= save.unlocked_level) { AGAUDIO.click(); start_level(n - 1); }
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
    }

    /* ---------- boutique (A19) ---------- */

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

    /* ---------- gameplay ---------- */

    function start_level(t) {
        tier = t;
        show_screen('game'); // starts the music box if enabled (SPEC §10)
        new_attempt(seed_from_hash());
    }

    function new_attempt(seed) {
        // A18: this level carries a vegetable iff the save rolled it so — and only
        // until it has been collected (an eaten vegetable is not placed again)
        var vegId = save.vegetable_levels[String(tier + 1)] || null;
        if (vegId && save.vegetables.indexOf(vegId) >= 0) { vegId = null; }
        map = generate_map(tier, seed, vegId);
        run = new_run(map, save.options); // A19: owned boutique options apply at attempt start
        prev_state = 'placing';
        renderer.set_map(map, run);
        modal = null;
        announce('Niveau ' + (tier + 1) + ' — placez vos flèches, puis lancez Toudou (espace).');
        update_mirror();
    }

    function try_place(x, y) {
        // one canonical decision (engine placement_decision) drives both this
        // mutation and the hover highlight (placeable_at)
        var d = placement_decision(run, x, y, selected);
        var had = occupied_at(run, x, y); // swap detection for the announce
        if (d.action === 'none') {
            if (d.reason === 'stock') {
                announce(selected.type === 'katana' ? 'Plus de katana.'
                    : 'Plus de flèches ' + DIR_LABEL[selected.dir] + ' disponibles.');
            } else if (d.reason === 'cell') {
                announce(selected.type === 'katana'
                    ? 'On ne peut poser le katana que sur une case libre (pas un mur, un buisson, une mine, une herbe tondue ou le départ).'
                    : 'On ne peut pas poser de flèche ici.');
            }
            return; // 'state': not in the placement phase — silent, as before
        }
        if (selected.type === 'katana') {
            // capture a swapped-out arrow's direction BEFORE place_katana
            // removes it (the shrink anim rotates like the arrow pointed)
            var swapDir = run.arrows[y][x];
            if (d.action === 'remove' ? remove_katana(run, x, y) : place_katana(run, x, y)) {
                renderer.sync();
                if (d.action !== 'remove' && swapDir >= 0) {
                    // M11b (thermos review 2026-12-21): the swapped-out arrow
                    // shrinks out instead of disappearing instantly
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
        // capture the removed arrow's direction BEFORE the mutation (the
        // shrink anim rotates like the arrow pointed)
        var prevDir = run.arrows[y][x];
        if (d.action === 'remove' ? remove_arrow(run, x, y) : place_arrow(run, x, y, selected.dir)) {
            renderer.sync();
            if (d.action !== 'remove') {
                // M11b: pop-in anim on the placed arrow — entity-clocked
                // (arrowFx), it REPLACES the arrow's draw at its hovered
                // position instead of compositing a second sprite at the
                // cell center (thermos review 2026-12-21)
                renderer.arrow_fx(x, y, 'fx_arrow_pop', selected.dir);
            }
            if (d.action === 'remove') {
                // M11b (thermos review 2026-12-21): shrink out on removal
                // too, not only when consumed by Toudou mid-run (SPEC §8.4)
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
            renderer.apply_events([{ kind: 'launch' }]); // resync armed-mine markers
            AGAUDIO.launch_run();
            announce('Toudou est parti !');
        }
    }

    // STOP (owner decision 2026-12-20): ONE canonical engine operation
    // (stop_run). While time remains: a voluntary poof back to the start cell,
    // exactly like a wall poof (timer NOT reset — unlike the removed Recommencer
    // button). Once the clock is out: a FORFEIT — the run in progress is final
    // (A15/A20) and ends lost/temps like any failure at 0 s, so a zero-clock run
    // can never come back to an editable placement (thermos review).
    // on_state_change runs synchronously here so the announcement/modal can
    // never leak onto another screen if the player leaves before the next tick.
    function do_stop() {
        var ev = stop_run(run);
        if (!ev) { return; }
        renderer.apply_events([ev]);
        on_state_change();
    }

    /* ---------- win / lose ---------- */

    function on_state_change() {
        if (!run || run.state === prev_state) { return; }
        var from_state = prev_state;
        prev_state = run.state;
        if (run.state === 'won') {
            var s = score_run(map, run);
            var stars = stars_for(map, run);
            var level = tier + 1;
            // ALL win rewards (progression, wallet, A18 vegetable — earned only
            // on a won run, owner decision) in ONE pure call, then ONE persist:
            // atomic, no half-applied reward
            var wr = apply_win_rewards(save, level, s.total, stars, s.coins,
                (run.vegetable_taken && map.vegetable) ? map.vegetable.id : null);
            persist();
            var last = tier === LEVELS.length - 1;
            // the modal itself opens WIN_MODAL_DELAY_MS later (tick_once), so the
            // last carrot's eat FX and Toudou's landing on its cell play out first
            win_pending = { run: run, at: last_ts + WIN_MODAL_DELAY_MS,
                last: last, level: level, s: s, stars: stars };
            var vegMsg = wr.veg ? (wr.jackpotager
                ? 'Jackpotager accompli — les 8 légumes sont récoltés ! ★'
                : 'Légume récolté : ' + veg_label(wr.veg) + ' ! (' + wr.count + '/' + VEGETABLES.length + ')')
                : null;
            announce('Niveau ' + level + ' réussi ! ' + s.total + ' points, ' + stars + ' étoiles.' +
                (vegMsg ? ' ' + vegMsg : ''));
        } else if (run.state === 'lost') {
            // game over — only reachable when the clock ran out (reason 'temps'):
            // the auto-launched time-out run was final and failed, OR the player
            // pressed STOP at 0 s (voluntary forfeit, engine stop_run — owner
            // decision 2026-12-20). Original rule: back to level 1, but levels
            // stay unlocked (owner decision 2026-12-18)
            var forfeit = !!run.stop_forfeit;
            open_modal({
                title: forfeit ? LOST_LABEL.stop : (LOST_LABEL[run.reason] || 'PERDU !'),
                text: forfeit
                    ? 'Le temps est écoulé et vous avez arrêté la course : on retourne au niveau 1 (les niveaux restent débloqués).'
                    : 'Le temps est écoulé et la dernière course a échoué : on retourne au niveau 1 (les niveaux restent débloqués).',
                buttons: [
                    { label: 'NIVEAU 1', accent: true, fn: function() { start_level(0); } },
                    { label: 'NIVEAUX', fn: function() { show_screen('levels'); } }
                ]
            });
            announce(forfeit ? 'Course arrêtée — temps écoulé, retour au niveau 1.'
                : (LOST_LABEL[run.reason] || 'Perdu !'));
        } else if (run.state === 'placing' && from_state === 'running') {
            // poof (wall/mine/off-grid/loop — incl. "Toudou tourne en rond !"): stop-like,
            // the attempt continues on the same map, back at the start cell
            announce((LOST_LABEL[run.reason] || 'Perdu !') + ' Toudou revient au départ — vous pouvez retenter.');
        }
        update_mirror();
    }

    // the delayed win modal (win_pending, set by on_state_change): same content
    // as before, opened by tick_once once the delay has elapsed
    function open_win_modal(wp) {
        var s = wp.s, stars = wp.stars, level = wp.level, last = wp.last;
        open_modal({
            title: last ? 'PARTIE TERMINÉE !' : 'NIVEAU ' + level + ' RÉUSSI !',
            stars: stars,
            text: 'Pièces +' + s.coins + ' — temps +' + s.time_bonus + ' — niveau +' + s.completion,
            extra: [{ text: 'TOTAL : ' + s.total + ' POINTS', color: '#8a5a1a', scale: 2, h: 18 }],
            buttons: [
                { label: last ? 'NIVEAUX' : 'SUIVANT', accent: true,
                  fn: function() { last ? show_screen('levels') : start_level(tier + 1); } },
                { label: 'NIVEAUX', fn: function() { show_screen('levels'); } }
            ]
        });
    }

    /* ---------- drawing: the in-canvas screens (called by renderer.ui_draw) ---------- */

    // rating stars as sprites (ui-star / ui-star-off), `size` px each (16 native,
    // larger sizes are nearest-neighbour upscales — chunky pixels, NOT tiling:
    // tiling a 16px star into a 32px box repeats it 2x2 = 12 stars on screen,
    // owner report 2026-12-20) — centered on cx, top at y
    function draw_stars(r, cx, y, n, size) {
        var total = 3 * size + 2 * 2;
        var x0 = Math.round(cx - total / 2);
        for (var i = 0; i < 3; i++) {
            var name = i < n ? 'ui-star' : 'ui-star-off';
            var x = x0 + i * (size + 2);
            r.sprite(name, x, y, size, size); // smoothing off: chunky upscale
        }
    }

    // One shadow treatment for every text drawn on procedural wood.
    var WOOD_TEXT_SHADOW = { color: '#2e2118', blur: 1, opacity: 0.65 };
    function draw_wood_text(r, cx, y, text, color, scale) {
        r.draw_text_sh(cx, y, text, color, scale, WOOD_TEXT_SHADOW.color,
            WOOD_TEXT_SHADOW.blur, WOOD_TEXT_SHADOW.opacity);
    }
    function draw_wood_text_left(r, x, y, text, color, scale) {
        r.draw_text_left_sh(x, y, text, color, scale, WOOD_TEXT_SHADOW.color,
            WOOD_TEXT_SHADOW.blur, WOOD_TEXT_SHADOW.opacity);
    }

    // One shadow treatment for the title-screen texts (M12 slice 12 rev 5:
    // on the green meadow the water blue read as a foreign outline) — black,
    // blurred; the blur radius stays per text size (3 px on the scale-4
    // title, 1 px on the scale-1 homage). Other screens keep the blue
    // shadow — it sits on water there.
    var INTRO_TEXT_SHADOW = { color: '#000000', opacity: 0.7 };
    function draw_intro_text(r, cx, y, text, color, scale, blur) {
        r.draw_text_sh(cx, y, text, color, scale, INTRO_TEXT_SHADOW.color, blur,
            INTRO_TEXT_SHADOW.opacity);
    }

    function draw_ui(r, dt) {
        build_widgets();
        if (screen === 'intro') { draw_intro(r); }
        else if (screen === 'levels') { draw_levels(r); }
        else if (screen === 'game') { draw_game_chrome(r); }
        else if (screen === 'shop') { draw_shop(r); }
        else if (screen === 'settings') { draw_settings(r); }
        else if (screen === 'help') { draw_help(r); }
        if (modal) { draw_modal(r); }
    }

    function draw_intro(r) {
        draw_intro_text(r, 272, 60, 'ANGE GARDIEN', '#ffffff', 4, 3);
        // M12 slice 12: Toudou strolls on the title meadow — the stroll
        // state advances from Renderer.frame (render.js); this draw is
        // presentational (draw_intro_toudou, render-toudou.js)
        r.draw_intro_toudou(r.ctx);
        var w = widget_by_action('jouer');
        if (w) { r.draw_button(w); }
        draw_intro_text(r, 272, 356, 'HOMMAGE NON OFFICIEL AU JEU ANGE GARDIEN DE PRIZEE', '#eaf6ff', 1, 1);
    }

    function draw_levels(r) {
        r.draw_text_sh(272, 36, 'NIVEAUX', '#ffffff', 3, '#2f6ea8');
        r.draw_text_sh(272, 64, 'SCORE TOTAL : ' + save.total_score, '#ffffff', 1, '#2f6ea8');
        // wallet line with coin icon, centered as a group
        var wtxt = 'PIÈCES : ' + save.coin_wallet;
        var tw = r.text_width(wtxt, 1);
        var x0 = Math.round(272 - (16 + 4 + tw) / 2);
        r.sprite('coin-1', x0, 76, 16, 16);
        r.draw_text_left_sh(x0 + 20, 78, wtxt, '#ffd166', 1, '#2f6ea8');
        var jtxt = 'JACKPOTAGER : ' + save.vegetables.length + '/' + VEGETABLES.length + ' LÉGUMES';
        r.draw_text_sh(272, 94, jtxt, '#ffffff', 1, '#2f6ea8');
        if (save.jackpotager) { // achievement star as a sprite, right after the text
            r.sprite('ui-star', Math.round(272 + r.text_width(jtxt, 1) / 2 + 4), 92, 16, 16);
        }
        // 8 vegetable icons (A18, owner request): pending = translucent black
        // silhouette; earned = full color with the same shape-fitting halo
        // as in the level (sprite_glow)
        for (var vi = 0; vi < VEGETABLES.length; vi++) {
            var v = VEGETABLES[vi];
            var ix = 162 + vi * 28, iy = 106;
            var collected = save.vegetables.indexOf(v.id) >= 0;
            if (collected) {
                r.sprite_glow(v.sprite, ix - 2, iy - 2, 28, 28);
                r.sprite(v.sprite, ix, iy, 24, 24);
            } else {
                r.sprite_flat(v.sprite, 'rgba(0,0,0,0.35)', ix, iy, 24, 24);
            }
        }
        // 18 level buttons
        for (var i = 0; i < widgets.length; i++) {
            var w = widgets[i];
            if (w.action.indexOf('level_') !== 0) { continue; }
            var n = w.data.n;
            var locked = n > save.unlocked_level;
            var stars = save.stars[n] || 0;
            var best = save.best[n];
            r.draw_button({ x: w.x, y: w.y, w: w.w, h: w.h, disabled: locked, focused: w.focused, pressed: w.pressed, hover: w.hover, wood: true, wood_seed: n });
            if (locked) {
                draw_wood_text(r, w.x + w.w / 2, w.y + 6, String(n), '#9a94a0', 2);
                draw_stars(r, w.x + w.w / 2, w.y + 23, 0, 16);
            } else {
                draw_wood_text(r, w.x + w.w / 2, w.y + 6, String(n), '#fff6e2', 2);
                draw_stars(r, w.x + w.w / 2, w.y + 23, stars, 16);
                if (best) { draw_wood_text(r, w.x + w.w / 2, w.y + 43, String(best), '#f2ead8', 1); }
            }
        }
        // bottom buttons
        ['rules', 'settings', 'shop', 'reset'].forEach(function(a) {
            var w = widget_by_action(a);
            if (w) { r.draw_button(w); }
        });
    }

    function draw_game_chrome(r) {
        // sky strip labels: level + score — the level label's left edge sits on
        // the board's left side (r.ox), mirroring the score right-aligned to the
        // board's right edge (owner decision 2026-12-22)
        r.draw_text_left_sh(r.ox, 10, 'NIVEAU ' + (tier + 1), '#ffffff', 2, '#2f6ea8');
        var coins = 0;
        for (var i = 0; i < run.coins_collected.length; i++) { coins += run.coins_collected[i].value; }
        var st = 'SCORE ' + coins;
        r.draw_text_left_sh(RENDER_W - 32 - r.text_width(st, 2), 10, st, '#ffd166', 2, '#2f6ea8');
        draw_deck(r);
    }

    // HUD deck: bottom tile (rows 352-383, one tile up since review 2026-12-21) —
    // palette | timer | buttons. The deck band behind covers only
    // the lower half of the row; the upper half shows the south reef.
    function draw_deck(r) {
        var ctx = r.ctx, i;
        // tool palette: 5 slots (4 arrows + katana), 24x24 drawn, 32x32 hit rects.
        // Wooden item buttons (ui-slot-wood sprite: dark frame + sample-3
        // "smooth polished" maple face, owner decision 2026-12-20), distinct
        // from the deck band's sample-1 walnut.
        // Two passes: slots are 28 px wide on a 27 px pitch, so each slot's
        // background would cover the previous slot's selection outline / focus
        // ring — backgrounds and icons first, outlines and rings on top.
        for (i = 0; i < 5; i++) {
            var sx = 8 + i * 27, sy = 356;
            var w = widget_by_action('tool_' + i);
            r.sprite('ui-slot-wood', sx - 2, sy - 2, 28, 28);
            if (w && w.hover && !w.disabled) {
                // hover: lighten the wood (under the icon, so the icon stays crisp)
                ctx.fillStyle = 'rgba(255,255,255,0.10)';
                ctx.fillRect(sx - 2, sy - 2, 28, 28);
            }
            if (i === 4) { r.sprite('katana', sx, sy, 24, 24); }
            else { r.sprite_rot('arrow', sx + 12, sy + 12, arrow_angle_for(i)); }
            // count badge in the pixel font: the direction's OWN stock only
            // (owner decision 2026-12-21 — the old own+joker formula made all
            // four counters drop when a single joker was spent; the shared
            // A19 joker pool gets its own indicator below, after the timer)
            var badge = i === 4 ? (run.katana_stock === Infinity ? '∞' : String(run.katana_stock))
                               : String(run.stock[i]);
            r.draw_text_left_sh(sx + 11, sy + 16, badge, '#ffffff', 1, '#2e2118');
            if (w && w.disabled) {
                ctx.fillStyle = 'rgba(8,14,26,0.55)';
                ctx.fillRect(sx - 2, sy - 2, 28, 28);
            }
        }
        for (i = 0; i < 5; i++) {
            var sx2 = 8 + i * 27, sy2 = 356;
            var w2 = widget_by_action('tool_' + i);
            if (selected.type === (i === 4 ? 'katana' : 'arrow') && (i === 4 || selected.dir === i)) {
                ctx.strokeStyle = '#f2c14e';
                ctx.lineWidth = 2;
                ctx.strokeRect(sx2 - 2, sy2 - 2, 28, 28);
            }
            if (w2 && w2.focused) {
                ctx.strokeStyle = '#ffd166';
                ctx.lineWidth = 2;
                ctx.strokeRect(sx2 - 6, sy2 - 6, 36, 36);
                ctx.strokeStyle = '#ffffff';
                ctx.lineWidth = 1;
                ctx.strokeRect(sx2 - 8, sy2 - 8, 40, 40);
            }
        }
        // timer bar (center): pixel bar with border, shrinking, red under 10 s,
        // gold flash while the auto-launch flash is active (A15)
        var total = run.time_total || map.time;
        var pct = Math.max(0, Math.min(1, run.time_left / total));
        var bx = 152, by = 359, bw = 88, bh = 18;
        ctx.fillStyle = '#0f3350';
        ctx.fillRect(bx, by, bw, bh);
        ctx.fillStyle = run.time_left < 10 ? '#d84b3b' : '#6cc47a';
        ctx.fillRect(bx + 1, by + 1, Math.round((bw - 2) * pct), bh - 2);
        r.draw_text_sh(bx + bw / 2, by + 5, Math.ceil(run.time_left) + ' S', '#ffffff', 1, '#0f3350');
        if (r.elapsed < r.deck_flash && (((r.elapsed / 120) | 0) % 2 === 0)) {
            ctx.strokeStyle = '#ffd166';
            ctx.lineWidth = 2;
            ctx.strokeRect(bx - 2, by - 2, bw + 4, bh + 4);
        }
        // A19 Flèche+ joker pool — its OWN indicator (owner decision
        // 2026-12-21): the half-size golden arrow (arrow-small, the pop/shrink
        // frame) + count on the free deck space between the timer and the
        // action buttons, hidden when no joker remains. The slot badges show
        // own stock only, so spending a joker moves THIS counter alone instead
        // of all four direction counters at once.
        if (run.stock_wild > 0) {
            r.sprite('arrow-small', 248, 358, 24, 24);
            // text tucked close to the arrow: the sprite's right columns are
            // transparent padding, its visible edge ends around x=266
            r.draw_text_left_sh(267, 366, '+' + run.stock_wild, '#ffd166', 1, '#2e2118');
        }
        // action buttons (ONE stable 'launch_stop' action — LANCER while placing,
        // STOP while running; only the label follows the run state)
        ['launch_stop', 'levels'].forEach(function(a) {
            var w = widget_by_action(a);
            if (w) { r.draw_button(w); }
        });
    }

    function draw_shop(r) {
        r.draw_text_sh(272, 36, 'BOUTIQUE', '#ffffff', 3, '#2f6ea8');
        var wtxt = 'PIÈCES : ' + save.coin_wallet;
        var tw = r.text_width(wtxt, 1);
        var x0 = Math.round(272 - (16 + 4 + tw) / 2);
        r.sprite('coin-1', x0, 62, 16, 16);
        r.draw_text_left_sh(x0 + 20, 64, wtxt, '#ffd166', 1, '#2f6ea8');
        r.draw_text_sh(272, 80, els.status.textContent, '#eaf6ff', 1, '#2f6ea8');
        for (var i = 0; i < BUYABLES.length; i++) {
            (function(b, row, seed) {
                var lvl = option_level(save.options[b.id]);
                var maxed = lvl >= b.max;
                var price = maxed ? null : b.prices[lvl];
                r.draw_wood_face(24, row, 496, 46, false, seed);
                r.sprite(b.icon, 36, row + 11, 24, 24);
                var lines = wrap_text(b.desc, 360);
                var nlines = Math.min(lines.length, 2);
                // the text block (name + up to 2 desc lines) centers vertically
                // in the 46px card, like the buy button's label centers on its
                // coin — block height: 7px name + 6px gap + n lines at a 10px
                // pitch (was fixed at row+6, leaving 1-line cards top-heavy)
                var blockH = nlines ? 10 * nlines + 10 : 7;
                var top = row + Math.round((46 - blockH) / 2);
                draw_wood_text_left(r, 68, top, b.name, '#fff6e2', 1);
                var pips = '●'.repeat(lvl) + '○'.repeat(b.max - lvl);
                draw_wood_text_left(r, 68 + r.text_width(b.name, 1) + 8, top, pips, '#ffd166', 1);
                for (var li = 0; li < nlines; li++) {
                    draw_wood_text_left(r, 68, top + 13 + li * 10, lines[li], '#f2ead8', 1);
                }
                var w = widget_by_action('buy_' + b.id);
                if (w) { r.draw_button(w); }
            })(BUYABLES[i], 98 + i * 51, 100 + i);
        }
        var back = widget_by_action('back');
        if (back) { r.draw_button(back); }
    }

    function draw_settings(r) {
        r.draw_text_sh(272, 44, 'RÉGLAGES', '#ffffff', 3, '#2f6ea8');
        r.draw_panel(92, 88, 360, 130);
        var rows = [
            { action: 'toggle_sound', label: 'SON', on: save.settings.sound, y: 117 },
            { action: 'toggle_music', label: 'MUSIQUE', on: save.settings.music, y: 165 }
        ];
        rows.forEach(function(row) {
            var w = widget_by_action(row.action);
            r.draw_checkbox(136, row.y, row.on);
            r.draw_text_left(160, row.y - 1, row.label, '#3a2f26', 2);
            if (w && w.focused) {
                r.ctx.strokeStyle = '#ffd166';
                r.ctx.lineWidth = 2;
                r.ctx.strokeRect(128, row.y - 8, 190, 30);
                r.ctx.strokeStyle = '#ffffff';
                r.ctx.lineWidth = 1;
                r.ctx.strokeRect(126, row.y - 10, 194, 34);
            }
        });
        var back = widget_by_action('back');
        if (back) { r.draw_button(back); }
    }

    function draw_help(r) {
        r.draw_panel(24, 32, 496, 300);
        r.draw_text(272, 44, 'RÈGLES', '#3a2f26', 3);
        for (var i = 0; i < HELP_LINES.length; i++) {
            if (HELP_LINES[i]) { r.draw_text_left(40, 84 + i * 11, HELP_LINES[i], '#3a2f26', 1); }
        }
        var back = widget_by_action('back');
        if (back) { r.draw_button(back); }
    }

    function draw_modal(r) {
        r.dim(0.55);
        r.draw_panel(modal.x, modal.y, modal.w, modal.h);
        r.draw_text_sh(272, modal.y + 10, modal.title, '#3a2f26', 2);
        modal.lines.forEach(function(ln) {
            if (ln.stars !== undefined) { draw_stars(r, 272, ln.y, ln.stars, 32); }
            else { r.draw_text(272, ln.y, ln.text, ln.color, ln.scale); }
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

    /* ---------- main loop ---------- */

    function tick_once(ts) {
        var dt = last_ts < 0 ? 0 : Math.min(ts - last_ts, 100);
        last_ts = ts;
        if (run && screen === 'game') {
            // the run only advances on the game screen (never in a menu behind)
            var tick_evs = tick_timer(run, dt / 1000);
            if (tick_evs.length) {
                renderer.apply_events(tick_evs);
                if (tick_evs.some(function(e) { return e.kind === 'auto_launch'; })) {
                    announce('Temps écoulé — Toudou se met à courir !');
                }
            }
        }
        renderer.frame(ts);
        on_state_change();
        // delayed win modal: opens once the delay has elapsed, unless the player
        // already left the won run (restart, other screen) or a modal is open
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

    /* ---------- boot ---------- */

    // Header logo (site chrome): slice the toudou-idle frame out of the ONE
    // pack-time atlas the renderer just decoded — no second Image decode and
    // no separate atlas load path (thermos review). No-op on pages without
    // .header-logo imgs or when the atlas failed to decode.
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
            // keep the sr-only board mirror in sync mid-run (toggle flips, eaten arrows, vegetable)
            if (kind === 'toggle' || kind === 'move' || kind === 'auto_launch') { update_mirror(); }
        };

        els.canvas.addEventListener('pointerdown', on_pointer);
        els.canvas.addEventListener('pointermove', on_pointer_move);
        els.canvas.addEventListener('pointerleave', on_pointer_leave);
        els.canvas.addEventListener('contextmenu', on_context);
        document.addEventListener('keydown', on_key);
        document.addEventListener('pointerdown', function() { AGAUDIO.unlock(); });

        renderer.load(function() {
            slice_header_logo();
            show_screen('intro');
            // Attempt title autoplay when enabled; pointer/key retry if suspended.
            if (save.settings.music) { AGAUDIO.unlock(); }
            requestAnimationFrame(loop);
        });

        // debug hook for the test-ui.html harness (only with #debug in the URL) —
        // drives canvas hits / keyboard / screen nav instead of DOM clicks.
        // Client-side only: it exposes just the player's own local game state.
        if (/[#&]debug/.test(location.hash || '')) {
            window.__AG = {
                place_at: function(x, y, dir) { selected = { type: 'arrow', dir: dir !== undefined ? dir : 1 }; try_place(x, y); },
                katana_at: function(x, y) { selected = { type: 'katana' }; try_place(x, y); },
                launch_run: do_launch,
                frame: tick_once,
                start_level: start_level,
                // framebuffer coords -> the real pointer path
                tap: function(fx, fy) {
                    var r = els.canvas.getBoundingClientRect();
                    on_pointer({
                        button: 0,
                        clientX: r.left + fx * r.width / RENDER_W,
                        clientY: r.top + fy * r.height / RENDER_H
                    });
                },
                tap_action: function(action) {
                    var w = widget_by_action(action);
                    if (!w || w.disabled) { return false; }
                    window.__AG.tap(w.x + w.w / 2, w.y + w.h / 2);
                    return true;
                },
                key: function(k, opts) { on_key({ key: k, repeat: !!(opts && opts.repeat), preventDefault: function() {} }); },
                move: function(fx, fy) { // framebuffer coords -> the real pointermove path (hover)
                    var r = els.canvas.getBoundingClientRect();
                    on_pointer_move({
                        clientX: r.left + fx * r.width / RENDER_W,
                        clientY: r.top + fy * r.height / RENDER_H
                    });
                },
                pick_fb: function(fx, fy) {
                    var r = els.canvas.getBoundingClientRect();
                    return pick(r.left + fx * r.width / RENDER_W, r.top + fy * r.height / RENDER_H);
                },
                widgets: function() {
                    return current_list().map(function(w) {
                        return { action: w.action, x: w.x, y: w.y, w: w.w, h: w.h, disabled: !!w.disabled, label: w.label || '' };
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
                        modal_title: modal ? modal.title : '',
                        modal_hidden: !modal,
                        focus: focus_action,
                        hover: hover_action,
                        // M11: Toudou animator state for the test-ui harness
                        toudou_anim: renderer ? renderer.toudou.anim : null,
                        toudou_poof: !!(renderer && renderer.toudou.poof),
                        // M12 slice 12: title-screen state for the test-ui harness
                        intro_stroll: !!(renderer && renderer.introToudou),
                        intro_phaseT: renderer && renderer.introToudou ? renderer.introToudou.phaseT : null,
                        menu_glints: renderer ? renderer.waterGlints.length : -1,
                        // M12 slice 13: roaming butterfly state for the test-ui harness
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
