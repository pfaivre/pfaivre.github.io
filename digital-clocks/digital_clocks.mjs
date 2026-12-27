/**
 * Digital clocks by pfaivre
 */

// Credit: @valdeci https://stackoverflow.com/questions/14733374/how-to-generate-an-md5-hash-from-a-string-in-javascript-node-js
export var MD5 = function(d){var r = M(V(Y(X(d),8*d.length)));return r.toLowerCase()};function M(d){for(var _,m="0123456789ABCDEF",f="",r=0;r<d.length;r++)_=d.charCodeAt(r),f+=m.charAt(_>>>4&15)+m.charAt(15&_);return f}function X(d){for(var _=Array(d.length>>2),m=0;m<_.length;m++)_[m]=0;for(m=0;m<8*d.length;m+=8)_[m>>5]|=(255&d.charCodeAt(m/8))<<m%32;return _}function V(d){for(var _="",m=0;m<32*d.length;m+=8)_+=String.fromCharCode(d[m>>5]>>>m%32&255);return _}function Y(d,_){d[_>>5]|=128<<_%32,d[14+(_+64>>>9<<4)]=_;for(var m=1732584193,f=-271733879,r=-1732584194,i=271733878,n=0;n<d.length;n+=16){var h=m,t=f,g=r,e=i;f=md5_ii(f=md5_ii(f=md5_ii(f=md5_ii(f=md5_hh(f=md5_hh(f=md5_hh(f=md5_hh(f=md5_gg(f=md5_gg(f=md5_gg(f=md5_gg(f=md5_ff(f=md5_ff(f=md5_ff(f=md5_ff(f,r=md5_ff(r,i=md5_ff(i,m=md5_ff(m,f,r,i,d[n+0],7,-680876936),f,r,d[n+1],12,-389564586),m,f,d[n+2],17,606105819),i,m,d[n+3],22,-1044525330),r=md5_ff(r,i=md5_ff(i,m=md5_ff(m,f,r,i,d[n+4],7,-176418897),f,r,d[n+5],12,1200080426),m,f,d[n+6],17,-1473231341),i,m,d[n+7],22,-45705983),r=md5_ff(r,i=md5_ff(i,m=md5_ff(m,f,r,i,d[n+8],7,1770035416),f,r,d[n+9],12,-1958414417),m,f,d[n+10],17,-42063),i,m,d[n+11],22,-1990404162),r=md5_ff(r,i=md5_ff(i,m=md5_ff(m,f,r,i,d[n+12],7,1804603682),f,r,d[n+13],12,-40341101),m,f,d[n+14],17,-1502002290),i,m,d[n+15],22,1236535329),r=md5_gg(r,i=md5_gg(i,m=md5_gg(m,f,r,i,d[n+1],5,-165796510),f,r,d[n+6],9,-1069501632),m,f,d[n+11],14,643717713),i,m,d[n+0],20,-373897302),r=md5_gg(r,i=md5_gg(i,m=md5_gg(m,f,r,i,d[n+5],5,-701558691),f,r,d[n+10],9,38016083),m,f,d[n+15],14,-660478335),i,m,d[n+4],20,-405537848),r=md5_gg(r,i=md5_gg(i,m=md5_gg(m,f,r,i,d[n+9],5,568446438),f,r,d[n+14],9,-1019803690),m,f,d[n+3],14,-187363961),i,m,d[n+8],20,1163531501),r=md5_gg(r,i=md5_gg(i,m=md5_gg(m,f,r,i,d[n+13],5,-1444681467),f,r,d[n+2],9,-51403784),m,f,d[n+7],14,1735328473),i,m,d[n+12],20,-1926607734),r=md5_hh(r,i=md5_hh(i,m=md5_hh(m,f,r,i,d[n+5],4,-378558),f,r,d[n+8],11,-2022574463),m,f,d[n+11],16,1839030562),i,m,d[n+14],23,-35309556),r=md5_hh(r,i=md5_hh(i,m=md5_hh(m,f,r,i,d[n+1],4,-1530992060),f,r,d[n+4],11,1272893353),m,f,d[n+7],16,-155497632),i,m,d[n+10],23,-1094730640),r=md5_hh(r,i=md5_hh(i,m=md5_hh(m,f,r,i,d[n+13],4,681279174),f,r,d[n+0],11,-358537222),m,f,d[n+3],16,-722521979),i,m,d[n+6],23,76029189),r=md5_hh(r,i=md5_hh(i,m=md5_hh(m,f,r,i,d[n+9],4,-640364487),f,r,d[n+12],11,-421815835),m,f,d[n+15],16,530742520),i,m,d[n+2],23,-995338651),r=md5_ii(r,i=md5_ii(i,m=md5_ii(m,f,r,i,d[n+0],6,-198630844),f,r,d[n+7],10,1126891415),m,f,d[n+14],15,-1416354905),i,m,d[n+5],21,-57434055),r=md5_ii(r,i=md5_ii(i,m=md5_ii(m,f,r,i,d[n+12],6,1700485571),f,r,d[n+3],10,-1894986606),m,f,d[n+10],15,-1051523),i,m,d[n+1],21,-2054922799),r=md5_ii(r,i=md5_ii(i,m=md5_ii(m,f,r,i,d[n+8],6,1873313359),f,r,d[n+15],10,-30611744),m,f,d[n+6],15,-1560198380),i,m,d[n+13],21,1309151649),r=md5_ii(r,i=md5_ii(i,m=md5_ii(m,f,r,i,d[n+4],6,-145523070),f,r,d[n+11],10,-1120210379),m,f,d[n+2],15,718787259),i,m,d[n+9],21,-343485551),m=safe_add(m,h),f=safe_add(f,t),r=safe_add(r,g),i=safe_add(i,e)}return Array(m,f,r,i)}function md5_cmn(d,_,m,f,r,i){return safe_add(bit_rol(safe_add(safe_add(_,d),safe_add(f,i)),r),m)}function md5_ff(d,_,m,f,r,i,n){return md5_cmn(_&m|~_&f,d,_,r,i,n)}function md5_gg(d,_,m,f,r,i,n){return md5_cmn(_&f|m&~f,d,_,r,i,n)}function md5_hh(d,_,m,f,r,i,n){return md5_cmn(_^m^f,d,_,r,i,n)}function md5_ii(d,_,m,f,r,i,n){return md5_cmn(m^(_|~f),d,_,r,i,n)}function safe_add(d,_){var m=(65535&d)+(65535&_);return(d>>16)+(_>>16)+(m>>16)<<16|65535&m}function bit_rol(d,_){return d<<_|d>>>32-_}

