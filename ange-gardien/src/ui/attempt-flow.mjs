export function createAttemptFlow({
    LEVELS, VEGETABLES, LOST_LABEL, AGRunLoop, run_loop,
    generate_map, new_run, score_run, stars_for, apply_win_rewards,
    get_save, get_tier, set_tier, get_map, set_map, get_run, set_run,
    get_renderer, get_screen, get_modal, set_modal, get_last_ts,
    set_focus_action, set_hover_action, set_pressed_action,
    clear_guides, queue_guides, update_mirror, announce_level,
    announce, persist, veg_label, seed_from_hash, open_modal, show_screen
}) {
    var prev_state = 'placing';
    var win_pending = null;
    // Long enough for the win celebration to play out — the confetti
    // streams in over 500 ms, then flutters down, lands, rests on the
    // floor and fades — before the modal covers the board.
    var WIN_MODAL_DELAY_MS = 2800;

    function start_level(t, origin) {
        set_tier(t);
        show_screen('game', origin);
        new_attempt(seed_from_hash());
    }

    function new_attempt(seed) {
        var save = get_save();
        var tier = get_tier();
        var vegId = save.vegetable_levels[String(tier + 1)] || null;
        if (vegId && save.vegetables.indexOf(vegId) >= 0) { vegId = null; }
        var map = generate_map(tier, seed, vegId);
        set_map(map);
        var run = new_run(map, save.options, save.settings);
        set_run(run);
        AGRunLoop.reset(run_loop, run);
        prev_state = 'placing';
        var renderer = get_renderer();
        renderer.set_map(map, run);
        set_modal(null);
        renderer.guide_open = false;
        set_focus_action(null);
        set_hover_action(null);
        set_pressed_action(null);
        clear_guides();
        update_mirror();
        announce_level();
        queue_guides();
    }

    function on_state_change() {
        var run = get_run();
        if (!run || run.state === prev_state) { return; }
        var from_state = prev_state;
        prev_state = run.state;
        if (run.state === 'won') {
            var map = get_map();
            var save = get_save();
            var tier = get_tier();
            var s = score_run(map, run);
            var stars = stars_for(map, run);
            var level = tier + 1;
            var wr = apply_win_rewards(save, level, s.total, stars, s.coins,
                (run.vegetable_taken && map.vegetable) ? map.vegetable.id : null);
            persist();
            var last = tier === LEVELS.length - 1;
            win_pending = { run: run, at: get_last_ts() + WIN_MODAL_DELAY_MS,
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
                  fn: function(origin) { last ? show_screen('levels', origin) : start_level(get_tier() + 1, origin); } },
                { label: 'Niveaux', wantsOrigin: true,
                  fn: function(origin) { show_screen('levels', origin); } }
            ]
        });
    }

    function open_pending_win(ts) {
        if (win_pending && ts >= win_pending.at) {
            var wp = win_pending;
            win_pending = null;
            var run = get_run();
            if (run === wp.run && run.state === 'won' && get_screen() === 'game' && !get_modal()) {
                open_win_modal(wp);
            }
        }
    }

    return {
        start_level: start_level,
        new_attempt: new_attempt,
        on_state_change: on_state_change,
        open_pending_win: open_pending_win
    };
}
