/**
 * ShiftWork clocks by pfaivre
 *
 * Small library for displaying multiple analog clocks in a page with shift work highlight.
 *
 * Example of usage:
 *
 *     <link rel="stylesheet" href="shiftwork_clocks.css">
 *
 *     <div id="Toronto" class="shiftwork_clock"
 *          data-timezone="America/Toronto"
 *          data-day-start="9" data-day-end="17">
 *     <div id="Paris" class="shiftwork_clock"
 *          data-timezone="Europe/Paris"
 *          data-day-start="9" data-day-end="17">
 *
 *     <script type="module" src="shiftwork_clocks.mjs"></script>
 */

export var clocks = [];

export var DEFAULT_CLOCKS = [
    { label: "Toronto",   timezone: "America/Toronto",  dayStart: 9,  dayEnd: 17 },
    { label: "New-York",  timezone: "America/New_York", dayStart: 9,  dayEnd: 17 },
    { label: "London",    timezone: "Europe/London",    dayStart: 9,  dayEnd: 17 },
    { label: "Paris",     timezone: "Europe/Paris",     dayStart: 9,  dayEnd: 17 },
    { label: "Nicosia",   timezone: "Europe/Nicosia",   dayStart: 9,  dayEnd: 17 },
    { label: "Singapore", timezone: "Asia/Singapore",   dayStart: 9,  dayEnd: 17 },
    { label: "Manila",    timezone: "Asia/Manila",      dayStart: 16, dayEnd: 0  }
];

// Auto-boot in browser; tests strip exports with mjsToClassic and inject stubs.
if (typeof document !== 'undefined' && !globalThis.__SHIFTWORK_CLOCKS_NO_BOOT__) {
    initialize_page();
    wire_new_clock_modal();
    wire_clock_drag();
    // Wire buttons that previously used inline onclick handlers
    var addBtn = document.getElementById('add_clock_btn');
    if (addBtn) { addBtn.addEventListener('click', open_new_clock_modal); }
    var resetBtn = document.getElementById('reset_button');
    if (resetBtn) { resetBtn.addEventListener('click', reset_clocks); }
}


export function clock_id(label) {
    return label.replace(/[^A-Za-z0-9]+/g, "_");
}

export function default_clocks() {
    return DEFAULT_CLOCKS.map(function (c) {
        return { id: clock_id(c.label), label: c.label, timezone: c.timezone,
                 dayStart: c.dayStart, dayEnd: c.dayEnd };
    });
}

export function save_clocks() {
    localStorage.setItem("shiftwork-clocks", JSON.stringify(clocks));
}

export function load_clocks() {
    var stored = null;
    try {
        stored = JSON.parse(localStorage.getItem("shiftwork-clocks"));
    } catch (e) {
        stored = null;
    }
    if (!Array.isArray(stored)) {
        return default_clocks();
    }
    // Keep only well-formed entries so one bad record can't break page init
    return stored.filter(function (c) {
        return c && typeof c.id === "string" &&
            typeof c.label === "string" && typeof c.timezone === "string";
    });
}

export function initialize_page() {
    // Fetch clocks from storage, seeding the defaults on first visit
    clocks = load_clocks();
    if (localStorage.getItem("shiftwork-clocks") === null) {
        save_clocks();
    }

    clocks.forEach(function (c) { add_clock_section(c); });
}

