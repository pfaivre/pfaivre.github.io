export function createGameActions({
    get_run, get_selected, get_renderer,
    placement_decision, occupied_at,
    place_arrow, remove_arrow, place_katana, remove_katana,
    launch_run, stop_run, audio, announce, update_mirror, coord_label, DIR_LABEL,
    on_state_change
}) {
    function try_place(x, y) {
        var run = get_run();
        var selected = get_selected();
        var renderer = get_renderer();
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
                if (update_mirror) { update_mirror(); }
                if (d.action !== 'remove' && swapDir >= 0) {
                    renderer.arrow_fx(x, y, 'fx_arrow_shrink', swapDir);
                }
                if (d.action === 'remove') {
                    audio.remove();
                    announce('Katana retiré en ' + coord_label(x, y) + '.');
                } else if (had === 'arrow') {
                    audio.place();
                    announce('Katana posé en ' + coord_label(x, y) + ' — la flèche est retirée (remboursée).');
                } else {
                    audio.place();
                    announce('Katana posé en ' + coord_label(x, y) + ' — Toudou coupera le buisson devant lui en marchant dessus.');
                }
            }
            return;
        }
        var prevDir = run.arrows[y][x];
        if (d.action === 'remove' ? remove_arrow(run, x, y) : place_arrow(run, x, y, selected.dir)) {
            renderer.sync();
            if (update_mirror) { update_mirror(); }
            if (d.action !== 'remove') {
                renderer.arrow_fx(x, y, 'fx_arrow_pop', selected.dir);
            }
            if (d.action === 'remove') {
                if (prevDir >= 0) { renderer.arrow_fx(x, y, 'fx_arrow_shrink', prevDir); }
                audio.remove();
                announce('Flèche retirée en ' + coord_label(x, y) + '.');
            } else if (had === 'katana') {
                audio.place();
                announce('Flèche ' + DIR_LABEL[selected.dir] + ' posée en ' + coord_label(x, y) + ' — le katana est retiré (remboursé).');
            } else {
                audio.place();
                announce('Flèche ' + DIR_LABEL[selected.dir] + ' posée en ' + coord_label(x, y) + '.');
            }
        }
    }

    function do_launch() {
        var run = get_run();
        if (!run || run.state !== 'placing') { return; }
        var renderer = get_renderer();
        if (launch_run(run)) {
            renderer.cancel_pan();
            renderer.camera.mode = 'follow';
            renderer.apply_events([{ kind: 'launch' }]);
            audio.launch_run();
            announce('Toudou est parti !');
        }
    }

    function do_stop() {
        var run = get_run();
        var ev = stop_run(run);
        if (!ev) { return; }
        var renderer = get_renderer();
        renderer.apply_events([ev]);
        on_state_change();
    }

    return {
        try_place: try_place,
        do_launch: do_launch,
        do_stop: do_stop
    };
}
