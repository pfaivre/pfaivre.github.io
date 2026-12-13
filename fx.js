/* fx.js — decorative animation helpers shared by the game apps (ataxx,
   mastermind): the cursor-proximity hover lean and the jelly landing wobble
   with its tunables. Loaded before each app's anim/game script, so both run
   in one shared global scope like every other script on the page.

   Purely visual: no game state is read or written here, and every DOM touch
   happens only when the returned functions are called, so this file stays
   loadable headless by the tests. JELLY_FLIGHT_MS is the one tunable that
   differs per app, so it is NOT declared here — each app keeps its own
   `var JELLY_FLIGHT_MS = ...`. */

/* ---------- shared tunables ---------- */

// Hover lean (cursor proximity): radius in element widths, max lean and
// max stretch as a fraction of the element width.
var HOVER_RADIUS_CELLS = 0.8;
var HOVER_MAX_SHIFT = 0.05;
var HOVER_MAX_STRETCH = 0.07;

// Jelly recipe: mid-flight whoosh stretch along/across the travel direction,
// an impact squash as the flyer's final frame, then an elastic rebound on
// landing. The impact pose (JELLY_IMPACT_*) is shared by the flyer's last
// keyframe and the wobble's first, so the landing swap is seamless. In the
// rotated travel frame, "along" is the travel axis, "across" is perpendicular.
var JELLY_FLIGHT_EASE = 'cubic-bezier(.3,.6,.35,1)';
var JELLY_WHOOSH_ALONG = 1.07;
var JELLY_WHOOSH_ACROSS = 0.93;
var JELLY_WHOOSH_AT = 0.55;    // whoosh keyframe offset (also the translate fraction)
var JELLY_IMPACT_ALONG = 1.18;
var JELLY_IMPACT_ACROSS = 0.82;
var JELLY_WOBBLE = [           // rebound keyframes: [scaleAlong, scaleAcross, offset]
    [0.93, 1.07, 0.35],
    [1.04, 0.96, 0.65],
    [0.99, 1.01, 0.85]
];
var JELLY_LAND_MS = 400;       // wobble duration once the flyer has landed


/* ---------- hover proximity lean ----------
   On a fine pointer (mouse/trackpad), the movable pieces lean a few pixels
   toward the cursor and elongate along that axis when it comes close, like
   pieces reacting to a hand hovering above them. Purely decorative: touch
   pointers and prefers-reduced-motion get nothing. The effect is carried by
   --hx/--hy (lean), --ha (cursor angle) and --hs (stretch) custom properties
   set on the element, so a per-move re-render (which rebuilds the children)
   never wipes it. */