// Build the DOM section for one clock and start its timer. Returns the section.
// One clock card: a list item holding the title, the clock face (an
// interactive button, so focusable elements keep an interactive role —
// Firefox a11y check) and its remove button.
export function add_clock_section(c) {
    var main_content_el = document.getElementById('main-content');
    var section_el = document.createElement("div");
    section_el.classList.add("section");
    section_el.setAttribute("role", "listitem");
    var title_el = document.createElement("h2");
    title_el.classList.add("title");
    title_el.textContent = c.label;
    var close_button_el = document.createElement("button");
    close_button_el.classList.add("close_button");
    close_button_el.type = "button";
    close_button_el.onclick = function () { remove_clock(c.id); };
    close_button_el.title = "Remove the " + c.label + " clock";
    close_button_el.setAttribute("aria-label", "Remove the " + c.label + " clock");
    close_button_el.textContent = "×";
    var clock_el = document.createElement("div");
    clock_el.classList.add("shiftwork_clock");
    clock_el.id = c.id;
    clock_el.dataset.label = c.label;
    clock_el.dataset.timezone = c.timezone;
    clock_el.dataset.dayStart = c.dayStart;
    clock_el.dataset.dayEnd = c.dayEnd;
    // the clock face is the card's button: Enter/Space opens the action
    // panel, arrows reorder (handled in wire_clock_drag)
    clock_el.setAttribute("role", "button");
    clock_el.tabIndex = 0;
    clock_el.setAttribute("aria-label", c.label + " clock");
    section_el.append(title_el, clock_el, close_button_el);
    main_content_el.insertBefore(section_el, document.getElementById("add_clock_button"));

    initialize_shiftwork_clock(clock_el.id, clock_el.dataset.timezone);
    return section_el;
}

export function add_clock(label, timezone, dayStart, dayEnd) {
    var id = clock_id(label);
    if (clocks.some(function (c) { return c.id === id; })) {
        console.log("A clock already exists with the ID " + id + " (" + label + ")");
        return;
    }
    var old_rects = capture_section_rects();
    var c = { id: id, label: label, timezone: timezone, dayStart: dayStart, dayEnd: dayEnd };
    clocks.push(c);
    save_clocks();

    var section_el = add_clock_section(c);
    // the new clock pops in while the existing ones glide to their new spots
    flip_animate_sections(old_rects);
    animate_section_appear(section_el);
    announce_clock('Clock added: ' + label);
}

export function remove_clock(id) {
    var old_rects = capture_section_rects();
    var removed = clocks.filter(function (c) { return c.id === id; })[0];
    clocks = clocks.filter(function (c) { return c.id !== id; });
    save_clocks();

    var clock_el = document.getElementById(id);
    if (clock_el) {
        clock_el.parentElement.remove();
    }
    // the remaining clocks glide together to close the gap
    flip_animate_sections(old_rects);
    if (removed) {
        announce_clock('Clock removed: ' + removed.label);
    }
}

export function reset_clocks() {
    localStorage.removeItem("shiftwork-clocks");
    clock_sections().forEach(function (s) { s.remove(); });
    initialize_page();
    announce_clock('Clocks reset to the defaults');
}

// ---------- New-clock pop-up ----------
// Same mechanism as the digital-clocks app: pick the time zone from a list
// (no free text), the name defaults to the zone's city until the user edits
// it manually, plus the shift day hours that drive the day/night highlight.

export var new_clock_name_touched = false;

export function city_from_timezone(time_zone) {
    // "America/New_York" -> "New York"
    return time_zone.split("/").pop().replace(/_/g, " ");
}

export function supported_timezones() {
    if (window.Intl && typeof Intl.supportedValuesOf === "function") {
        return Intl.supportedValuesOf("timeZone");
    }
    // Fallback for older browsers: a few common zones
    return ["UTC", "Europe/London", "Europe/Paris", "Europe/Nicosia",
            "America/New_York", "America/Toronto", "Asia/Singapore",
            "Asia/Manila", "Australia/Sydney", "Pacific/Auckland"];
}

export function fill_hour_select(select, selected) {
    for (var h = 0; h < 24; h++) {
        var opt = document.createElement("option");
        opt.value = String(h);
        opt.textContent = h + ":00";
        if (h === selected) {
            opt.selected = true;
        }
        select.appendChild(opt);
    }
}

export function sync_new_clock_name() {
    // Keep the default city name in step with the zone until the user types
    if (new_clock_name_touched) {
        return;
    }
    document.getElementById("new-clock-name").value =
        city_from_timezone(document.getElementById("new-clock-timezone").value);
}

// The element that had focus before the dialog opened, so close restores it
export var modal_last_focus = null;

