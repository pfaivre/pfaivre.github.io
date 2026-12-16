/* ange-gardien-ui.js — DOM wiring for Ange gardien (M2: one playable level).
   Loaded last, after ../storage.js, sprites-data.js, ange-gardien-engine.js,
   ange-gardien-render.js, in one shared global scope. Owns the HUD (palette,
   buttons, timer, status, modal), pointer/keyboard input, the rAF loop that
   drives the engine timer + renderer, and the sr-only board mirror for screen
   readers. Boots only in a browser (when `document` exists). */

(function() {
    if (typeof document === 'undefined') { return; }

    var TIER = 0; // M2: single level (level select arrives in M3)

    var els = {};
    var renderer = null;
    var map = null;
    var run = null;
    var selected_dir = 1; // right
    var raf_id = 0;
    var last_ts = -1;
    var prev_state = 'placing';

    var DIR_LABEL = ['haut', 'droite', 'bas', 'gauche'];
    var LOST_LABEL = {
        temps: 'Temps écoulé !',
        mur: 'Toudou a heurté un mur !',
        sortie: 'Toudou est sorti du plateau !',
        boucle: 'Toudou tourne en rond !'
    };

    function $(id) { return document.getElementById(id); }

    function coord_label(x, y) { return String.fromCharCode(65 + x) + (y + 1); }

    function seed_from_hash() {
        var m = /[#&]s=(\d+)/.exec(location.hash || '');
        if (m) { return parseInt(m[1], 10) >>> 0; }
        return (Math.random() * 0x7fffffff) >>> 0;
    }

    function announce(msg) {
        els.status.textContent = msg;
    }

    function update_mirror() {
        if (!run) { return; }
        var s = run.stock;
        els.mirror.textContent =
            'Niveau ' + (TIER + 1) + '. Grille ' + map.w + 'x' + map.h + '. ' +
            'Toudou case ' + coord_label(run.x, run.y) + ', face ' + DIR_LABEL[run.dir] + '. ' +
            'Carottes restantes : ' + run.carrots_left + ' sur ' + map.carrots_total + '. ' +
            'Pièces ramassées : ' + run.coins_collected.length + '. ' +
            'Flèches restantes — haut : ' + s[0] + ', droite : ' + s[1] + ', bas : ' + s[2] + ', gauche : ' + s[3] + '.';
    }

    function update_palette() {
        var btns = els.palette.children;
        for (var d = 0; d < 4; d++) {
            var b = btns[d];
            b.querySelector('.count').textContent = run ? run.stock[d] : 0;
            b.classList.toggle('selected', d === selected_dir);
            b.disabled = !run || run.state !== 'placing' || run.stock[d] <= 0;
        }
    }

    function update_hud() {
        els.level_label.textContent = 'Niveau ' + (TIER + 1);
        var pct = run ? Math.max(0, run.time_left / map.time * 100) : 100;
        els.timer_fill.style.width = pct + '%';
        els.timer_fill.classList.toggle('low', pct < 25);
        els.timer_text.textContent = Math.ceil(run ? run.time_left : map.time) + ' s';
        var coins = 0;
        if (run) { for (var i = 0; i < run.coins_collected.length; i++) { coins += run.coins_collected[i].value; } }
        els.score.textContent = 'Score : ' + coins;
        els.btn_launch.disabled = !run || run.state !== 'placing';
        update_palette();
        update_mirror();
    }

    function new_attempt(seed) {
        map = generate_map(TIER, seed);
        run = new_run(map);
        prev_state = 'placing';
        renderer.set_map(map, run);
        hide_modal();
        announce('Niveau ' + (TIER + 1) + ' — placez vos flèches, puis lancez Toudou (espace).');
        update_hud();
    }

    function try_place(x, y) {
        if (!run || run.state !== 'placing') { return; }
        if (run.arrows[y][x] >= 0) {
            if (remove_arrow(run, x, y)) {
                renderer.redraw_board();
                announce('Flèche retirée en ' + coord_label(x, y) + '.');
            }
        } else if (place_arrow(run, x, y, selected_dir)) {
            renderer.redraw_board();
            announce('Flèche ' + DIR_LABEL[selected_dir] + ' posée en ' + coord_label(x, y) + '.');
        } else if (!can_place(run, x, y)) {
            announce('On ne peut pas poser de flèche ici.');
        } else {
            announce('Plus de flèches ' + DIR_LABEL[selected_dir] + ' disponibles.');
        }
        update_hud();
    }

    function do_launch() {
        if (!run || run.state !== 'placing') { return; }
        if (launch(run)) {
            announce('Toudou est parti !');
            update_hud();
        }
    }

    /* ---------- modal ---------- */

    function show_modal(title, body_html, primary_label, on_primary, secondary_label, on_secondary) {
        els.modal_title.textContent = title;
        els.modal_body.innerHTML = body_html;
        els.modal_primary.textContent = primary_label;
        els.modal_primary.onclick = function() { hide_modal(); on_primary(); };
        els.modal_secondary.textContent = secondary_label;
        els.modal_secondary.onclick = function() { hide_modal(); on_secondary(); };
        els.modal.classList.remove('hidden');
        els.modal_primary.focus();
    }

    function hide_modal() {
        els.modal.classList.add('hidden');
    }

    function on_state_change() {
        if (!run || run.state === prev_state) { return; }
        prev_state = run.state;
        if (run.state === 'won') {
            var s = score_run(map, run);
            var stars = stars_for(map, run);
            var star_txt = '★'.repeat(stars) + '☆'.repeat(3 - stars);
            show_modal(
                'Niveau réussi !',
                '<p>' + star_txt + '</p>' +
                '<p>Pièces : ' + s.coins + ' — Temps restant : +' + s.time_bonus +
                ' — Niveau : +' + s.completion + '</p>' +
                '<p><strong>Total : ' + s.total + ' points</strong></p>',
                'Rejouer', function() { new_attempt(map.seed); },
                'Nouvelle carte', function() { new_attempt((Math.random() * 0x7fffffff) >>> 0); }
            );
            announce('Niveau réussi ! ' + s.total + ' points, ' + stars + ' étoiles.');
        } else if (run.state === 'lost') {
            show_modal(
                LOST_LABEL[run.reason] || 'Perdu !',
                '<p>En cas d\'échec, on retourne au niveau 1 — ici, réessayez cette carte ou changez-la.</p>',
                'Réessayer', function() { new_attempt(map.seed); },
                'Nouvelle carte', function() { new_attempt((Math.random() * 0x7fffffff) >>> 0); }
            );
            announce(LOST_LABEL[run.reason] || 'Perdu !');
        }
        update_hud();
    }

    /* ---------- input ---------- */

    function on_canvas_pointer(e) {
        if (e.button === 2) { return; } // handled by contextmenu
        var cell = renderer.pick(e.clientX, e.clientY);
        if (cell) { try_place(cell.x, cell.y); }
    }

    function on_canvas_context(e) {
        e.preventDefault();
        var cell = renderer.pick(e.clientX, e.clientY);
        if (cell && run && run.state === 'placing' && run.arrows[cell.y][cell.x] >= 0) {
            remove_arrow(run, cell.x, cell.y);
            renderer.redraw_board();
            announce('Flèche retirée en ' + coord_label(cell.x, cell.y) + '.');
            update_hud();
        }
    }

    function move_cursor(dx, dy) {
        if (!map) { return; }
        var c = renderer.cursor || { x: map.start.x, y: map.start.y };
        var nx = Math.max(0, Math.min(map.w - 1, c.x + dx));
        var ny = Math.max(0, Math.min(map.h - 1, c.y + dy));
        renderer.set_cursor(nx, ny);
    }

    function on_key(e) {
        if (!run) { return; }
        if (!els.modal.classList.contains('hidden')) {
            if (e.key === 'Escape') { hide_modal(); }
            return;
        }
        var k = e.key;
        if (k >= '1' && k <= '4') {
            selected_dir = parseInt(k, 10) - 1;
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
            new_attempt((Math.random() * 0x7fffffff) >>> 0);
        }
    }

    /* ---------- main loop ---------- */

    function tick_once(ts) {
        var dt = last_ts < 0 ? 0 : Math.min(ts - last_ts, 100);
        last_ts = ts;
        if (!run) { return; }
        var tick_evs = tick(run, dt / 1000);
        if (tick_evs.length) { renderer.apply_events(tick_evs); }
        renderer.frame(ts);
        update_hud_timer();
        on_state_change();
    }

    function loop(ts) {
        raf_id = requestAnimationFrame(loop);
        tick_once(ts);
    }

    function update_hud_timer() {
        var pct = Math.max(0, run.time_left / map.time * 100);
        els.timer_fill.style.width = pct + '%';
        els.timer_fill.classList.toggle('low', pct < 25);
        els.timer_text.textContent = Math.ceil(run.time_left) + ' s';
    }

    /* ---------- boot ---------- */

    function boot() {
        els = {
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
            modal: $('modal'),
            modal_title: $('modal-title'),
            modal_body: $('modal-body'),
            modal_primary: $('modal-primary'),
            modal_secondary: $('modal-secondary'),
            mirror: $('board-mirror')
        };
        renderer = new Renderer(els.canvas);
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
                b.addEventListener('click', function() { selected_dir = dir; update_palette(); });
            })(d);
            els.palette.appendChild(b);
        }
        els.canvas.addEventListener('pointerdown', on_canvas_pointer);
        els.canvas.addEventListener('contextmenu', on_canvas_context);
        els.btn_launch.addEventListener('click', do_launch);
        els.btn_restart.addEventListener('click', function() { if (map) { new_attempt(map.seed); } });
        els.btn_new_map.addEventListener('click', function() { new_attempt((Math.random() * 0x7fffffff) >>> 0); });
        document.addEventListener('keydown', on_key);
        renderer.load(function() {
            new_attempt(seed_from_hash());
            raf_id = requestAnimationFrame(loop);
        });
        // debug hook for the test-ui.html harness (only with #debug in the URL)
        if (/[#&]debug/.test(location.hash || '')) {
            window.__AG = {
                place_at: function(x, y, dir) { if (dir !== undefined) { selected_dir = dir; } try_place(x, y); },
                launch: do_launch,
                frame: tick_once,
                state: function() {
                    return {
                        state: run && run.state,
                        reason: run && run.reason,
                        map: map,
                        run: run,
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
