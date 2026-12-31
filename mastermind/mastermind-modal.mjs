import { is_newer_version, load_last_version_seen, save_last_version_seen } from './mastermind-version.mjs';
import { MASTERMIND_VERSION, RELEASE_NOTES, filter_release_notes } from './mastermind-release-notes.mjs';

var MODAL_OVERLAY_IDS = ['release-notes-modal'];

export function open_modal_overlay() {
    if (typeof document === 'undefined') {
        return null;
    }
    for (var i = 0; i < MODAL_OVERLAY_IDS.length; i++) {
        var overlay = document.getElementById(MODAL_OVERLAY_IDS[i]);
        if (overlay && !overlay.classList.contains('hidden')) {
            return overlay;
        }
    }
    return null;
}

export function any_modal_open() {
    return open_modal_overlay() !== null;
}

export function is_hidden(el) {
    var node = el;
    while (node) {
        if (node.classList && node.classList.contains('hidden')) {
            return true;
        }
        node = node.parentElement;
    }
    return false;
}

export function modal_focusables(overlay) {
    var els = overlay.querySelectorAll('button, input, select, a[href], [tabindex="0"]');
    var items = [];
    for (var i = 0; i < els.length; i++) {
        if (!els[i].disabled && !is_hidden(els[i])) {
            items.push(els[i]);
        }
    }
    return items;
}

export var modal_last_focus = null;

export function open_modal(overlay, focus_target) {
    modal_last_focus = document.activeElement;
    overlay.classList.remove('hidden');
    document.body.classList.add('modal-open');
    (focus_target || overlay.querySelector('.modal')).focus();
}

export function close_modal(overlay) {
    overlay.classList.add('hidden');
    if (!open_modal_overlay()) {
        document.body.classList.remove('modal-open');
    }
    var target = modal_last_focus;
    modal_last_focus = null;
    if (target && target !== document.body && document.contains(target) && !is_hidden(target)) {
        target.focus();
        return;
    }
    var fallback = document.getElementById('main-content');
    if (fallback && typeof fallback.focus === 'function') {
        fallback.focus();
    }
}

export function on_modal_keydown(event) {
    var overlay = open_modal_overlay();
    if (!overlay) {
        return;
    }
    if (event.key === 'Escape') {
        event.preventDefault();
        event.stopImmediatePropagation();
        close_release_notes_modal();
        return;
    }
    if (event.key !== 'Tab') {
        return;
    }
    var items = modal_focusables(overlay);
    if (items.length === 0) {
        return;
    }
    var first = items[0];
    var last = items[items.length - 1];
    var active = document.activeElement;
    var inside = items.indexOf(active) !== -1;
    if (event.shiftKey && (!inside || active === first)) {
        event.preventDefault();
        last.focus();
    } else if (!event.shiftKey && (!inside || active === last)) {
        event.preventDefault();
        first.focus();
    }
}

function wire_backdrop(id, close_fn) {
    var overlay = document.getElementById(id);
    if (!overlay) {
        return;
    }
    overlay.addEventListener('click', function(event) {
        if (event.target === this) {
            close_fn();
        }
    });
}

export function build_release_notes_content(shown, fresh_versions) {
    var content = document.getElementById('release-notes-content');
    content.textContent = '';
    for (var i = 0; i < shown.length; i++) {
        var entry = shown[i];
        var section = document.createElement('section');
        section.className = 'release-notes-entry';
        var heading = document.createElement('h3');
        heading.className = 'release-notes-version';
        var fresh = fresh_versions && fresh_versions.indexOf(entry.version) !== -1;
        heading.textContent = fresh ? entry.version + ' ' : entry.version;
        if (fresh) {
            var badge = document.createElement('span');
            badge.className = 'release-notes-new';
            badge.textContent = 'Nouveau';
            heading.appendChild(badge);
        }
        section.appendChild(heading);
        var list = document.createElement('ul');
        list.className = 'release-notes-list';
        for (var j = 0; j < entry.notes.length; j++) {
            var item = document.createElement('li');
            item.textContent = entry.notes[j];
            list.appendChild(item);
        }
        section.appendChild(list);
        content.appendChild(section);
    }
}

export function open_release_notes_modal() {
    var shown = filter_release_notes(RELEASE_NOTES, load_last_version_seen());
    var fresh = shown.map(function(entry) { return entry.version; });
    if (shown.length > 0) {
        save_last_version_seen(shown[0].version);
    } else if (RELEASE_NOTES.length > 0) {
        shown = [RELEASE_NOTES[0]];
        fresh = [];
    } else {
        return [];
    }
    build_release_notes_content(shown, fresh);
    open_modal(document.getElementById('release-notes-modal'),
        document.getElementById('release-notes-content'));
    return shown;
}

export function update_notes_link() {
    var link = document.getElementById('btn-release-notes');
    if (!link) {
        return;
    }
    var unseen = is_newer_version(MASTERMIND_VERSION, load_last_version_seen());
    link.classList.toggle('has-news', unseen);
    link.setAttribute('aria-label', unseen ? 'Nouveautés, non lues' : 'Nouveautés');
}

export function close_release_notes_modal() {
    update_notes_link();
    close_modal(document.getElementById('release-notes-modal'));
}

export function boot_release_notes() {
    if (typeof document === 'undefined' || globalThis.__MASTERMIND_NO_BOOT__) {
        return;
    }
    var link = document.getElementById('btn-release-notes');
    if (!link) {
        return;
    }
    update_notes_link();
    link.addEventListener('click', open_release_notes_modal);
    var close = document.getElementById('btn-close-release-notes');
    if (close) {
        close.addEventListener('click', close_release_notes_modal);
    }
    document.addEventListener('keydown', on_modal_keydown, true);
    wire_backdrop('release-notes-modal', close_release_notes_modal);
}