export function open_new_clock_modal() {
    var select = document.getElementById("new-clock-timezone");
    if (select.options.length === 0) {
        supported_timezones().forEach(function (tz) {
            var opt = document.createElement("option");
            opt.value = tz;
            opt.textContent = city_from_timezone(tz) + " (" + tz + ")";
            select.appendChild(opt);
        });
    }
    var day_start = document.getElementById("new-clock-day-start");
    if (day_start.options.length === 0) {
        fill_hour_select(day_start, 9);
        fill_hour_select(document.getElementById("new-clock-day-end"), 17);
    }
    // Pre-select the visitor's local zone when it is in the list
    var local_tz = "";
    try {
        local_tz = Intl.DateTimeFormat().resolvedOptions().timeZone || "";
    } catch (e) { /* keep the fallback below */ }
    if (local_tz && select.querySelector('option[value="' + local_tz + '"]')) {
        select.value = local_tz;
    } else {
        select.value = "Europe/Paris";
    }
    new_clock_name_touched = false;
    sync_new_clock_name();
    var overlay = document.getElementById("new-clock-modal");
    overlay.classList.remove("hidden");
    modal_last_focus = document.activeElement;
    // move focus into the dialog (the .modal card has tabindex=-1)
    var card = overlay.querySelector(".modal");
    if (card) {
        card.focus();
    }
}

export function close_new_clock_modal() {
    document.getElementById("new-clock-modal").classList.add("hidden");
    // hand focus back to the control that opened the dialog
    if (modal_last_focus && modal_last_focus !== document.body && modal_last_focus.focus) {
        modal_last_focus.focus();
    }
    modal_last_focus = null;
}

export function on_add_new_clock() {
    var time_zone = document.getElementById("new-clock-timezone").value;
    var label = document.getElementById("new-clock-name").value.trim();
    if (label === "") {
        label = city_from_timezone(time_zone);
    }
    label = label.substring(0, 32);
    var dayStart = parseInt(document.getElementById("new-clock-day-start").value, 10);
    var dayEnd = parseInt(document.getElementById("new-clock-day-end").value, 10);
    close_new_clock_modal();
    add_clock(label, time_zone, dayStart, dayEnd);
}

export function wire_new_clock_modal() {
    document.getElementById("new-clock-timezone").addEventListener("change", sync_new_clock_name);
    document.getElementById("new-clock-name").addEventListener("input", function () {
        new_clock_name_touched = true;
    });
    document.getElementById("btn-add-new-clock").addEventListener("click", on_add_new_clock);
    document.getElementById("btn-cancel-new-clock").addEventListener("click", close_new_clock_modal);
    // close the pop-up by clicking the backdrop or pressing Escape; keep Tab
    // focus cycling inside the open dialog
    document.getElementById("new-clock-modal").addEventListener("click", function (event) {
        if (event.target === this) {
            close_new_clock_modal();
        }
    });
    document.addEventListener("keydown", function (event) {
        var overlay = document.getElementById("new-clock-modal");
        if (overlay.classList.contains("hidden")) {
            return;
        }
        if (event.key === "Escape") {
            close_new_clock_modal();
            return;
        }
        if (event.key !== "Tab") {
            return;
        }
        var els = overlay.querySelectorAll("button, input, select, a[href]");
        var items = [];
        for (var i = 0; i < els.length; i++) {
            if (!els[i].disabled) {
                items.push(els[i]);
            }
        }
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
    });
}

// ---------- Animations ----------
// FLIP: snapshot section positions before a DOM change, then glide each
// section from its old spot to its new one. Skipped when the user prefers
// reduced motion or the browser has no Web Animations API.

export function animations_enabled() {
    return typeof window !== 'undefined' && window.matchMedia &&
        !window.matchMedia('(prefers-reduced-motion: reduce)').matches &&
        typeof Element !== 'undefined' && typeof Element.prototype.animate === 'function';
}

export function capture_section_rects() {
    var rects = new Map();
    clock_sections().forEach(function (s) {
        var r = s.getBoundingClientRect();
        rects.set(s, { left: r.left, top: r.top });
    });
    return rects;
}

