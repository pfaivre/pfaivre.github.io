export function createMenuActions({
    LEVELS, VEGETABLES, SAVE_KEY,
    RELEASE_NOTES, RELEASE_NOTES_CAP,
    validate_save, fresh_save, load_json, save_json, remove_raw,
    roll_vegetable_levels, buy_option,
    get_save, set_save, get_modal, get_run, set_selected,
    get_hash, random,
    AGModalFlow, AGNavigation, AGGuideFlow, AGGameActions, AGAttemptFlow, AGWidgetFlow,
    audio, announce, refresh_hover, RENDER_QUALITY_CYCLE, apply_render_quality
}) {
    function rand_seed() {
        return (random() * 0x7fffffff) >>> 0;
    }

    function seed_from_hash() {
        var m = /[#&]s=(\d+)/.exec(get_hash() || '');
        return m ? (parseInt(m[1], 10) >>> 0) : rand_seed();
    }

    function persist() {
        save_json(SAVE_KEY, get_save());
    }

    function load_save() {
        var save = validate_save(load_json(SAVE_KEY)) || fresh_save(rand_seed());
        set_save(save);
        if (Object.keys(save.vegetable_levels).length !== VEGETABLES.length) {
            save.vegetable_levels = roll_vegetable_levels(rand_seed());
            persist();
        }
        audio.set_sound(save.settings.sound);
        audio.set_music(save.settings.music);
    }

    function toggle_sound() {
        var save = get_save();
        save.settings.sound = !save.settings.sound;
        audio.set_sound(save.settings.sound);
        persist();
        announce(save.settings.sound ? 'Son activé.' : 'Son coupé.');
        if (save.settings.sound) { audio.sfx('click'); }
    }

    function toggle_timer() {
        var save = get_save();
        save.settings.timer_disabled = !save.settings.timer_disabled;
        persist();
        announce(save.settings.timer_disabled ? 'Minuteur désactivé.' : 'Minuteur activé.');
    }

    function cycle_render_quality() {
        var save = get_save();
        var current = save.settings.render_quality;
        var index = -1;
        for (var i = 0; i < RENDER_QUALITY_CYCLE.length; i++) {
            if (RENDER_QUALITY_CYCLE[i].value === current) { index = i; break; }
        }
        var next = RENDER_QUALITY_CYCLE[(index + 1) % RENDER_QUALITY_CYCLE.length];
        save.settings.render_quality = next.value;
        apply_render_quality(next.value);
        persist();
        announce('Rendu : ' + next.label + '.');
    }

    function do_reset_save() {
        remove_raw(SAVE_KEY);
        var save = fresh_save(rand_seed());
        set_save(save);
        audio.set_sound(true);
        audio.set_music(true);
        apply_render_quality(save.settings.render_quality);
        persist();
        announce('Sauvegarde réinitialisée.');
        AGNavigation.show_screen('intro');
    }

    function buy_item(id) {
        var save = get_save();
        var r = buy_option(save, id);
        if (r.ok) {
            audio.sfx('buy');
            persist();
            announce(r.buyable.name + ' acheté pour ' + r.price + ' pièces — il s\'applique dès la prochaine partie !');
        } else if (r.reason === 'funds') {
            audio.sfx('remove');
            announce('Pas assez de pièces : il en faut ' + r.price + ', vous en avez ' + save.coin_wallet + '.');
        } else {
            audio.sfx('remove');
            announce('Option déjà au maximum.');
        }
    }

    function activate(action) {
        var modal = get_modal();
        if (modal) {
            if (action === 'modal_0' || action === 'modal_1') { AGModalFlow.activate_modal_button(action === 'modal_0' ? 0 : 1); }
            return;
        }
        if (action === 'jouer') { audio.sfx('click'); AGNavigation.show_screen('levels'); return; }
        if (action === 'rules') { audio.sfx('click'); AGGuideFlow.open_guide('all', true); return; }
        if (action === 'notes') {
            audio.sfx('click');
            // Release notes modal: one colored header line per version plus
            // its note lines, capped at RELEASE_NOTES_CAP entries (newest
            // first). AGLayout.modal wraps the long note lines; gapBefore
            // puts a paragraph margin above each version tag.
            var extra = [];
            (RELEASE_NOTES || []).slice(0, RELEASE_NOTES_CAP || 8).forEach(function(entry) {
                extra.push({ text: entry.version, color: '#8a5a1a', scale: 1, gapBefore: 10 });
                entry.notes.forEach(function(note) {
                    extra.push({ text: note, color: '#3a2f26', scale: 1 });
                });
            });
            AGModalFlow.open_modal({
                title: 'Notes de version',
                extra: extra,
                buttons: [{ label: 'Fermer', fn: null }]
            });
            return;
        }
        if (action === 'settings') { audio.sfx('click'); AGNavigation.show_screen('settings'); return; }
        if (action === 'shop') { audio.sfx('click'); AGNavigation.show_screen('shop'); return; }
        if (action === 'back') {
            audio.sfx('click');
            AGNavigation.show_screen('levels');
            return;
        }
        if (action === 'reset') {
            audio.sfx('click');
            AGModalFlow.open_modal({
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
            var run = get_run();
            if (run && run.state === 'running') { AGGameActions.do_stop(); } else { AGGameActions.do_launch(); }
            return;
        }
        if (action === 'levels') {
            audio.sfx('click');
            AGNavigation.show_screen('levels', AGWidgetFlow.widget_center(action));
            return;
        }
        if (action === 'toggle_sound') { toggle_sound(); return; }
        if (action === 'toggle_timer') { toggle_timer(); return; }
        if (action === 'cycle_render_quality') { cycle_render_quality(); return; }
        if (action === 'toggle_music') {
            var save = get_save();
            save.settings.music = !save.settings.music;
            audio.set_music(save.settings.music);
            persist();
            announce(save.settings.music ? 'Musique activée.' : 'Musique coupée.');
            return;
        }
        if (action.indexOf('level_') === 0) {
            var n = parseInt(action.slice(6), 10);
            var levelSave = get_save();
            if (n >= 1 && n <= LEVELS.length && n <= levelSave.unlocked_level) {
                audio.sfx('click');
                AGAttemptFlow.start_level(n - 1, AGWidgetFlow.widget_center(action));
            }
            return;
        }
        if (action.indexOf('tool_') === 0) {
            var d = parseInt(action.slice(5), 10);
            if (d === 4) { set_selected({ type: 'katana' }); } else { set_selected({ type: 'arrow', dir: d }); }
            refresh_hover();
            audio.sfx('click');
            return;
        }
        if (action.indexOf('buy_') === 0) { buy_item(action.slice(4)); return; }
    }

    return {
        rand_seed: rand_seed,
        seed_from_hash: seed_from_hash,
        load_save: load_save,
        persist: persist,
        toggle_sound: toggle_sound,
        toggle_timer: toggle_timer,
        cycle_render_quality: cycle_render_quality,
        activate: activate,
        do_reset_save: do_reset_save,
        buy_item: buy_item
    };
}
