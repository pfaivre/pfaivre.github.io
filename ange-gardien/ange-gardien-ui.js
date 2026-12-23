
(function() {
    if (typeof document === 'undefined') { return; }

    var els = {};
    var renderer = null;
    var save = null;
    var tier = 0;
    var map = null;
    var run = null;
    var selected = { type: 'arrow', dir: 1 };
    var last_ts = -1;
    var prev_state = 'placing';
    var screen = 'intro';
    var widgets = [];
    var focus_action = null;
    var hover_action = null;
    var last_pointer = null;
    var pressed_action = null;
    var pressed_at = 0;
    var modal = null;
    var win_pending = null;
    var scroll_offsets = { levels: 0, shop: 0, settings: 0, help: 0 };
    var scroll_targets = { levels: 0, shop: 0, settings: 0, help: 0 };
    var is_scrolling = false;
    var scroll_start_offset = 0;
    var scroll_snap_back = false;
    var fling_velocity = 0;
    var drag_velocity = 0;
    var drag_last_y = 0;
    var drag_last_t = 0;
    var SCROLL_LERP = 0.25;
    var SCROLL_EPSILON = 0.5;
    var RUBBER_BAND_FACTOR = 0.35;
    var FLING_MIN_VELOCITY = 0.3;
    var FLING_STOP_VELOCITY = 0.02;
    var FLING_DECAY = 0.95;
    var DRAG_VELOCITY_WINDOW_MS = 100;
    var pan_vel_x = 0;
    var pan_vel_y = 0;
    var pan_last_x = 0;
    var pan_last_y = 0;
    var pan_last_t = 0;
    var pan_fling_vx = 0;
    var pan_fling_vy = 0;
    var pan_snap_back = false;
    var pan_start_cam_x = 0;
    var pan_start_cam_y = 0;
    var layout_cache_key = null;
    var layout_cache = null;
    var help_return = 'levels';

    var WIN_MODAL_DELAY_MS = 1200;
    var PAN_THRESHOLD_PX = 8;
    var pointer_down = false;
    var pointer_start_x = 0;
    var pointer_start_y = 0;
    var is_panning = false;

    var DIR_LABEL = ['haut', 'droite', 'bas', 'gauche'];
    var LOST_LABEL = {
        mur: 'Toudou a heurté un mur !',
        mine: 'Toudou a fait exploser une mine !',
        sortie: 'Toudou est sorti du plateau !',
        boucle: 'Toudou tourne en rond !',
        stop: 'Course arrêtée !',
        temps: 'Temps écoulé !'
    };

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
    function ui_s() { return renderer.uiLayout.scale; }
    function ux(n) { return Math.round(n * renderer.uiLayout.scale); }
    function ts(n) { return Math.max(1, Math.round(n * renderer.uiLayout.scale)); }
    function vw() { return renderer.viewW; }
    function vh() { return renderer.viewH; }
    function current_layout() {
        var status = screen === 'shop' && els.status ? els.status.textContent : '';
        var key = [screen, vw(), vh(), ui_s(), status].join('|');
        if (key === layout_cache_key) { return layout_cache; }
        var w = vw(), h = vh(), s = ui_s();
        if (screen === 'levels') { layout_cache = AGLayout.levels(w, h, s, LEVELS.length); }
        else if (screen === 'game') { layout_cache = renderer.hudLayout || AGLayout.game(w, h, s); }
        else if (screen === 'shop') { layout_cache = AGLayout.shop(w, h, s, BUYABLES, status, wrap_text); }
        else if (screen === 'settings') { layout_cache = AGLayout.settings(w, h, s); }
        else if (screen === 'help') { layout_cache = AGLayout.help(w, h, s, HELP_LINES, wrap_text); }
        else { layout_cache = null; }
        layout_cache_key = key;
        return layout_cache;
    }
    function scroll_offset() { return scroll_offsets[screen] || 0; }
    function scroll_target() { return scroll_targets[screen] || 0; }
    function set_scroll_target(name, offset, immediate) {
        if (scroll_targets[name] === undefined) { return; }
        fling_velocity = 0;
        var layout = current_layout();
        var clamped = layout ? AGLayout.clamp_offset(layout, offset) : offset;
        scroll_targets[name] = clamped;
        if (immediate || (renderer && renderer.reduced)) {
            scroll_offsets[name] = clamped;
        }
    }
    function event_time(e) {
        return e && typeof e.timeStamp === 'number' && e.timeStamp > 0 ? e.timeStamp : Date.now();
    }
    function animate_fling(dt) {
        if (fling_velocity === 0) { return; }
        if (renderer && renderer.reduced) { fling_velocity = 0; return; }
        var layout = current_layout();
        if (!layout || layout.maxScroll === undefined || scroll_targets[screen] === undefined) {
            fling_velocity = 0;
            return;
        }
        var next = (scroll_offsets[screen] || 0) + fling_velocity * dt;
        var clamped = AGLayout.clamp_offset(layout, next);
        scroll_offsets[screen] = clamped;
        scroll_targets[screen] = clamped;
        if (clamped !== next) { fling_velocity = 0; return; }
        fling_velocity *= Math.pow(FLING_DECAY, dt / 16.667);
        if (Math.abs(fling_velocity) < FLING_STOP_VELOCITY) { fling_velocity = 0; }
    }
    function animate_scroll(dt) {
        if (renderer && renderer.reduced) {
            for (var k in scroll_targets) { scroll_offsets[k] = scroll_targets[k]; }
            scroll_snap_back = false;
            return;
        }
        var name = screen;
        if (scroll_targets[name] === undefined) { return; }
        var current = scroll_offsets[name] || 0;
        var target = scroll_targets[name];
        var diff = target - current;
        if (Math.abs(diff) < SCROLL_EPSILON) {
            scroll_offsets[name] = target;
            scroll_snap_back = false;
            return;
        }
        var factor = 1 - Math.pow(1 - SCROLL_LERP, dt / 16.667);
        scroll_offsets[name] = current + diff * factor;
    }
    function end_scroll_drag(e, allow_fling) {
        if (!is_scrolling) { return; }
        is_scrolling = false;
        els.canvas.style.cursor = '';
        var v = 0;
        if (allow_fling && !(renderer && renderer.reduced) &&
            event_time(e) - drag_last_t <= DRAG_VELOCITY_WINDOW_MS) {
            v = -drag_velocity;
        }
        drag_velocity = 0;
        var layout = current_layout();
        if (!layout || layout.maxScroll === undefined) { return; }
        var current = scroll_offset();
        var clamped = AGLayout.clamp_offset(layout, current);
        if (clamped !== current) {
            scroll_snap_back = true;
            scroll_targets[screen] = clamped;
            fling_velocity = 0;
        } else if (Math.abs(v) >= FLING_MIN_VELOCITY && layout.maxScroll > 0) {
            fling_velocity = v;
            scroll_targets[screen] = current;
        } else {
            scroll_targets[screen] = clamped;
        }
    }
    function end_pan_drag(e, allow_fling) {
        if (!is_panning) { return; }
        is_panning = false;
        els.canvas.style.cursor = '';
        var camera = renderer.camera;
        var b = renderer.camera_bounds();
        var fx = 0, fy = 0;
        if (allow_fling && !renderer.reduced &&
            event_time(e) - pan_last_t <= DRAG_VELOCITY_WINDOW_MS) {
            fx = -pan_vel_x;
            fy = -pan_vel_y;
        }
        pan_vel_x = pan_vel_y = 0;
        var clampedX = Math.max(b.minX, Math.min(b.maxX, camera.x));
        var clampedY = Math.max(b.minY, Math.min(b.maxY, camera.y));
        if (clampedX !== camera.x || clampedY !== camera.y) {
            pan_fling_vx = pan_fling_vy = 0;
            if (renderer.reduced) {
                camera.free = false;
                renderer.clamp_camera();
            } else {
                // overscrolled: the camera's own lerp animates the snap back
                pan_snap_back = true;
                camera.targetX = clampedX;
                camera.targetY = clampedY;
            }
        } else if (camera.mode === 'manual' &&
                (Math.abs(fx) >= FLING_MIN_VELOCITY || Math.abs(fy) >= FLING_MIN_VELOCITY)) {
            pan_fling_vx = fx;
            pan_fling_vy = fy;
            camera.targetX = camera.x;
            camera.targetY = camera.y;
            camera.free = false;
        } else {
            pan_fling_vx = pan_fling_vy = 0;
            camera.free = false;
            renderer.clamp_camera();
        }
    }
    function animate_pan_fling(dt) {
        if (pan_fling_vx === 0 && pan_fling_vy === 0) { return; }
        var camera = renderer.camera;
        if (renderer.reduced || screen !== 'game' || camera.mode !== 'manual') {
            pan_fling_vx = pan_fling_vy = 0;
            camera.free = false;
            return;
        }
        var b = renderer.camera_bounds();
        var nx = camera.x + pan_fling_vx / renderer.zoom * dt;
        var ny = camera.y + pan_fling_vy / renderer.zoom * dt;
        var cx = Math.max(b.minX, Math.min(b.maxX, nx));
        var cy = Math.max(b.minY, Math.min(b.maxY, ny));
        camera.x = camera.targetX = cx;
        camera.y = camera.targetY = cy;
        if (cx !== nx) { pan_fling_vx = 0; }
        if (cy !== ny) { pan_fling_vy = 0; }
        var decay = Math.pow(FLING_DECAY, dt / 16.667);
        pan_fling_vx *= decay;
        pan_fling_vy *= decay;
        if (Math.abs(pan_fling_vx) < FLING_STOP_VELOCITY) { pan_fling_vx = 0; }
        if (Math.abs(pan_fling_vy) < FLING_STOP_VELOCITY) { pan_fling_vy = 0; }
    }
    function animate_pan_snap_back() {
        if (!pan_snap_back) { return; }
        var camera = renderer.camera;
        if (renderer.reduced || screen !== 'game' || camera.mode !== 'manual') {
            pan_snap_back = false;
            camera.free = false;
            renderer.clamp_camera();
            return;
        }
        if (Math.abs(camera.targetX - camera.x) < 0.5 &&
            Math.abs(camera.targetY - camera.y) < 0.5) {
            camera.x = camera.targetX;
            camera.y = camera.targetY;
            pan_snap_back = false;
            camera.free = false;
            renderer.clamp_camera();
        }
    }
    function clamp_current_scroll() {
        var layout = current_layout();
        if (!layout || layout.maxScroll === undefined) { return 0; }
        if (is_scrolling || scroll_snap_back) { return scroll_offset(); }
        var offset = AGLayout.clamp_offset(layout, scroll_offset());
        scroll_offsets[screen] = offset;
        scroll_targets[screen] = AGLayout.clamp_offset(layout, scroll_target());
        return offset;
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
        return base_widget(w);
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
            settings: { sound: true, music: true }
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


    function show_screen(name) {
        if (screen === 'game' && name !== 'game') {
            // leaving a level: the run's last status message must not leak into
            // other screens (the boutique draws it) — reset it
            els.status.textContent = '';
        }
        screen = name;
        modal = null;
        if (scroll_offsets[name] !== undefined) {
            scroll_offsets[name] = 0;
            scroll_targets[name] = 0;
        }
        is_scrolling = false;
        scroll_snap_back = false;
        fling_velocity = 0;
        drag_velocity = 0;
        is_panning = false;
        pan_snap_back = false;
        pan_fling_vx = pan_fling_vy = 0;
        pan_vel_x = pan_vel_y = 0;
        renderer.camera.free = false;
        els.canvas.style.cursor = '';
        layout_cache_key = null;
        renderer.screen_name = name;
        renderer.menu_bg = (name !== 'game');
        renderer.compute_ui_layout();
        renderer.clamp_camera();
        renderer.build_bg();
        focus_action = null;
        AGAUDIO.set_level(name === 'game');
    }

    function esc_back() {
        if (screen === 'levels') { show_screen('intro'); }
        else if (screen === 'help') { show_screen(help_return); }
        else if (screen !== 'intro') { show_screen('levels'); }
    }


    function wrap_text(text, max_w) {
        var words = String(text).toUpperCase().split(/\s+/);
        var lines = [], cur = '';
        var scale = ts(1);
        for (var i = 0; i < words.length; i++) {
            var t = cur ? cur + ' ' + words[i] : words[i];
            if (!cur || renderer.text_width(t, scale) <= max_w) { cur = t; }
            else { lines.push(cur); cur = words[i]; }
        }
        if (cur) { lines.push(cur); }
        return lines;
    }

    function open_modal(m) {
        modal = m;
        var W = vw(), H = vh(), s = ui_s();
        var mw = Math.min(ux(380), W - ux(24));
        modal.w = mw;
        modal.x = Math.round((W - mw) / 2);
        modal.lines = [];
        if (m.stars) { modal.lines.push({ stars: m.stars, h: ux(36) }); }
        if (m.text) {
            wrap_text(m.text, mw - ux(40)).forEach(function(ln) {
                modal.lines.push({ text: ln, color: '#3a2f26', scale: 1, h: ux(11) });
            });
        }
        if (m.extra) {
            m.extra.forEach(function(ln) { modal.lines.push(ln); });
        }
        var h = ux(14 + 20 + 6);
        modal.lines.forEach(function(ln) { h += ln.h + ux(2); });
        h += ux(8 + 32 + 12);
        modal.h = Math.min(h, H - ux(40));
        modal.y = Math.max(ux(20), Math.round((H - modal.h) / 2));
        var bw = Math.min(ux(150), Math.round((mw - ux(24)) / modal.buttons.length) - ux(8));
        var bh = ux(32), gap = ux(12);
        var total = modal.buttons.length * bw + (modal.buttons.length - 1) * gap;
        var x0 = Math.round((W - total) / 2);
        modal.widgets = modal.buttons.map(function(b, i) {
            return {
                action: 'modal_' + i, x: x0 + i * (bw + gap), y: modal.y + modal.h - ux(46),
                w: bw, h: bh, label: b.label, accent: !!b.accent
            };
        });
        var ly = modal.y + ux(38);
        modal.lines.forEach(function(ln) { ln.y = ly; ly += ln.h + ux(2); });
        focus_action = modal.buttons.length ? 'modal_0' : null;
    }

    function activate_modal_button(i) {
        if (!modal) { return; }
        var b = modal.buttons[i];
        AGAUDIO.click();
        modal = null;
        if (b && b.fn) { b.fn(); }
    }


    function base_widget(w) {
        w.focused = (w.action === focus_action && !w.disabled);
        w.hover = (w.action === hover_action && !w.disabled);
        w.pressed = (w.action === pressed_action && renderer && renderer.elapsed - pressed_at < 150);
        return w;
    }

    function build_widgets() {
        widgets = [];
        var layout = current_layout();
        var offset = clamp_current_scroll();
        var i, n;

        if (screen === 'intro') {
            var ibox = renderer.introBox || renderer.compute_intro_box();
            var bw = ux(160), bh = ux(40);
            widgets.push(base_widget({ action: 'jouer',
                x: ibox.x + Math.round((ibox.w - bw) / 2),
                y: ibox.y + Math.round(ibox.h * 0.66),
                w: bw, h: bh, label: 'JOUER', accent: true, text_scale: 2 }));
        } else if (screen === 'levels') {
            for (n = 1; n <= LEVELS.length; n++) {
                widgets.push(make_widget('level_' + n, layout.cells[n - 1], offset, {
                    disabled: n > save.unlocked_level, data: { n: n }
                }));
            }
            widgets.push(make_widget('settings', layout.settings, 0, { label: 'RÉGLAGES' }));
            widgets.push(make_widget('shop', layout.shop, 0, { label: 'BOUTIQUE' }));
        } else if (screen === 'game' && run) {
            for (i = 0; i < 5; i++) {
                var dis = run.state !== 'placing' ||
                    (i === 4 ? run.katana_stock <= 0 : run.stock[i] + run.stock_wild <= 0);
                widgets.push(make_widget('tool_' + i, layout.tools[i], 0, {
                    disabled: dis, data: { slot: i }
                }));
            }
            widgets.push(make_widget('launch_stop', layout.launch, 0, {
                label: run.state === 'running' ? 'STOP' : 'LANCER', accent: true,
                disabled: run.state !== 'running' && run.state !== 'placing'
            }));
            widgets.push(make_widget('levels', layout.levels, 0, { label: 'NIVEAUX' }));
            widgets.push(make_widget('timer', layout.timer, 0, { disabled: true }));
        } else if (screen === 'shop') {
            widgets.push(make_widget('back', layout.back, 0, { label: 'RETOUR' }));
            layout.rows.forEach(function(row) {
                var b = row.item;
                var lvl = option_level(save.options[b.id]);
                var maxed = lvl >= b.max;
                var price = maxed ? null : b.prices[lvl];
                var r = { x: row.buttonX, y: row.y + row.buttonY, w: row.buttonW, h: row.buttonH };
                widgets.push(make_widget('buy_' + b.id, r, offset, {
                    label: maxed ? 'POSSÉDÉ' : String(price),
                    icon: maxed ? null : 'coin-1',
                    disabled: maxed || save.coin_wallet < price
                }));
            });
        } else if (screen === 'settings') {
            layout.rows.forEach(function(row) {
                widgets.push(make_widget(row.action, row.rect, offset));
            });
            widgets.push(make_widget('rules', layout.rules, offset, { label: 'RÈGLES' }));
            widgets.push(make_widget('reset', layout.reset, offset, { label: 'RÉINIT.' }));
            widgets.push(make_widget('back', layout.back, 0, { label: 'RETOUR' }));
        } else if (screen === 'help') {
            widgets.push(make_widget('back', layout.back, 0, { label: 'RETOUR' }));
        }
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

    function move_focus(dir) {
        var list = current_list().filter(function(w) { return !w.disabled; });
        if (!list.length) { return; }
        var idx = -1;
        for (var i = 0; i < list.length; i++) { if (list[i].action === focus_action) { idx = i; break; } }
        idx = (idx + dir + list.length) % list.length;
        focus_action = list[idx].action;
        if (scrollable_widget(list[idx])) {
            var layout = current_layout();
            var offset = AGLayout.reveal(layout, scroll_target(), list[idx]);
            if (offset !== scroll_target()) {
                set_scroll_target(screen, offset, false);
                build_widgets();
            }
        }
    }

    function activate_focused() {
        if (focus_action) { activate(focus_action); }
    }


    function fb_coords(clientX, clientY) {
        var r = els.canvas.getBoundingClientRect();
        return { x: clientX - r.left, y: clientY - r.top };
    }

    function pick(clientX, clientY) {
        var p = fb_coords(clientX, clientY);
        var list = current_list();
        for (var i = 0; i < list.length; i++) {
            var w = list[i];
            if (w.disabled) { continue; }
            if (scrollable_widget(w)) {
                var layout = current_layout();
                if (p.y < layout.viewportTop || p.y >= layout.viewportTop + layout.viewportH) { continue; }
            }
            if (p.x >= w.x && p.x < w.x + w.w && p.y >= w.y && p.y < w.y + w.h) {
                return { type: 'ui', action: w.action, widget: w };
            }
        }
        if (!modal && screen === 'game' && run) {
            var wy = renderer.uiLayout.worldY;
            var wh = renderer.uiLayout.worldH;
            if (p.y < wy || p.y >= wy + wh) { return null; }
            var c = renderer.pick(clientX, clientY);
            if (c) { return { type: 'cell', x: c.x, y: c.y }; }
        }
        return null;
    }

    function on_pointer_down(e) {
        if (e.button === 2) { return; }
        AGAUDIO.unlock();
        pointer_down = true;
        is_panning = false;
        fling_velocity = 0;
        pan_fling_vx = pan_fling_vy = 0;
        pointer_start_x = e.clientX;
        pointer_start_y = e.clientY;
        els.canvas.setPointerCapture(e.pointerId);
    }

    function on_pointer_move(e) {
        last_pointer = { clientX: e.clientX, clientY: e.clientY };

        if (pointer_down && screen === 'game') {
            var totalDx = e.clientX - pointer_start_x;
            var totalDy = e.clientY - pointer_start_y;
            if (!is_panning && (totalDx * totalDx + totalDy * totalDy) > PAN_THRESHOLD_PX * PAN_THRESHOLD_PX) {
                is_panning = true;
                renderer.camera.mode = 'manual';
                renderer.camera.free = true;
                pan_snap_back = false;
                pan_fling_vx = pan_fling_vy = 0;
                pan_vel_x = pan_vel_y = 0;
                pan_start_cam_x = renderer.camera.x;
                pan_start_cam_y = renderer.camera.y;
                pan_last_x = e.clientX;
                pan_last_y = e.clientY;
                pan_last_t = event_time(e);
                hover_action = null;
                renderer.hover_cell = null;
            }
            if (is_panning) {
                var b = renderer.camera_bounds();
                var rawX = pan_start_cam_x - totalDx / renderer.zoom;
                var rawY = pan_start_cam_y - totalDy / renderer.zoom;
                renderer.camera.x = renderer.camera.targetX = b.minX +
                    AGLayout.rubber_band(rawX - b.minX, b.maxX - b.minX, RUBBER_BAND_FACTOR);
                renderer.camera.y = renderer.camera.targetY = b.minY +
                    AGLayout.rubber_band(rawY - b.minY, b.maxY - b.minY, RUBBER_BAND_FACTOR);
                var panNow = event_time(e);
                var panDt = panNow - pan_last_t;
                if (panDt > 0) {
                    pan_vel_x = pan_vel_x * 0.6 + ((e.clientX - pan_last_x) / panDt) * 0.4;
                    pan_vel_y = pan_vel_y * 0.6 + ((e.clientY - pan_last_y) / panDt) * 0.4;
                }
                pan_last_x = e.clientX;
                pan_last_y = e.clientY;
                pan_last_t = panNow;
                els.canvas.style.cursor = 'grabbing';
                return;
            }
        }

        if (pointer_down && !modal) {
            var layout = current_layout();
            if (layout && layout.viewportH !== undefined && layout.viewportH > 0) {
                var sTotalDy = e.clientY - pointer_start_y;
                if (!is_scrolling && Math.abs(sTotalDy) > PAN_THRESHOLD_PX) {
                    var fp = fb_coords(pointer_start_x, pointer_start_y);
                    if (fp.y >= layout.viewportTop && fp.y < layout.viewportTop + layout.viewportH) {
                        is_scrolling = true;
                        scroll_start_offset = scroll_offset();
                        scroll_targets[screen] = scroll_start_offset;
                        scroll_snap_back = false;
                        fling_velocity = 0;
                        drag_velocity = 0;
                        drag_last_y = e.clientY;
                        drag_last_t = event_time(e);
                        hover_action = null;
                    }
                }
                if (is_scrolling) {
                    var newOffset = AGLayout.rubber_band(scroll_start_offset - sTotalDy,
                        layout.maxScroll || 0, RUBBER_BAND_FACTOR);
                    scroll_offsets[screen] = newOffset;
                    scroll_targets[screen] = newOffset;
                    var now = event_time(e);
                    var dtms = now - drag_last_t;
                    if (dtms > 0) {
                        var inst = (e.clientY - drag_last_y) / dtms;
                        drag_velocity = drag_velocity * 0.6 + inst * 0.4;
                    }
                    drag_last_y = e.clientY;
                    drag_last_t = now;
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
        if (is_panning) {
            end_pan_drag(e, true);
            return;
        }
        if (is_scrolling) {
            end_scroll_drag(e, true);
            return;
        }
        var p = pick(e.clientX, e.clientY);
        if (!p) { return; }
        if (p.type === 'cell') { try_place(p.x, p.y); return; }
        pressed_action = p.action;
        pressed_at = renderer.elapsed;
        activate(p.action);
    }

    function on_pointer_leave() {
        pointer_down = false;
        end_pan_drag(null, false);
        end_scroll_drag(null, false);
        hover_action = null;
        renderer.hover_cell = null;
        last_pointer = null;
        els.canvas.style.cursor = '';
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
        if (modal || screen === 'game' || screen === 'intro') { return; }
        var layout = current_layout();
        if (!layout || layout.maxScroll === undefined || layout.maxScroll <= 0) { return; }
        var fp = fb_coords(e.clientX, e.clientY);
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
        AGAUDIO.unlock();
        var k = e.key;
        if (k === 'm' || k === 'M') { toggle_sound(); e.preventDefault(); return; }
        if (modal) {
            if (k === 'Escape') { modal = null; e.preventDefault(); return; }
            if (k === 'Tab' || k === 'ArrowRight' || k === 'ArrowDown') { move_focus(e.shiftKey ? -1 : 1); e.preventDefault(); return; }
            if (k === 'ArrowLeft' || k === 'ArrowUp') { move_focus(-1); e.preventDefault(); return; }
            if (k === 'Enter' || k === ' ') { activate_focused(); e.preventDefault(); return; }
            return;
        }
        if (screen === 'help' && (k === 'ArrowUp' || k === 'ArrowDown' ||
            k === 'PageUp' || k === 'PageDown' || k === 'Home' || k === 'End')) {
            var helpLayout = current_layout();
            var helpOffset = scroll_target();
            if (k === 'Home') { helpOffset = 0; }
            else if (k === 'End') { helpOffset = helpLayout.maxScroll; }
            else {
                var helpDirection = (k === 'ArrowDown' || k === 'PageDown') ? 1 : -1;
                var helpAmount = (k === 'PageUp' || k === 'PageDown') ? helpLayout.viewportH : ux(44);
                helpOffset += helpDirection * helpAmount;
            }
            set_scroll_target('help', helpOffset, false);
            build_widgets();
            e.preventDefault();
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
        if (action === 'rules') { AGAUDIO.click(); help_return = screen; show_screen('help'); return; }
        if (action === 'settings') { AGAUDIO.click(); show_screen('settings'); return; }
        if (action === 'shop') { AGAUDIO.click(); show_screen('shop'); return; }
        if (action === 'back') {
            AGAUDIO.click();
            show_screen(screen === 'help' ? help_return : 'levels');
            return;
        }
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


    function start_level(t) {
        tier = t;
        show_screen('game');
        new_attempt(seed_from_hash());
    }

    function new_attempt(seed) {
        var vegId = save.vegetable_levels[String(tier + 1)] || null;
        if (vegId && save.vegetables.indexOf(vegId) >= 0) { vegId = null; }
        map = generate_map(tier, seed, vegId);
        run = new_run(map, save.options);
        prev_state = 'placing';
        renderer.set_map(map, run);
        modal = null;
        announce('Niveau ' + (tier + 1) + ' — placez vos flèches, puis lancez Toudou (espace).');
        update_mirror();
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
            announce((LOST_LABEL[run.reason] || 'Perdu !') + ' Toudou revient au départ — vous pouvez retenter.');
        }
        update_mirror();
    }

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


    function draw_stars(r, cx, y, n, size) {
        var gap = Math.max(1, Math.round(size / 8));
        var total = 3 * size + 2 * gap;
        var x0 = Math.round(cx - total / 2);
        for (var i = 0; i < 3; i++) {
            var name = i < n ? 'ui-star' : 'ui-star-off';
            var x = x0 + i * (size + gap);
            r.sprite(name, x, y, size, size);
        }
    }

    var WOOD_TEXT_SHADOW = { color: '#2e2118', blur: 1, opacity: 0.65 };
    function draw_wood_text(r, cx, y, text, color, scale) {
        r.draw_text_sh(cx, y, text, color, ts(scale), WOOD_TEXT_SHADOW.color,
            WOOD_TEXT_SHADOW.blur, WOOD_TEXT_SHADOW.opacity);
    }
    function draw_wood_text_left(r, x, y, text, color, scale) {
        r.draw_text_left_sh(x, y, text, color, ts(scale), WOOD_TEXT_SHADOW.color,
            WOOD_TEXT_SHADOW.blur, WOOD_TEXT_SHADOW.opacity);
    }

    var INTRO_TEXT_SHADOW = { color: '#000000', opacity: 0.7 };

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

    function fit_intro_scale(r, text, maxW, desired) {
        var w = r.text_width(text, desired);
        if (w <= maxW) { return desired; }
        return Math.max(1, Math.floor(desired * maxW / w));
    }

    function draw_intro(r) {
        var box = r.introBox || r.compute_intro_box();
        var cx = box.x + Math.round(box.w / 2);
        var maxTextW = box.w - ux(24);
        var title = 'ANGE GARDIEN';
        var titleScale = fit_intro_scale(r, title, maxTextW, ts(4));
        r.draw_text_sh(cx, box.y + ux(20), title, '#ffffff', titleScale,
            INTRO_TEXT_SHADOW.color, 3, INTRO_TEXT_SHADOW.opacity);
        var w = widget_by_action('jouer');
        if (w) { r.draw_button(w); }
        var footer = 'HOMMAGE NON OFFICIEL AU JEU ANGE GARDIEN DE PRIZEE';
        var footerScale = fit_intro_scale(r, footer, maxTextW, ts(1));
        r.draw_text_sh(cx, box.y + box.h - ux(18), footer, '#eaf6ff', footerScale,
            INTRO_TEXT_SHADOW.color, 1, INTRO_TEXT_SHADOW.opacity);
    }

    function draw_scroll_fade(r, x, y, w, h, fadeTop, fadeBottom) {
        var ctx = r.ctx;
        if (!ctx.createLinearGradient || !ctx.fillRect) { return; }
        var fadeH = Math.min(ux(20), Math.round(h / 3));
        if (fadeTop) {
            var g = ctx.createLinearGradient(0, y, 0, y + fadeH);
            g.addColorStop(0, 'rgba(0, 0, 0, 0.35)');
            g.addColorStop(1, 'rgba(0, 0, 0, 0)');
            ctx.fillStyle = g;
            ctx.fillRect(x, y, w, fadeH);
        }
        if (fadeBottom) {
            var g2 = ctx.createLinearGradient(0, y + h - fadeH, 0, y + h);
            g2.addColorStop(0, 'rgba(0, 0, 0, 0)');
            g2.addColorStop(1, 'rgba(0, 0, 0, 0.35)');
            ctx.fillStyle = g2;
            ctx.fillRect(x, y + h - fadeH, w, fadeH);
        }
    }

    function clip_scroll(r, layout) {
        var ctx = r.ctx;
        if (!ctx.save || !ctx.beginPath || !ctx.rect || !ctx.clip) { return false; }
        ctx.save();
        ctx.beginPath();
        ctx.rect(0, layout.viewportTop, vw(), layout.viewportH);
        ctx.clip();
        return true;
    }
    function restore_scroll_clip(r, clipped) {
        if (clipped) { r.ctx.restore(); }
    }
    function draw_current_scroll_fade(r, layout) {
        var offset = scroll_offset();
        draw_scroll_fade(r, 0, layout.viewportTop, vw(), layout.viewportH,
            offset > 0, offset < layout.maxScroll);
    }

    function draw_levels(r) {
        var W = vw();
        var cx = Math.round(W / 2);
        var layout = current_layout();
        var narrow = layout.narrow;

        if (narrow) {
            r.draw_text_sh(cx, ux(8), 'NIVEAUX', '#ffffff', ts(2), '#000000', 2, 0.6);
            var jtxt2 = 'JACKPOTAGER : ' + save.vegetables.length + '/' + VEGETABLES.length;
            r.draw_text_sh(cx, ux(30), jtxt2, '#ffffff', ts(1), '#000000', 2, 0.6);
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
            r.draw_text_left_sh(ux(24), titleY, 'NIVEAUX', '#ffffff', ts(3), '#000000', 2, 0.6);
            var jtxt = 'JACKPOTAGER : ' + save.vegetables.length + '/' + VEGETABLES.length + ' LÉGUMES';
            var jw = r.text_width(jtxt, ts(1));
            var vegSize = ux(24);
            var vegGap = ux(4);
            var vegTotal = VEGETABLES.length * vegSize + (VEGETABLES.length - 1) * vegGap;
            var blockW = Math.max(jw, vegTotal);
            var blockX = W - ux(24) - blockW;
            r.draw_text_left_sh(blockX, titleY + ux(4), jtxt, '#ffffff', ts(1), '#000000', 2, 0.6);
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

        var clipped = clip_scroll(r, layout);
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
                draw_wood_text(r, w.x + w.w / 2, w.y + ux(6), String(n), '#9a94a0', 2);
                draw_stars(r, w.x + w.w / 2, w.y + ux(23), 0, ux(16));
            } else {
                draw_wood_text(r, w.x + w.w / 2, w.y + ux(6), String(n), '#fff6e2', 2);
                draw_stars(r, w.x + w.w / 2, w.y + ux(23), stars, ux(16));
                if (best) { draw_wood_text(r, w.x + w.w / 2, w.y + ux(43), String(best), '#f2ead8', 1); }
            }
        }
        restore_scroll_clip(r, clipped);
        draw_current_scroll_fade(r, layout);

        ['settings', 'shop'].forEach(function(a) {
            var w = widget_by_action(a);
            if (w) { r.draw_button(w); }
        });
    }

    function draw_game_chrome(r) {
        var layout = current_layout();
        var ctx = r.ctx;
        ctx.fillStyle = 'rgba(14, 26, 38, 0.68)';
        ctx.fillRect(0, layout.botY, vw(), layout.barH);
        ctx.fillStyle = 'rgba(255, 255, 255, 0.08)';
        ctx.fillRect(0, layout.botY, vw(), 1);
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
            r.draw_text_left_sh(sx + sz - ux(14), sy + sz - ux(12), badge, '#ffffff', ts(1), '#2e2118');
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
        r.draw_text_sh(tb.x + tb.w / 2, tb.y + ux(5), Math.ceil(run.time_left) + ' S', '#ffffff', ts(1), '#0f3350');
        if (r.elapsed < r.deck_flash && (((r.elapsed / 120) | 0) % 2 === 0)) {
            ctx.strokeStyle = '#ffd166';
            ctx.lineWidth = Math.max(1, ux(2));
            ctx.strokeRect(tb.x - ux(2), tb.y - ux(2), tb.w + ux(4), tb.h + ux(4));
        }
        if (run.stock_wild > 0) {
            var wx = layout.wild.x, wy = layout.wild.y;
            r.sprite('arrow-small', wx, wy, ux(20), ux(20));
            r.draw_text_left_sh(wx + ux(22), wy + ux(6), '+' + run.stock_wild, '#ffd166', ts(1), '#000000', 2, 0.6);
        }
        ['launch_stop', 'levels'].forEach(function(a) {
            var w = widget_by_action(a);
            if (w) { r.draw_button(w); }
        });
    }

    function draw_shop(r) {
        var W = vw();
        var cx = Math.round(W / 2);
        var layout = current_layout();
        var offset = clamp_current_scroll();

        if (layout.narrow) {
            r.draw_text_sh(cx, ux(12), 'BOUTIQUE', '#ffffff', ts(2), '#000000', 2, 0.6);
            var wtxt2 = 'PIÈCES : ' + save.coin_wallet;
            var tw2 = r.text_width(wtxt2, ts(1));
            var x02 = Math.round(cx - (ux(16) + ux(4) + tw2) / 2);
            r.sprite('coin-1', x02, ux(34), ux(16), ux(16));
            r.draw_text_left_sh(x02 + ux(20), ux(36), wtxt2, '#ffd166', ts(1), '#000000', 2, 0.6);
        } else {
            r.draw_text_sh(cx, ux(16), 'BOUTIQUE', '#ffffff', ts(3), '#000000', 2, 0.6);
            var wtxt = 'PIÈCES : ' + save.coin_wallet;
            var tw = r.text_width(wtxt, ts(1));
            var x0 = Math.round(cx - (ux(16) + ux(4) + tw) / 2);
            r.sprite('coin-1', x0, ux(44), ux(16), ux(16));
            r.draw_text_left_sh(x0 + ux(20), ux(46), wtxt, '#ffd166', ts(1), '#000000', 2, 0.6);
        }
        layout.statusRows.forEach(function(line) {
            r.draw_text_sh(cx, line.y, line.text, '#eaf6ff', ts(1), '#000000', 2, 0.6);
        });

        var clipped = clip_scroll(r, layout);
        layout.rows.forEach(function(row, rowIndex) {
            var b = row.item;
            var ry = row.y - offset;
            if (ry + row.h < layout.viewportTop || ry > layout.viewportTop + layout.viewportH) { return; }
            var lvl = option_level(save.options[b.id]);
            r.draw_wood_face(layout.cardX, ry, layout.cardW, row.h - ux(4), false, 100 + rowIndex);
            r.sprite(b.icon, row.iconX, ry + row.iconY, row.iconSize, row.iconSize);
            var nameY = ry + row.nameY;
            draw_wood_text_left(r, row.textX, nameY, b.name, '#fff6e2', 1);
            var pips = '●'.repeat(lvl) + '○'.repeat(b.max - lvl);
            draw_wood_text_left(r, row.textX, ry + row.pipsY, pips, '#ffd166', 1);
            row.lines.forEach(function(line, li) {
                draw_wood_text_left(r, row.textX, ry + row.descY + li * row.lineH, line, '#f2ead8', 1);
            });
            var w = widget_by_action('buy_' + b.id);
            if (w) { r.draw_button(w); }
        });
        restore_scroll_clip(r, clipped);
        draw_current_scroll_fade(r, layout);

        var back = widget_by_action('back');
        if (back) { r.draw_button(back); }
    }

    function draw_settings(r) {
        var cx = Math.round(vw() / 2);
        var layout = current_layout();
        var offset = clamp_current_scroll();
        var ctx = r.ctx;
        r.draw_text_sh(cx, ux(32), 'RÉGLAGES', '#ffffff', ts(3), '#000000', 2, 0.6);

        var clipped = clip_scroll(r, layout);
        var panel = layout.panel;
        r.draw_panel(panel.x, panel.y - offset, panel.w, panel.h);
        layout.rows.forEach(function(row) {
            var w = widget_by_action(row.action);
            var ry = row.rect.y - offset;
            var on = row.action === 'toggle_sound' ? save.settings.sound : save.settings.music;
            r.draw_checkbox(panel.x + ux(44), ry, on, ux(14));
            r.draw_text_left(panel.x + ux(68), ry - ux(1), row.label, '#3a2f26', ts(2));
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
        restore_scroll_clip(r, clipped);
        draw_current_scroll_fade(r, layout);

        var back = widget_by_action('back');
        if (back) { r.draw_button(back); }
    }

    function draw_help(r) {
        var layout = current_layout();
        var offset = clamp_current_scroll();
        var panel = layout.panel;
        r.draw_panel(panel.x, panel.y, panel.w, panel.h);
        r.draw_text(Math.round(vw() / 2), layout.titleY, 'RÈGLES', '#3a2f26', ts(3));

        var clipped = clip_scroll(r, layout);
        layout.lines.forEach(function(line) {
            if (line.text) {
                r.draw_text_left(layout.textX, line.y - offset, line.text, '#3a2f26', ts(1));
            }
        });
        restore_scroll_clip(r, clipped);
        draw_current_scroll_fade(r, layout);

        var back = widget_by_action('back');
        if (back) { r.draw_button(back); }
    }

    function draw_modal(r) {
        var W = vw();
        var cx = Math.round(W / 2);
        r.dim(0.55);
        r.draw_panel(modal.x, modal.y, modal.w, modal.h);
        r.draw_text_sh(cx, modal.y + ux(10), modal.title, '#3a2f26', ts(2), '#000000', 2, 0.35);
        modal.lines.forEach(function(ln) {
            if (ln.stars !== undefined) { draw_stars(r, cx, ln.y, ln.stars, ux(32)); }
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
        animate_fling(dt);
        animate_scroll(dt);
        animate_pan_fling(dt);
        animate_pan_snap_back();
        if (run && screen === 'game') {
            // the run only advances on the game screen (never in a menu behind)
            var tick_evs = tick_timer(run, dt / 1000);
            if (tick_evs.length) {
                renderer.apply_events(tick_evs);
                if (tick_evs.some(function(e) { return e.kind === 'auto_launch'; })) {
                    renderer.camera.mode = 'follow';
                    announce('Temps écoulé — Toudou se met à courir !');
                }
            }
        }
        renderer.frame(ts);
        on_state_change();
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
        els.canvas.addEventListener('contextmenu', on_context);
        els.canvas.addEventListener('wheel', on_wheel, { passive: false });
        document.addEventListener('keydown', on_key);
        document.addEventListener('pointerdown', function() { AGAUDIO.unlock(); });

        if (typeof ResizeObserver !== 'undefined') {
            var ro = new ResizeObserver(function() { renderer.resize(); });
            ro.observe(els.canvas);
        } else {
            window.addEventListener('resize', function() { renderer.resize(); });
        }

        renderer.load(function() {
            slice_header_logo();
            show_screen('intro');
            // Attempt title autoplay when enabled; pointer/key retry if suspended.
            if (save.settings.music) { AGAUDIO.unlock(); }
            requestAnimationFrame(loop);
        });

        if (/[#&]debug/.test(location.hash || '')) {
            window.__AG = {
                place_at: function(x, y, dir) { selected = { type: 'arrow', dir: dir !== undefined ? dir : 1 }; try_place(x, y); },
                katana_at: function(x, y) { selected = { type: 'katana' }; try_place(x, y); },
                launch_run: do_launch,
                frame: tick_once,
                start_level: start_level,
                tap: function(fx, fy) {
                    var r = els.canvas.getBoundingClientRect();
                    on_pointer_down({ button: 0, clientX: r.left + fx, clientY: r.top + fy, pointerId: 1 });
                    on_pointer_up({ button: 0, clientX: r.left + fx, clientY: r.top + fy, pointerId: 1 });
                },
                tap_world: function(wx, wy) {
                    var r = els.canvas.getBoundingClientRect();
                    var sx = (wx - renderer.camera.x) * renderer.zoom;
                    var sy = (wy - renderer.camera.y) * renderer.zoom + renderer.uiLayout.worldY;
                    on_pointer_down({ button: 0, clientX: r.left + sx, clientY: r.top + sy, pointerId: 1 });
                    on_pointer_up({ button: 0, clientX: r.left + sx, clientY: r.top + sy, pointerId: 1 });
                },
                tap_action: function(action) {
                    var w = widget_by_action(action);
                    if (!w || w.disabled) { return false; }
                    window.__AG.tap(w.x + w.w / 2, w.y + w.h / 2);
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