export function flip_animate_sections(old_rects) {
    if (!animations_enabled()) {
        return;
    }
    clock_sections().forEach(function (s) {
        var old = old_rects.get(s);
        if (!old) {
            return;
        }
        var now = s.getBoundingClientRect();
        var dx = old.left - now.left;
        var dy = old.top - now.top;
        if (dx !== 0 || dy !== 0) {
            s.animate(
                [{ transform: 'translate(' + dx + 'px, ' + dy + 'px)' },
                 { transform: 'translate(0px, 0px)' }],
                { duration: 200, easing: 'ease-out' }
            );
        }
    });
}

export function animate_section_appear(section_el) {
    if (!animations_enabled()) {
        return;
    }
    section_el.animate(
        [{ opacity: 0, transform: 'scale(0.8)' }, { opacity: 1, transform: 'scale(1)' }],
        { duration: 200, easing: 'ease-out' }
    );
}

// ---------- Drag & drop: drag a clock to reorder it ----------
// Pointer events (not HTML5 drag & drop) so it works with touch too.

export var clock_drag = null;      // { section, startX, startY, active, ghost, target }
export var CLOCK_DRAG_THRESHOLD_PX = 6;

// Clock sections in DOM order (the add-button section holds no clock)
export function clock_sections() {
    var els = document.querySelectorAll('#main-content > .section');
    var out = [];
    for (var i = 0; i < els.length; i++) {
        if (els[i].querySelector('.shiftwork_clock')) {
            out.push(els[i]);
        }
    }
    return out;
}

export function on_clock_pointer_down(event) {
    if (event.button !== 0) {
        return;
    }
    var section = event.target.closest ? event.target.closest('.section') : null;
    if (!section || !section.querySelector('.shiftwork_clock')) {
        return; // the add-button section is not draggable
    }
    if (event.target.closest('.close_button')) {
        return; // let the close button work normally
    }
    clock_drag = {
        section: section,
        startX: event.clientX,
        startY: event.clientY,
        active: false,
        ghost: null,
        target: null
    };
}

export function start_clock_drag_ghost(event) {
    var ghost = document.createElement('div');
    ghost.id = 'drag-ghost';
    // purely visual drag clone: keep it out of the accessibility tree
    ghost.setAttribute('aria-hidden', 'true');
    ghost.appendChild(clock_drag.section.querySelector('.shiftwork_clock').cloneNode(true));
    document.body.appendChild(ghost);
    clock_drag.ghost = ghost;
    move_clock_drag_ghost(event);
    clock_drag.section.classList.add('dragging');
}

export function move_clock_drag_ghost(event) {
    clock_drag.ghost.style.left = (event.clientX + 10) + 'px';
    clock_drag.ghost.style.top = (event.clientY + 10) + 'px';
}

// Clock section under the pointer: { section, before } — before=true inserts
// the dragged clock in front of it, false right after it.
export function clock_drop_target_at(x, y) {
    var el = document.elementFromPoint(x, y);
    while (el && el !== document.body) {
        if (el.classList && el.classList.contains('section') &&
            el.querySelector('.shiftwork_clock') && el !== clock_drag.section) {
            var r = el.getBoundingClientRect();
            return { section: el, before: x < r.left + r.width / 2 };
        }
        el = el.parentElement;
    }
    return null;
}

export function clear_clock_drop_highlights() {
    var els = document.querySelectorAll('.section.drop-before, .section.drop-after');
    for (var i = 0; i < els.length; i++) {
        els[i].classList.remove('drop-before');
        els[i].classList.remove('drop-after');
    }
}

export function highlight_clock_drop_target(target) {
    clear_clock_drop_highlights();
    if (target) {
        target.section.classList.add(target.before ? 'drop-before' : 'drop-after');
    }
}

export function on_clock_pointer_move(event) {
    if (!clock_drag) {
        return;
    }
    if (!clock_drag.active) {
        if (Math.abs(event.clientX - clock_drag.startX) < CLOCK_DRAG_THRESHOLD_PX &&
            Math.abs(event.clientY - clock_drag.startY) < CLOCK_DRAG_THRESHOLD_PX) {
            return;
        }
        clock_drag.active = true;
        start_clock_drag_ghost(event);
    }
    move_clock_drag_ghost(event);
    clock_drag.target = clock_drop_target_at(event.clientX, event.clientY);
    highlight_clock_drop_target(clock_drag.target);
}