export var STORAGE_KEY = "digital-clocks";
var clocks = {};

// Accessors for tests (ES module exports are read-only live bindings)
export function get_clocks() { return clocks; }
export function set_clocks(v) { clocks = v; }

// Auto-boot in browser; tests strip exports with mjsToClassic and inject stubs.
if (typeof document !== 'undefined' && !globalThis.__DIGITAL_CLOCKS_NO_BOOT__) {
    initialize_page();
    wire_new_clock_modal();
    wire_clock_drag();
    // Wire buttons that previously used inline onclick handlers
    var addBtn = document.getElementById('add_clock_btn');
    if (addBtn) { addBtn.addEventListener('click', open_new_clock_modal); }
    var resetBtn = document.getElementById('reset_button');
    if (resetBtn) { resetBtn.addEventListener('click', reset_clocks); }
}


export function default_clocks() {
    return [
        { "id": `${MD5('Toronto')}`, "label": "Toronto", "timezone": "America/Toronto" },
        { "id": `${MD5('New-York')}`, "label": "New-York", "timezone": "America/New_York" },
        { "id": `${MD5('London')}`, "label": "London", "timezone": "Europe/London" },
        { "id": `${MD5('Paris')}`, "label": "Paris", "timezone": "Europe/Paris", "tags": ["highlight"] },
        { "id": `${MD5('Nicosia')}`, "label": "Nicosia", "timezone": "Europe/Nicosia" },
        { "id": `${MD5('Singapore')}`, "label": "Singapore", "timezone": "Asia/Singapore" },
        { "id": `${MD5('Manila')}`, "label": "Manila", "timezone": "Asia/Manila" }
    ];
}

export function save_clocks() {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(clocks));
}

export function load_clocks() {
    var raw = localStorage.getItem(STORAGE_KEY);
    if (raw === null) {
        // One-time migration from the old unnamespaced key
        raw = localStorage.getItem("clocks");
        if (raw !== null) {
            localStorage.removeItem("clocks");
        }
    }
    var stored = null;
    try {
        stored = JSON.parse(raw);
    } catch (e) {
        stored = null;
    }
    if (!Array.isArray(stored)) {
        return default_clocks();
    }
    // Keep only well-formed entries so one bad record can't break page init.
    // tags is optional, but when present it is load-bearing (make_clock_section
    // and toggle_highlight call array methods on it), so it must be an array
    // of strings.
    return stored.filter(function (c) {
        if (!c || typeof c.id !== "string" ||
            typeof c.label !== "string" || typeof c.timezone !== "string") {
            return false;
        }
        if (c.hasOwnProperty("tags") &&
            (!Array.isArray(c.tags) ||
             !c.tags.every(function (t) { return typeof t === "string"; }))) {
            return false;
        }
        return true;
    });
}