function fx_hover_capable() {
    return typeof window !== 'undefined' && window.matchMedia &&
        window.matchMedia('(hover: hover) and (pointer: fine)').matches &&
        !window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

function fx_hover_clear(els) {
    for (var i = 0; i < els.length; i++) {
        var st = els[i].style;
        st.removeProperty('--hx');
        st.removeProperty('--hy');
        st.removeProperty('--ha');
        st.removeProperty('--hs');
    }
}

// Build a hover-lean tracker for one element set.
//   opts.elements()      -> array of elements to lean (re-queried on every apply,
//                           so per-move re-renders never wipe the effect)
//   opts.movable(el, i)   -> whether that element may lean right now
// Returns { apply, clear, on_pointermove, on_pointerleave }; wire the last two
// to the container's pointermove / pointerleave, and call apply() at the end
// of each render to re-sync after the turn or board changes.
function make_hover_lean(opts) {
    var last_pointer = null;   // last pointermove, client coords {x, y}
    var raf = 0;               // pending requestAnimationFrame id

    function apply() {
        if (!last_pointer) {
            return;
        }
        if (!fx_hover_capable()) {
            fx_hover_clear(opts.elements() || []); // reduced motion: drop any lean
            return;
        }
        var list = opts.elements() || [];
        for (var i = 0; i < list.length; i++) {
            var el = list[i];
            var st = el.style;
            if (!opts.movable(el, i)) {
                st.removeProperty('--hx');
                st.removeProperty('--hy');
                st.removeProperty('--ha');
                st.removeProperty('--hs');
                continue;
            }
            var r = el.getBoundingClientRect();
            var dx = last_pointer.x - (r.left + r.width / 2);
            var dy = last_pointer.y - (r.top + r.height / 2);
            var dist = Math.sqrt(dx * dx + dy * dy);
            var radius = r.width * HOVER_RADIUS_CELLS;
            if (dist <= 0 || dist >= radius) {
                st.removeProperty('--hx');
                st.removeProperty('--hy');
                st.removeProperty('--ha');
                st.removeProperty('--hs');
                continue;
            }
            // lean profile: 0 when the cursor sits on the element center or at
            // the rim, maximal halfway out — the direction never jitters near
            // the center and the effect fades smoothly at the edge
            var u = dist / radius;
            var lean = 4 * u * (1 - u); // 0..1
            var k = lean * HOVER_MAX_SHIFT * r.width;
            st.setProperty('--hx', (dx / dist * k).toFixed(2) + 'px');
            st.setProperty('--hy', (dy / dist * k).toFixed(2) + 'px');
            // elongation along the cursor axis: the CSS rotates by --ha,
            // scales X by --hs, then rotates back, so the piece stretches
            // toward the cursor
            st.setProperty('--ha', (Math.atan2(dy, dx) * 180 / Math.PI).toFixed(1) + 'deg');
            st.setProperty('--hs', (1 + lean * HOVER_MAX_STRETCH).toFixed(4));
        }
    }

    function on_pointermove(e) {
        if (e.pointerType === 'touch' || !fx_hover_capable()) {
            return;
        }
        last_pointer = { x: e.clientX, y: e.clientY };
        if (!raf && typeof requestAnimationFrame === 'function') {
            raf = requestAnimationFrame(function() {
                raf = 0;
                apply();
            });
        }
    }

    function on_pointerleave() {
        last_pointer = null;
        if (raf && typeof cancelAnimationFrame === 'function') {
            cancelAnimationFrame(raf);
            raf = 0;
        }
        fx_hover_clear(opts.elements() || []);
    }

    return {
        apply: apply,
        clear: function() { fx_hover_clear(opts.elements() || []); },
        on_pointermove: on_pointermove,
        on_pointerleave: on_pointerleave
    };
}


/* ---------- jelly landing wobble ----------
   When a flown piece lands, the real piece rebounds with a quick elastic
   wobble along the direction of travel, like a jelly piece hitting the
   board. Its first keyframe is the flyer's final impact pose, so the wobble
   continues the flight seamlessly instead of starting abruptly. The squash
   axis is the travel direction: rotate so the local Y axis points along it,
   scale, rotate back. */

function fx_jelly_land(el, from_rect, to_rect) {
    if (!el || typeof el.animate !== 'function') {
        return;
    }
    var dx = (to_rect.left + to_rect.width / 2) - (from_rect.left + from_rect.width / 2);
    var dy = (to_rect.top + to_rect.height / 2) - (from_rect.top + from_rect.height / 2);
    var a = Math.atan2(dy, dx) * 180 / Math.PI;
    var rot = 'rotate(' + a.toFixed(1) + 'deg) ';
    var back = ' rotate(' + (-a).toFixed(1) + 'deg)';
    // keyframes from the tunables: impact pose (= the flyer's last frame),
    // then the JELLY_WOBBLE rebound, then rest
    var kfs = [{
        transform: rot + 'scale(' + JELLY_IMPACT_ALONG + ', ' + JELLY_IMPACT_ACROSS + ')' + back
    }];
    for (var w = 0; w < JELLY_WOBBLE.length; w++) {
        kfs.push({
            transform: rot + 'scale(' + JELLY_WOBBLE[w][0] + ', ' + JELLY_WOBBLE[w][1] + ')' + back,
            offset: JELLY_WOBBLE[w][2]
        });
    }
    kfs.push({ transform: rot + 'scale(1, 1)' + back });
    el.animate(kfs, { duration: JELLY_LAND_MS, easing: 'ease-out' });
}