export function apply_clock_drop() {
    var target = clock_drag.target;
    if (!target) {
        return;
    }
    var old_rects = capture_section_rects();
    var main = document.getElementById('main-content');
    if (target.before) {
        main.insertBefore(clock_drag.section, target.section);
    } else {
        main.insertBefore(clock_drag.section,
            target.section.nextSibling || document.getElementById('add_clock_button'));
    }
    persist_clock_order();
    flip_animate_sections(old_rects);
}

// Reorder the stored clocks to match the DOM order
export function persist_clock_order() {
    var by_id = {};
    clocks.forEach(function (c) { by_id[c.id] = c; });
    clocks = clock_sections().map(function (s) {
        return by_id[s.querySelector('.shiftwork_clock').id];
    });
    save_clocks();
}

export function cleanup_clock_drag() {
    if (clock_drag.ghost) {
        clock_drag.ghost.remove();
    }
    clock_drag.section.classList.remove('dragging');
    clear_clock_drop_highlights();
    clock_drag = null;
}

export function on_clock_pointer_up() {
    if (!clock_drag) {
        return;
    }
    if (clock_drag.active) {
        apply_clock_drop();
        // the click that follows a drag must not open the action panel
        suppress_clock_click = true;
        setTimeout(function () { suppress_clock_click = false; }, 0);
    }
    cleanup_clock_drag();
}

// ---------- Click-to-reveal remove button (hover-capable devices) ----------

// Reveal the × of the clicked clock card only; clicking the same card again
// (or anywhere outside the cards, or Escape) hides it again.
export function toggle_close_open(section) {
    var was_open = section.classList.contains('close-open');
    clear_close_open();
    if (!was_open) {
        section.classList.add('close-open');
    }
}

export function clear_close_open() {
    var open = document.querySelectorAll('.section.close-open');
    for (var i = 0; i < open.length; i++) {
        open[i].classList.remove('close-open');
    }
}

export function wire_clock_drag() {
    document.getElementById('main-content').addEventListener('pointerdown', on_clock_pointer_down);
    document.addEventListener('pointermove', on_clock_pointer_move);
    document.addEventListener('pointerup', on_clock_pointer_up);
    document.addEventListener('pointercancel', on_clock_pointer_up);
    // keyboard alternative to drag & drop: focus a clock, then
    // ArrowLeft / ArrowRight moves it one slot in that direction;
    // Enter / Space opens the action panel (same as tapping on touch)
    document.getElementById('main-content').addEventListener('keydown', function (event) {
        var section = event.target.closest ? event.target.closest('.section') : null;
        if (!section || !section.querySelector('.shiftwork_clock')) {
            return;
        }
        if (event.target.closest('.close_button')) {
            return; // let the button keep its normal keys
        }
        if (event.key === 'Enter' || event.key === ' ') {
            event.preventDefault();
            show_clock_actions(section);
            return;
        }
        if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') {
            return;
        }
        event.preventDefault();
        move_clock_section(section, event.key === 'ArrowLeft' ? -1 : 1);
    });
    // click a clock to reveal its remove button (cards get .close-open);
    // on touch there is no hover, so a tap opens the bottom action panel
    document.getElementById('main-content').addEventListener('click', function (event) {
        if (suppress_clock_click) {
            return; // the click that follows a drag must not toggle anything
        }
        if (event.target.closest('.close_button') || event.target.closest('.add_button')) {
            return;
        }
        var section = event.target.closest ? event.target.closest('.section') : null;
        if (!section || !section.querySelector('.shiftwork_clock')) {
            return;
        }
        if (window.matchMedia && window.matchMedia('(hover: none)').matches) {
            show_clock_actions(section);
        } else {
            toggle_close_open(section);
        }
    });
    document.addEventListener('click', function (event) {
        var panel = document.getElementById('clock-actions');
        if (panel && !panel.classList.contains('hidden') &&
            !(event.target.closest && (event.target.closest('#clock-actions') || event.target.closest('.section')))) {
            hide_clock_actions();
        }
        // a click outside the clock cards hides any revealed remove button
        if (!(event.target.closest && event.target.closest('.section'))) {
            clear_close_open();
        }
    });
    document.addEventListener('keydown', function (event) {
        if (event.key === 'Escape') {
            hide_clock_actions();
            clear_close_open();
        }
    });
    document.getElementById('btn-remove-clock').addEventListener('click', function () {
        if (action_clock_id) {
            remove_clock(action_clock_id);
        }
        hide_clock_actions();
    });
}