// One clock card: a list item holding the clock face (an interactive button,
// so focusable elements keep an interactive role — Firefox a11y check) and
// its remove button. Shared by initialize_page() and add_clock().
export function make_clock_section(c) {
    var section_el = document.createElement("div");
    section_el.classList.add("section");
    section_el.setAttribute("role", "listitem");
    if (c.hasOwnProperty("tags") && c.tags.includes("highlight")) {
        section_el.classList.add("highlight");
    }
    var close_button_el = document.createElement("button");
    close_button_el.classList.add("close_button");
    close_button_el.type = "button";
    close_button_el.onclick = function () { remove_clock(c.id); };
    close_button_el.title = "Remove the " + c.label + " clock";
    close_button_el.setAttribute("aria-label", "Remove the " + c.label + " clock");
    close_button_el.textContent = "×";
    var clock_el = document.createElement("div");
    clock_el.classList.add("digital_clock");
    clock_el.id = c.id;
    clock_el.dataset.label = c.label;
    clock_el.dataset.timezone = c.timezone;
    // the clock face is the card's button: Enter/Space opens the action
    // panel, arrows reorder (handled in wire_clock_drag)
    clock_el.setAttribute("role", "button");
    clock_el.tabIndex = 0;
    clock_el.setAttribute("aria-label", c.label + " clock");
    section_el.append(clock_el, close_button_el);
    return section_el;
}

export function initialize_page() {
    // Fetch clocks from storage, falling back to the defaults
    clocks = load_clocks();
    if (localStorage.getItem(STORAGE_KEY) === null) {
        save_clocks();
    }

    // Add clocks to the page and activate them
    var main_content_el = document.getElementById('main-content');
    var add_button_el = document.getElementById("add_clock_button");
    clocks.forEach(function (c) {
        var section_el = make_clock_section(c);
        main_content_el.insertBefore(section_el, add_button_el);

        initialize_digital_clock(c.id, c.timezone, c.label);
    });
}


export function initialize_digital_clock(id, time_zone, label) {
    var clockEl = document.getElementById(id);

    // Populate the elements inside of the clock div
    var info_label = document.createElement("div");
    info_label.classList.add("info", "label");
    info_label.textContent = label;
    var info_time = document.createElement("div");
    info_time.classList.add("info", "time");

    clockEl.append(info_label, info_time);

    // First immediate update, i.e. when page loads
    update_digital_clock(id, time_zone);

    // Programmed update every x milliseconds
    setInterval(function () {
        update_digital_clock(id, time_zone);
    }, 10000);
}


export function update_digital_clock(id, time_zone) {
    var clockEl = document.getElementById(id);

    if (clockEl == null) {
        // This is a bug ;)
        // It happens when a clock has been removed; its interval timer continues to run.
        // Have I been lazy and left it there? Maybe.
        // Let's ignore the problem.
        return;
    }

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

        timeEl = clockEl.querySelector('.time');

    // Set the digital clock value
    timeEl.textContent = `${h.toString().padStart(2, "0")}:${m.toString().padStart(2, "0")}`;
}


// New-clock pop-up: pick the time zone from a list (no free text), the name
// defaults to the zone's city until the user edits it manually.
var new_clock_name_touched = false;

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

export function sync_new_clock_name() {
    // Keep the default city name in step with the zone until the user types
    if (new_clock_name_touched) {
        return;
    }
    document.getElementById("new-clock-name").value =
        city_from_timezone(document.getElementById("new-clock-timezone").value);
}

// The element that had focus before the dialog opened, so close restores it
var modal_last_focus = null;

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
    close_new_clock_modal();
    add_clock(MD5(label), label, time_zone);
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
// Pointer events (not HTML5 drag & drop) so it works with touch too. Same
// pattern as the Rummikub tile drag: a ghost follows the pointer, the source
// section is dimmed, the drop target shows a side bar, and the new order is
// stored on drop.

var clock_drag = null;      // { section, startX, startY, active, ghost, target }
var CLOCK_DRAG_THRESHOLD_PX = 6;

