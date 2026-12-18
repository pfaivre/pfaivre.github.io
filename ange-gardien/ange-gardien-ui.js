/* ange-gardien-ui.js — DOM wiring for Ange gardien (M3: full game loop).
   Loaded last, after ../storage.js, sprites-pixel-data.js, ange-gardien-engine.js,
   ange-gardien-gen.js, ange-gardien-save.js, ange-gardien-render.js,
   ange-gardien-audio.js, in one shared global scope.
   Owns: the two screens (level select / game), the save (load_json/SAVE_KEY +
   validate_save, persisted with save_json), progression (win unlocks the next
   level; a loss sends the player back to level 1 — original rule), the HUD,
   pointer/keyboard input,
   the rAF loop driving engine timer + renderer, modals (win/fail/help/
   settings), and the audio wiring. Boots only in a browser. */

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
    var reset_armed = false;
    var reset_timer = 0;
    var current_screen = 'levels';

    var DIR_LABEL = ['haut', 'droite', 'bas', 'gauche'];
    var LOST_LABEL = {
        mur: 'Toudou a heurté un mur !',
        mine: 'Toudou a fait exploser une mine !',
        sortie: 'Toudou est sorti du plateau !',
        boucle: 'Toudou tourne en rond !',
        temps: 'Temps écoulé !' // game over: only reachable when the clock is out (A15)
    };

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

    /* ---------- screens ---------- */

    var SCREENS = { levels: 'screen_levels', game: 'screen_game', shop: 'screen_shop' };

    function show_screen(name) {
        current_screen = name;
        for (var s in SCREENS) { els[SCREENS[s]].classList.toggle('hidden', s !== name); }
        AGAUDIO.set_level(name === 'game'); // menu piece on levels/shop, calm game piece in a level (SPEC §10)
        if (name === 'levels') { render_levels(); }
        if (name === 'shop') { render_shop(); }
    }

    function set_wallet_lines() {
        var txt = 'Pièces : ' + save.coin_wallet;
        els.wallet_line.textContent = txt;
        els.shop_wallet.textContent = txt;
    }

    function render_levels() {
        els.total_score.textContent = 'Score total : ' + save.total_score;
        set_wallet_lines();
        // Jackpotager progress (A18): "3/8 légumes" + one icon per vegetable
        els.jackpot_line.textContent = 'Jackpotager : ' + save.vegetables.length + '/' +
            VEGETABLES.length + ' légumes' + (save.jackpotager ? ' — ★ accompli !' : '');
        var icons = els.jackpot_icons;
        icons.textContent = '';
        for (var vi = 0; vi < VEGETABLES.length; vi++) {
            var v = VEGETABLES[vi];
            var img = document.createElement('img');
            img.src = SPRITES[v.sprite];
            img.alt = '';
            img.title = v.label;
            img.className = 'jackpot-veg' + (save.vegetables.indexOf(v.id) >= 0 ? ' collected' : '');
            icons.appendChild(img);
        }
        var grid = els.levels_grid;
        grid.textContent = '';
        for (var n = 1; n <= LEVELS.length; n++) {
            (function(level) {
                var b = document.createElement('button');
                b.type = 'button';
                b.className = 'level-btn';
                b.setAttribute('role', 'listitem');
                var locked = level > save.unlocked_level;
                b.disabled = locked;
                var stars = save.stars[level] || 0;
                var best = save.best[level];
                b.innerHTML = '<span class="lv-num">' + (locked ? '🔒' : level) + '</span>' +
                    '<span class="lv-stars">' + '★'.repeat(stars) + '☆'.repeat(3 - stars) + '</span>' +
                    (best ? '<span class="lv-best">' + best + '</span>' : '<span class="lv-best"></span>');
                b.setAttribute('aria-label', locked ?
                    'Niveau ' + level + ' verrouillé' :
                    'Niveau ' + level + ', ' + stars + ' étoiles' + (best ? ', record ' + best : ''));
                b.addEventListener('click', function() {
                    AGAUDIO.click();
                    start_level(level - 1);
                });
                grid.appendChild(b);
            })(n);
        }
    }

    /* ---------- boutique (A19) ---------- */

    function shop_announce(msg) { els.shop_status.textContent = msg; }

    function render_shop() {
        set_wallet_lines();
        var list = els.shop_list;
        list.textContent = '';
        for (var bi = 0; bi < BUYABLES.length; bi++) {
            (function(b) {
                var lvl = option_level(save.options[b.id]);
                var maxed = lvl >= b.max;
                var price = maxed ? null : b.prices[lvl];
                var row = document.createElement('div');
                row.className = 'shop-item';
                var img = document.createElement('img');
                img.className = 'shop-icon';
                img.src = SPRITES[b.icon];
                img.alt = '';
                var info = document.createElement('div');
                info.className = 'shop-info';
                var name = document.createElement('strong');
                name.textContent = b.name;
                var desc = document.createElement('span');
                desc.className = 'shop-desc';
                desc.textContent = b.desc;
                var pips = document.createElement('span');
                pips.className = 'shop-pips';
                pips.textContent = '●'.repeat(lvl) + '○'.repeat(b.max - lvl);
                pips.setAttribute('aria-label', 'niveau ' + lvl + ' sur ' + b.max);
                info.appendChild(name);
                info.appendChild(desc);
                info.appendChild(pips);
                row.appendChild(img);
                row.appendChild(info);
                if (maxed) {
                    var owned = document.createElement('span');
                    owned.className = 'shop-owned';
                    owned.textContent = 'Possédé';
                    row.appendChild(owned);
                } else {
                    var btn = document.createElement('button');
                    btn.type = 'button';
                    btn.className = 'control-button primary buy-btn';
                    var coin = document.createElement('img');
                    coin.className = 'coin-ic';
                    coin.src = SPRITES['coin-1'];
                    coin.alt = '';
                    btn.appendChild(document.createTextNode(price + ' '));
                    btn.appendChild(coin);
                    btn.setAttribute('aria-label', 'Acheter ' + b.name + ' pour ' + price + ' pièces');
                    btn.disabled = save.coin_wallet < price;
                    btn.addEventListener('click', function() { buy_item(b.id); });
                    row.appendChild(btn);
                }
                list.appendChild(row);
            })(BUYABLES[bi]);
        }
    }

    function buy_item(id) {
        var r = buy_option(save, id);
        if (r.ok) {
            AGAUDIO.buy();
            persist();
            shop_announce(r.buyable.name + ' acheté pour ' + r.price + ' pièces — il s\'applique dès la prochaine partie !');
        } else if (r.reason === 'funds') {
            AGAUDIO.remove();
            shop_announce('Pas assez de pièces : il en faut ' + r.price + ', vous en avez ' + save.coin_wallet + '.');
        } else {
            AGAUDIO.remove();
            shop_announce('Option déjà au maximum.');
        }
        render_shop();
    }

    function start_level(t) {
        tier = t;
        hide_modal();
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
        hide_modal();
        announce('Niveau ' + (tier + 1) + ' — placez vos flèches, puis lancez Toudou (espace).');
        update_hud();
    }

    /* ---------- HUD ---------- */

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
            'Flèches restantes — haut : ' + s[0] + ', droite : ' + s[1] + ', bas : ' + s[2] + ', gauche : ' + s[3] + '. ' +
            'Katanas restants : ' + (run.katana_stock === Infinity ? '∞' : run.katana_stock) + '.';
    }

    function update_palette() {
        var btns = els.palette.children;
        for (var d = 0; d < 4; d++) {
            var b = btns[d];
            b.querySelector('.count').textContent = run ? run.stock[d] : 0;
            b.classList.toggle('selected', selected.type === 'arrow' && selected.dir === d);
            b.disabled = !run || run.state !== 'placing' || run.stock[d] <= 0;
        }
        var kb = btns[4];
        if (kb) {
            // A19 katana infini: the count shows ∞
            kb.querySelector('.count').textContent = run
                ? (run.katana_stock === Infinity ? '∞' : run.katana_stock) : 0;
            kb.classList.toggle('selected', selected.type === 'katana');
            kb.disabled = !run || run.state !== 'placing' || run.katana_stock <= 0;
        }
    }

    function update_hud() {
        els.level_label.textContent = 'Niveau ' + (tier + 1);
        update_hud_timer();
        var coins = 0;
        if (run) { for (var i = 0; i < run.coins_collected.length; i++) { coins += run.coins_collected[i].value; } }
        els.score.textContent = 'Score : ' + coins;
        // A18: vegetable indicator when this level carries one
        if (map && map.vegetable) {
            els.veg_indicator.classList.remove('hidden');
            els.veg_icon.src = SPRITES[VEGETABLE_BY_ID[map.vegetable.id].sprite];
            els.veg_name.textContent = veg_label(map.vegetable.id) +
                (run && run.vegetable_taken ? ' — récolté !' : '');
        } else {
            els.veg_indicator.classList.add('hidden');
        }
        els.btn_launch.disabled = !run || run.state !== 'placing';
        update_palette();
        update_mirror();
    }

    function update_hud_timer() {
        if (!run) { return; }
        // A19 sablier: the bar is relative to the attempt's total time
        var total = run.time_total || map.time;
        var pct = Math.max(0, Math.min(100, run.time_left / total * 100));
        els.timer_fill.style.width = pct + '%';
        els.timer_fill.classList.toggle('low', pct < 25);
        els.timer_text.textContent = Math.ceil(run.time_left) + ' s';
    }

    /* ---------- gameplay actions ---------- */

    function try_place(x, y) {
        if (!run || run.state !== 'placing') { return; }
        if (selected.type === 'katana') {
            if (occupied_at(run, x, y) === 'katana') {
                if (remove_katana(run, x, y)) {
                    renderer.sync();
                    AGAUDIO.remove();
                    announce('Katana retiré en ' + coord_label(x, y) + '.');
                }
            } else if (place_katana(run, x, y)) {
                renderer.sync();
                AGAUDIO.place();
                announce('Katana posé en ' + coord_label(x, y) + ' — Toudou coupera les buissons devant lui en marchant dessus.');
            } else if (run.katana_stock <= 0) {
                announce('Plus de katana.');
            } else {
                announce('On ne peut poser le katana que sur une case libre (pas un mur, un buisson, une mine ou le départ).');
            }
            update_hud();
            return;
        }
        if (occupied_at(run, x, y) === 'arrow') {
            if (remove_arrow(run, x, y)) {
                renderer.sync();
                AGAUDIO.remove();
                announce('Flèche retirée en ' + coord_label(x, y) + '.');
            }
        } else if (place_arrow(run, x, y, selected.dir)) {
            renderer.sync();
            AGAUDIO.place();
            announce('Flèche ' + DIR_LABEL[selected.dir] + ' posée en ' + coord_label(x, y) + '.');
        } else if (!can_place(run, x, y)) {
            announce('On ne peut pas poser de flèche ici.');
        } else {
            announce('Plus de flèches ' + DIR_LABEL[selected.dir] + ' disponibles.');
        }
        update_hud();
    }

    function do_launch() {
        if (!run || run.state !== 'placing') { return; }
        if (launch_run(run)) {
            renderer.apply_events([{ kind: 'launch' }]); // resync armed-mine markers
            AGAUDIO.launch_run();
            announce('Toudou est parti !');
            update_hud();
        }
    }

    // A18: a vegetable was picked up mid-run — record it in the save (once), set
    // the Jackpotager achievement at 8/8, persist, announce
    function collect_vegetable(id) {
        if (save.vegetables.indexOf(id) >= 0) { return; }
        save.vegetables.push(id);
        if (save.vegetables.length >= VEGETABLES.length) { save.jackpotager = true; }
        persist();
        if (save.jackpotager) {
            announce('Jackpotager accompli — les 8 légumes sont récoltés ! ★');
        } else {
            announce('Légume récolté : ' + veg_label(id) + ' ! (' + save.vegetables.length + '/8)');
        }
        update_hud();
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
            save.unlocked_level = Math.min(LEVELS.length, Math.max(save.unlocked_level, level + 1));
            save.stars[level] = Math.max(save.stars[level] || 0, stars);
            save.best[level] = Math.max(save.best[level] || 0, s.total);
            save.total_score += s.total;
            credit_coin_wallet(save, s.coins); // A19: only a WON attempt feeds the coin wallet
            persist();
            set_wallet_lines();
            var last = tier === LEVELS.length - 1;
            var star_txt = '★'.repeat(stars) + '☆'.repeat(3 - stars);
            show_modal(
                last ? 'Partie terminée !' : 'Niveau ' + level + ' réussi !',
                '<p class="big-stars">' + star_txt + '</p>' +
                '<p>Pièces : +' + s.coins + ' — Temps restant : +' + s.time_bonus +
                ' — Niveau : +' + s.completion + '</p>' +
                '<p><strong>Total : ' + s.total + ' points</strong></p>',
                last ? 'Voir les niveaux' : 'Niveau suivant',
                function() { last ? show_screen('levels') : start_level(tier + 1); },
                'Niveaux',
                function() { show_screen('levels'); }
            );
            announce('Niveau ' + level + ' réussi ! ' + s.total + ' points, ' + stars + ' étoiles.');
        } else if (run.state === 'lost') {
            // game over — only reachable when the clock ran out (reason 'temps'): the
            // auto-launched time-out run was final and failed. Original rule: back to
            // level 1, but levels stay unlocked (owner decision 2026-12-18)
            show_modal(
                LOST_LABEL[run.reason] || 'Perdu !',
                '<p>Le temps est écoulé et la dernière course a échoué : on retourne au <strong>niveau 1</strong> (les niveaux restent débloqués).</p>',
                'Niveau 1',
                function() { start_level(0); },
                'Niveaux',
                function() { show_screen('levels'); }
            );
            announce(LOST_LABEL[run.reason] || 'Perdu !');
        } else if (run.state === 'placing' && from_state === 'running') {
            // poof (wall/mine/off-grid/loop — incl. "Toudou tourne en rond !"): stop-like,
            // the attempt continues on the same map, back at the start cell
            announce((LOST_LABEL[run.reason] || 'Perdu !') + ' Toudou revient au départ — vous pouvez retenter.');
        }
        update_hud();
    }

    /* ---------- modals ---------- */

    function show_modal(title, body_html, primary_label, on_primary, secondary_label, on_secondary) {
        els.modal_title.textContent = title;
        els.modal_body.innerHTML = body_html;
        els.modal_primary.textContent = primary_label;
        els.modal_primary.onclick = function() { AGAUDIO.click(); hide_modal(); on_primary(); };
        els.modal_secondary.textContent = secondary_label;
        els.modal_secondary.onclick = function() { AGAUDIO.click(); hide_modal(); on_secondary(); };
        els.modal.classList.remove('hidden');
        els.modal_primary.focus();
    }

    function hide_modal() {
        els.modal.classList.add('hidden');
        els.modal_help.classList.add('hidden');
        els.modal_settings.classList.add('hidden');
    }

    function any_modal_open() {
        return !els.modal.classList.contains('hidden') ||
            !els.modal_help.classList.contains('hidden') ||
            !els.modal_settings.classList.contains('hidden');
    }

    /* ---------- input ---------- */

    function on_canvas_pointer(e) {
        if (e.button === 2) { return; }
        var cell = renderer.pick(e.clientX, e.clientY);
        if (cell) { try_place(cell.x, cell.y); }
    }

    function on_canvas_context(e) {
        e.preventDefault();
        var cell = renderer.pick(e.clientX, e.clientY);
        if (cell && run && run.state === 'placing' && occupied_at(run, cell.x, cell.y) === 'arrow') {
            remove_arrow(run, cell.x, cell.y);
            renderer.sync();
            AGAUDIO.remove();
            announce('Flèche retirée en ' + coord_label(cell.x, cell.y) + '.');
            update_hud();
        }
    }

    function move_cursor(dx, dy) {
        if (!map) { return; }
        var c = renderer.cursor || { x: map.start.x, y: map.start.y };
        renderer.set_cursor(
            Math.max(0, Math.min(map.w - 1, c.x + dx)),
            Math.max(0, Math.min(map.h - 1, c.y + dy)));
    }

    function on_key(e) {
        AGAUDIO.unlock();
        if (any_modal_open()) {
            if (e.key === 'Escape') { hide_modal(); }
            return;
        }
        var k = e.key;
        // M toggles the sound from anywhere (SPEC §5), persisted in the save
        if (k === 'm' || k === 'M') {
            save.settings.sound = !save.settings.sound;
            AGAUDIO.set_sound(save.settings.sound);
            els.opt_sound.checked = save.settings.sound;
            persist();
            announce(save.settings.sound ? 'Son activé.' : 'Son coupé.');
            e.preventDefault();
            return;
        }
        if (!els.screen_game.classList.contains('hidden') && run) {
            if (k >= '1' && k <= '4') {
                selected = { type: 'arrow', dir: parseInt(k, 10) - 1 };
                update_palette();
                e.preventDefault();
            } else if (k === '5') {
                selected = { type: 'katana' };
                update_palette();
                e.preventDefault();
            } else if (k === 'ArrowUp') { move_cursor(0, -1); e.preventDefault(); }
            else if (k === 'ArrowDown') { move_cursor(0, 1); e.preventDefault(); }
            else if (k === 'ArrowLeft') { move_cursor(-1, 0); e.preventDefault(); }
            else if (k === 'ArrowRight') { move_cursor(1, 0); e.preventDefault(); }
            else if (k === 'Enter') {
                if (renderer.cursor && run.state === 'placing') { try_place(renderer.cursor.x, renderer.cursor.y); }
                e.preventDefault();
            } else if (k === ' ') {
                do_launch();
                e.preventDefault();
            } else if (k === 'r' || k === 'R') {
                new_attempt(map.seed);
            } else if (k === 'n' || k === 'N') {
                new_attempt(rand_seed());
            } else if (k === 'Escape') {
                show_screen('levels');
            }
        }
    }

    function on_gesture() { AGAUDIO.unlock(); }

    /* ---------- main loop ---------- */

    function tick_once(ts) {
        var dt = last_ts < 0 ? 0 : Math.min(ts - last_ts, 100);
        last_ts = ts;
        if (!run) { return; }
        // paused while the level-select screen is shown: the run must not keep
        // simulating (auto-launch at 0 s / win) in the background
        if (els.screen_game.classList.contains('hidden')) { return; }
        var tick_evs = tick_timer(run, dt / 1000);
        if (tick_evs.length) {
            renderer.apply_events(tick_evs);
            if (tick_evs.some(function(e) { return e.kind === 'auto_launch'; })) {
                announce('Temps écoulé — Toudou se met à courir !');
            }
        }
        renderer.frame(ts);
        update_hud_timer();
        on_state_change();
    }

    function loop(ts) {
        requestAnimationFrame(loop);
        tick_once(ts);
    }

    /* ---------- boot ---------- */

    function boot() {
        els = {
            screen_levels: $('screen-levels'),
            screen_game: $('screen-game'),
            screen_shop: $('screen-shop'),
            levels_grid: $('levels-grid'),
            total_score: $('total-score'),
            wallet_line: $('wallet-line'),
            shop_wallet: $('shop-wallet'),
            shop_list: $('shop-list'),
            shop_status: $('shop-status'),
            jackpot_line: $('jackpot-line'),
            jackpot_icons: $('jackpot-icons'),
            veg_indicator: $('veg-indicator'),
            veg_icon: $('veg-icon'),
            veg_name: $('veg-name'),
            canvas: $('board-canvas'),
            status: $('game-status'),
            palette: $('palette'),
            timer_fill: $('timer-fill'),
            timer_text: $('timer-text'),
            score: $('score-line'),
            level_label: $('level-label'),
            btn_launch: $('btn-launch'),
            btn_restart: $('btn-restart'),
            btn_new_map: $('btn-new-map'),
            btn_levels: $('btn-levels'),
            btn_help: $('btn-help'),
            btn_settings: $('btn-settings'),
            btn_shop: $('btn-shop'),
            btn_shop_back: $('btn-shop-back'),
            btn_reset_save: $('btn-reset-save'),
            modal: $('modal'),
            modal_title: $('modal-title'),
            modal_body: $('modal-body'),
            modal_primary: $('modal-primary'),
            modal_secondary: $('modal-secondary'),
            modal_help: $('modal-help'),
            modal_settings: $('modal-settings'),
            opt_sound: $('opt-sound'),
            opt_music: $('opt-music'),
            mirror: $('board-mirror')
        };
        load_save();
        renderer = new Renderer(els.canvas);
        renderer.on_event = function(kind, ev) {
            AGAUDIO.event(kind, ev);
            if (kind === 'move' && ev && ev.vegetable) {
                // A18: vegetable pickup -> save + announcement
                collect_vegetable(ev.vegetable);
            }
            // keep the sr-only board mirror in sync mid-run (toggle flips, eaten arrows, vegetable)
            if (kind === 'toggle' || kind === 'move' || kind === 'auto_launch') { update_mirror(); }
        };

        // palette: 4 arrow buttons, arrow sprite rotated per direction
        for (var d = 0; d < 4; d++) {
            var b = document.createElement('button');
            b.type = 'button';
            b.className = 'palette-btn';
            b.title = 'Flèche ' + DIR_LABEL[d] + ' (' + (d + 1) + ')';
            b.setAttribute('aria-label', 'Sélectionner la flèche ' + DIR_LABEL[d]);
            var img = document.createElement('img');
            img.src = SPRITES['arrow'];
            img.alt = '';
            img.style.transform = 'rotate(' + arrow_angle_for(d) + 'deg)';
            var count = document.createElement('span');
            count.className = 'count';
            b.appendChild(img);
            b.appendChild(count);
            (function(dir) {
                b.addEventListener('click', function() { AGAUDIO.click(); selected = { type: 'arrow', dir: dir }; update_palette(); });
            })(d);
            els.palette.appendChild(b);
        }
        // 5th slot: the katana (cuts bushes)
        var kb = document.createElement('button');
        kb.type = 'button';
        kb.className = 'palette-btn katana';
        kb.title = 'Katana (5) — posé sur le plateau, coupe les 3 buissons devant Toudou';
        kb.setAttribute('aria-label', 'Sélectionner le katana pour couper un buisson');
        var kimg = document.createElement('img');
        kimg.src = SPRITES['katana'];
        kimg.alt = '';
        var kcount = document.createElement('span');
        kcount.className = 'count';
        kb.appendChild(kimg);
        kb.appendChild(kcount);
        kb.addEventListener('click', function() { AGAUDIO.click(); selected = { type: 'katana' }; update_palette(); });
        els.palette.appendChild(kb);

        els.canvas.addEventListener('pointerdown', function(e) { AGAUDIO.unlock(); on_canvas_pointer(e); });
        els.canvas.addEventListener('contextmenu', on_canvas_context);
        els.btn_launch.addEventListener('click', function() { AGAUDIO.unlock(); do_launch(); });
        els.btn_restart.addEventListener('click', function() { if (map) { AGAUDIO.click(); new_attempt(map.seed); } });
        els.btn_new_map.addEventListener('click', function() { AGAUDIO.click(); new_attempt(rand_seed()); });
        els.btn_levels.addEventListener('click', function() { AGAUDIO.click(); show_screen('levels'); });
        els.btn_help.addEventListener('click', function() { AGAUDIO.click(); els.modal_help.classList.remove('hidden'); });
        els.btn_shop.addEventListener('click', function() { AGAUDIO.click(); shop_announce(''); show_screen('shop'); });
        els.btn_shop_back.addEventListener('click', function() { AGAUDIO.click(); show_screen('levels'); });
        els.btn_settings.addEventListener('click', function() {
            AGAUDIO.click();
            els.opt_sound.checked = save.settings.sound;
            els.opt_music.checked = save.settings.music;
            els.modal_settings.classList.remove('hidden');
        });
        els.btn_reset_save.addEventListener('click', function() {
            AGAUDIO.click();
            if (!reset_armed) {
                reset_armed = true;
                els.btn_reset_save.textContent = 'Confirmer ?';
                clearTimeout(reset_timer);
                reset_timer = setTimeout(function() {
                    reset_armed = false;
                    els.btn_reset_save.textContent = 'Réinitialiser';
                }, 3000);
                return;
            }
            reset_armed = false;
            els.btn_reset_save.textContent = 'Réinitialiser';
            remove_raw(SAVE_KEY);
            save = fresh_save();
            AGAUDIO.set_sound(true);
            AGAUDIO.set_music(true);
            persist();
            render_levels();
        });
        els.opt_sound.addEventListener('change', function() {
            save.settings.sound = els.opt_sound.checked;
            AGAUDIO.set_sound(save.settings.sound);
            persist();
            if (save.settings.sound) { AGAUDIO.click(); }
        });
        els.opt_music.addEventListener('change', function() {
            save.settings.music = els.opt_music.checked;
            AGAUDIO.set_music(save.settings.music);
            persist();
        });
        $('modal-help-close').addEventListener('click', function() { AGAUDIO.click(); hide_modal(); });
        $('modal-settings-close').addEventListener('click', function() { AGAUDIO.click(); hide_modal(); });
        document.addEventListener('keydown', on_key);
        document.addEventListener('pointerdown', on_gesture);

        renderer.load(function() {
            show_screen('levels');
            requestAnimationFrame(loop);
        });

        // debug hook for the test-ui.html harness (only with #debug in the URL) —
        // intentional (SPEC §7.6 keeps the API), client-side only: it exposes just
        // the player's own local game state, nothing secret
        if (/[#&]debug/.test(location.hash || '')) {
            window.__AG = {
                place_at: function(x, y, dir) { selected = { type: 'arrow', dir: dir !== undefined ? dir : 1 }; try_place(x, y); },
                katana_at: function(x, y) { selected = { type: 'katana' }; try_place(x, y); },
                launch_run: do_launch,
                frame: tick_once,
                start_level: start_level,
                state: function() {
                    return {
                        screen: current_screen,
                        state: run && run.state,
                        reason: run && run.reason,
                        map: map,
                        run: run,
                        save: save,
                        level_label: els.level_label.textContent,
                        status: els.status.textContent,
                        modal_title: els.modal_title.textContent,
                        modal_hidden: els.modal.classList.contains('hidden')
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