// ---------- Bottom action panel (touch): remove the tapped clock ----------

export var action_clock_id = null;
export var action_return_focus = null;
export var suppress_clock_click = false; // set after a drag so its click is ignored

export function show_clock_actions(section) {
    var panel = document.getElementById('clock-actions');
    var btn = document.getElementById('btn-remove-clock');
    if (!panel || !btn) {
        return;
    }
    var clock_el = section.querySelector('.shiftwork_clock');
    action_clock_id = clock_el ? clock_el.id : null;
    var label = clock_el ? clock_el.dataset.label : '';
    btn.textContent = 'Remove the ' + label + ' clock';
    btn.setAttribute('aria-label', 'Remove the ' + label + ' clock');
    action_return_focus = document.activeElement;
    panel.classList.remove('hidden');
    btn.focus();
}

export function hide_clock_actions() {
    var panel = document.getElementById('clock-actions');
    if (!panel || panel.classList.contains('hidden')) {
        return;
    }
    panel.classList.add('hidden');
    action_clock_id = null;
    if (action_return_focus && action_return_focus !== document.body && action_return_focus.focus &&
        (!document.contains || document.contains(action_return_focus))) {
        action_return_focus.focus();
    }
    action_return_focus = null;
}

// Quiet live-region echo of clock actions for screen readers
export function announce_clock(msg) {
    var el = document.getElementById('clock-echo');
    if (el) {
        el.textContent = msg;
    }
}

// Move a clock card one slot left (dir=-1) or right (dir=+1) and persist
export function move_clock_section(section, dir) {
    var sections = clock_sections();
    var i = sections.indexOf(section);
    var j = i + dir;
    if (i === -1 || j < 0 || j >= sections.length) {
        return;
    }
    var main = document.getElementById('main-content');
    var old_rects = capture_section_rects();
    var focus_el = section.querySelector('.shiftwork_clock');
    var was_focused = focus_el && document.activeElement === focus_el;
    if (dir < 0) {
        main.insertBefore(section, sections[j]);
    } else {
        main.insertBefore(section,
            sections[j].nextSibling || document.getElementById('add_clock_button'));
    }
    persist_clock_order();
    flip_animate_sections(old_rects);
    if (was_focused && focus_el && focus_el.focus) {
        focus_el.focus();
    }
    var label = section.querySelector('.shiftwork_clock').dataset.label;
    announce_clock(label + ' moved to position ' + (j + 1) + ' of ' + sections.length);
}


export function initialize_shiftwork_clock(id, time_zone) {
    var clockEl = document.getElementById(id);

    // Populate the elements inside of the clock div
    var dot = document.createElement("div");
    dot.classList.add("dot");
    var dot2 = document.createElement("div");
    dot2.classList.add("dot2");
    var dot3 = document.createElement("div");
    dot3.classList.add("dot3");
    var info_time = document.createElement("div");
    info_time.classList.add("info", "time");
    var hour_hand = document.createElement("div");
    hour_hand.classList.add("hour-hand");
    var hour_hand_handle = document.createElement("div");
    hour_hand_handle.classList.add("hour-hand-handle");
    var h_3 = document.createElement("span");
    h_3.classList.add("h_3");
    h_3.append("3");
    var h_6 = document.createElement("span");
    h_6.classList.add("h_6");
    h_6.append("6");
    var h_9 = document.createElement("span");
    h_9.classList.add("h_9");
    h_9.append("9");
    var h_12 = document.createElement("span");
    h_12.classList.add("h_12");
    h_12.append("12");
    var h_15 = document.createElement("span");
    h_15.classList.add("h_15");
    h_15.append("15");
    var h_18 = document.createElement("span");
    h_18.classList.add("h_18");
    h_18.append("18");
    var h_21 = document.createElement("span");
    h_21.classList.add("h_21");
    h_21.append("21");
    var h_0 = document.createElement("span");
    h_0.classList.add("h_0");
    h_0.append("0");
    var dialLines = document.createElement("div");
    dialLines.classList.add("diallines");

    clockEl.append(dot, dot2, dot3, dialLines, info_time,
        hour_hand, hour_hand_handle, h_3, h_6, h_9, h_12, h_15, h_18, h_21, h_0);

    // Position each of the dial lines around the clock
    for (var i = 1; i <= 24; i++) {
        var line = document.createElement("div");
        line.classList.add("dialline");
        line.style.transform = `rotate(${15*i}deg)`;
        dialLines.appendChild(line);
    }

    // First immediate update, i.e. when page loads
    update_shiftwork_clock(id, time_zone);

    // Programmed update every x milliseconds
    setInterval(function () {
        update_shiftwork_clock(id, time_zone);
    }, 10000);
}