// Clock sections in DOM order (the add-button section holds no clock)
export function clock_sections() {
    var els = document.querySelectorAll('#main-content > .section');
    var out = [];
    for (var i = 0; i < els.length; i++) {
        if (els[i].querySelector('.digital_clock')) {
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
    if (!section || !section.querySelector('.digital_clock')) {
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
    ghost.appendChild(clock_drag.section.querySelector('.digital_clock').cloneNode(true));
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
            el.querySelector('.digital_clock') && el !== clock_drag.section) {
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
        return by_id[s.querySelector('.digital_clock').id];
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

// ---------- Double-click highlight ----------

// Toggle the highlight card look on a clock; persisted in the clock's tags
// so it survives reloads (make_clock_section applies it from there).
export function toggle_highlight(section) {
    var clock_el = section.querySelector('.digital_clock');
    if (!clock_el) {
        return;
    }
    var has = !section.classList.contains('highlight');
    if (has) {
        section.classList.add('highlight');
    } else {
        section.classList.remove('highlight');
    }
    var c = null;
    for (var i = 0; i < clocks.length; i++) {
        if (clocks[i].id === clock_el.id) {
            c = clocks[i];
            break;
        }
    }
    if (c) {
        if (!c.hasOwnProperty('tags')) {
            c.tags = [];
        }
        var t = c.tags.indexOf('highlight');
        if (has && t === -1) {
            c.tags.push('highlight');
        } else if (!has && t !== -1) {
            c.tags.splice(t, 1);
        }
        save_clocks();
    }
    announce_clock(clock_el.dataset.label + (has ? ' highlighted' : ' highlight removed'));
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
        if (!section || !section.querySelector('.digital_clock')) {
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
        if (!section || !section.querySelector('.digital_clock')) {
            return;
        }
        if (window.matchMedia && window.matchMedia('(hover: none)').matches) {
            show_clock_actions(section);
        } else {
            toggle_close_open(section);
        }
    });
    // double-click a clock card to toggle its highlight
    document.getElementById('main-content').addEventListener('dblclick', function (event) {
        if (suppress_clock_click) {
            return; // a double-click that follows a drag must not toggle
        }
        if (event.target.closest('.close_button') || event.target.closest('.add_button')) {
            return;
        }
        var section = event.target.closest ? event.target.closest('.section') : null;
        if (!section || !section.querySelector('.digital_clock')) {
            return;
        }
        toggle_highlight(section);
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

var action_clock_id = null;
var action_return_focus = null;
var suppress_clock_click = false; // set after a drag so its click is ignored

export function show_clock_actions(section) {
    var panel = document.getElementById('clock-actions');
    var btn = document.getElementById('btn-remove-clock');
    if (!panel || !btn) {
        return;
    }
    var clock_el = section.querySelector('.digital_clock');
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
    var focus_el = section.querySelector('.digital_clock');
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
    var label = section.querySelector('.digital_clock').dataset.label;
    announce_clock(label + ' moved to position ' + (j + 1) + ' of ' + sections.length);
}


export function add_clock(id, label, timezone) {
    // Check the validity of this clock
    var clocks_with_this_id = clocks.filter(c => (c.id == id));
    if (clocks_with_this_id.length >= 1) {
        console.log(`A clock already exists with the ID ${id} (${label})`);
        return;
    }

    clocks.push({ "id": id, "label": label, "timezone": timezone });
    save_clocks();

    // Add clocks to the page and activate them
    var main_content_el = document.getElementById('main-content');
    var old_rects = capture_section_rects();
    var c = { "id": id, "label": label, "timezone": timezone };
    var section_el = make_clock_section(c);
    main_content_el.insertBefore(section_el, document.getElementById("add_clock_button"));

    initialize_digital_clock(id, timezone, label);
    // the new clock pops in while the existing ones glide to their new spots
    flip_animate_sections(old_rects);
    animate_section_appear(section_el);
    announce_clock('Clock added: ' + label);
}

export function remove_clock(id) {
    // Remove clock from the storage
    var old_rects = capture_section_rects();
    var removed = clocks.filter(c => c.id == id)[0];
    clocks = clocks.filter(c => !(c.id == id));
    save_clocks();

    // Remove the element from the DOM
    var clock_section_el = document.getElementById(id).parentElement;
    clock_section_el.remove();
    // the remaining clocks glide together to close the gap
    flip_animate_sections(old_rects);
    if (removed) {
        announce_clock('Clock removed: ' + removed.label);
    }
}

export function reset_clocks() {
    // Reset the storage
    localStorage.removeItem(STORAGE_KEY);

    // Remove all clocks from the page
    var c = document.querySelectorAll(".digital_clock");
    c.forEach(function (e) {
        e.parentElement.remove();
    })

    // Re-initialize the page
    initialize_page()
    announce_clock('Clocks reset to the defaults');
}