export function update_shiftwork_clock(id, time_zone) {
    var clockEl = document.getElementById(id);

    var d;
    if (time_zone) {
        var sys_date = new Date().toLocaleString("en-US", { timeZone: time_zone });
        d = new Date(sys_date);
    } else {
        d = new Date();
    }

    // d = new Date(2025, 9, 10, 0, 0, 0);  // For hand position debugging

    var h = d.getHours(),  // Hours 0-23
        m = d.getMinutes(),  // Minutes 0-59
        date = d.getDate(),  // Day number in the month 1-31
        month = d.getMonth() + 1,  // Month number 1-12
        year = d.getFullYear(),

        hDeg = h * 30 + m * (360 / 720), // Hours handle degrees in a 12h clock

        hEl = clockEl.querySelector('.hour-hand'),
        hhEl = clockEl.querySelector('.hour-hand-handle'),
        timeupEl = clockEl.querySelector('.time');

    // Rotate the hand
    hEl.style.transform = `rotate(${hDeg/2}deg)`;
    hhEl.style.transform = `rotate(${hDeg/2}deg)`;

    // Set the digital clock value
    timeupEl.textContent = `${h.toString().padStart(2, "0")}:${m.toString().padStart(2, "0")}`;

    // Move the digital clock depending on the hand position
    if (h > 6 && h < 18) {
        timeupEl.style.top = "32%";
    }
    else {
        timeupEl.style.top = "60%";
    }

    // Position the day time on the clock
    var day_start_degrees = clockEl.dataset.dayStart * 15;
    var day_end_degrees = clockEl.dataset.dayEnd * 15;

    if (typeof day_start_degrees !== 'undefined' && typeof day_end_degrees !== 'undefined') {
        // When the day time does not cross midnight
        if (day_start_degrees < day_end_degrees) {
            clockEl.style.background = `
                conic-gradient(
                    rgb(var(--clock-night-color)) 0,
                    rgb(var(--clock-night-color)) ${day_start_degrees}deg,
                    rgb(var(--clock-day-color)) ${day_start_degrees}deg,
                    rgb(var(--clock-day-color)) ${day_end_degrees}deg,
                    rgb(var(--clock-night-color)) ${day_end_degrees}deg,
                    rgb(var(--clock-night-color)) 360deg
                )
                no-repeat`;
        }
        // When the day time crosses midnight
        else {
            clockEl.style.background = `
                conic-gradient(
                    rgb(var(--clock-day-color)) 0,
                    rgb(var(--clock-day-color)) ${day_end_degrees}deg,
                    rgb(var(--clock-night-color)) ${day_end_degrees}deg,
                    rgb(var(--clock-night-color)) ${day_start_degrees}deg,
                    rgb(var(--clock-day-color)) ${day_start_degrees}deg,
                    rgb(var(--clock-day-color)) 360deg
                )
                no-repeat`;
        }
    }
    else {
        // Fallback for when the data is not set in the HTML
        clockEl.style.backgroundColor = "rgb(var(--clock-day-color))";
    }
}
