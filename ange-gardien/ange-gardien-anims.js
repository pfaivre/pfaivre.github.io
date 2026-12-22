/* ange-gardien-anims.js — M11 (SPEC §9.3): data-driven sprite animations.
   ANIMS = { name: { frames: [...], fps, loop, dirs? } } — pure data + pure
   helpers, no DOM: loaded by the game pages (after sprites-pixel-data.js,
   before ange-gardien-render.js) AND by the gjs test suite
   (ange-gardien.test-anims.js reads this file through read_src).

   Conventions:
   - Frame files are sprites-pixel/<name>.px; the unsuffixed sprite is frame 1
     of its family, extra frames take -f2/-f3/-f4/-f5 (graphics-lab/gen_toudou.gjs
     is the authoring source of truth).
   - `dirs` maps a direction name (DIR_NAMES entry: 'up'/'right'/'left') to a
     dir-specific frame list; 'down' (and any unlisted dir) uses `frames`.
     Camera-locked anims (idle/win/dizzy and the M11 front-only one-shots) have
     no `dirs` — they always face the camera (owner decision 2026-12-21).
   - prefers-reduced-motion collapses every anim to its FIRST frame
     (anim_frame's `reduced` argument; the renderer passes this.reduced).
   - The hop cycle (toudou_hop) is special in game: render.js maps its 4 frames
     to the quarters of the procedural hop arc via anim_frame_phase (t01), not
     to fps time — the fps below only drives the debug-sprites.html playback
     (one cycle per SIM_STEP_MS hop).
   - Entity loop anims (M11b coin_spin_*): drawn directly in draw() with a
     per-entity clock offset — they do NOT go through the renderer's play_fx
     one-shot list.
   - FX one-shots (fx_*): played via the renderer's play_fx. `layer: 'under'`
     marks a ground-plane FX (drawn under Toudou, with the coins/arrows); the
     default is 'over' (energy bursts drawn over him). play_fx REJECTS looping
     anims — one-shots only (thermos review 2026-12-21).
   - Entity-clock one-shots (M11b fx_arrow_pop / fx_arrow_shrink): like the
     coin spins, drawn directly in draw() with their own per-cell clock (the
     renderer's arrowFx list) so they can REPLACE the placed arrow's draw
     instead of compositing over it (thermos review 2026-12-21).
   - Ambient loops (M12 ambient_*): entity-clocked like the coin spins —
     drawn directly in draw() with per-decoration phase offsets (grass-cell
     tufts/flowers, the sun); owner decisions 2026-12-21, frames derived in
     gen_ambient.gjs. The M12 slice 13 butterfly (ambient_butterfly_*) shares
     ONE flap cycle between its fly/rest states at different fps — its clock
     is the roaming state machine in render-butterfly.js, not a per-decoration
     phase offset. The clouds are NOT anims (each cloud keeps one fixed
     sprite while drifting — CLOUD_SPRITES in render-bg.js, owner decision
     2026-12-21 clarified same day). */

var ANIMS = {
    toudou_idle: {
        frames: ['toudou-idle', 'toudou-idle-f2'], fps: 1.5, loop: true
    },
    toudou_blink: {
        frames: ['toudou-blink'], fps: 6, loop: false,
        dirs: {
            up: ['toudou-blink-up'],
            right: ['toudou-blink-right'],
            left: ['toudou-blink-left']
        }
    },
    toudou_anticipate: {
        frames: ['toudou-anticipate'], fps: 7, loop: false
    },
    toudou_hop: {
        frames: ['toudou-air', 'toudou-air-f2', 'toudou-air-f3', 'toudou-air-f4'],
        fps: 18, loop: true,
        dirs: {
            up: ['toudou-air-up', 'toudou-air-up-f2', 'toudou-air-up-f3', 'toudou-air-up-f4'],
            right: ['toudou-air-right', 'toudou-air-right-f2', 'toudou-air-right-f3', 'toudou-air-right-f4'],
            left: ['toudou-air-left', 'toudou-air-left-f2', 'toudou-air-left-f3', 'toudou-air-left-f4']
        }
    },
    // The run-end land one-shot reuses the hop cycle's landing squash frame
    // (same pose, no duplicate sprite file).
    toudou_land: {
        frames: ['toudou-air-f4'], fps: 7, loop: false
    },
    toudou_turn: {
        frames: ['toudou-turn'], fps: 8, loop: false
    },
    toudou_eat: {
        frames: ['toudou-eat', 'toudou-eat-f2'], fps: 5, loop: false
    },
    toudou_dizzy: {
        frames: ['toudou-dizzy', 'toudou-dizzy-f2', 'toudou-dizzy-f3'], fps: 3, loop: true
    },
    toudou_win: {
        frames: ['toudou-win', 'toudou-win-f2', 'toudou-win-f3'], fps: 4, loop: true
    },
    toudou_poof: {
        // M12 slice 10 (owner request 2026-12-22): f3/f4 interpolate the
        // round cloud's shrink between the original big (f2) and small (f5)
        // poses, rather than extending a dissipation tail — 300 -> 500 ms at
        // the kept 10 fps.
        frames: ['toudou-poof', 'toudou-poof-f2', 'toudou-poof-f3', 'toudou-poof-f4', 'toudou-poof-f5'],
        fps: 10, loop: false
    },
    // M11b: board coin spin — 4-frame cycle around the vertical axis (f1 is
    // the existing M7 sprite; f2/f3/f4 authored in graphics-lab/gen_coin_spin.gjs).
    // Entity LOOP anims like these are drawn directly in draw() with a
    // per-entity clock offset — they do NOT go through play_fx (one-shots).
    coin_spin_1: {
        frames: ['coin-1', 'coin-1-f2', 'coin-1-f3', 'coin-1-f4'], fps: 6, loop: true
    },
    coin_spin_2: {
        frames: ['coin-2', 'coin-2-f2', 'coin-2-f3', 'coin-2-f4'], fps: 6, loop: true
    },
    coin_spin_3: {
        frames: ['coin-3', 'coin-3-f2', 'coin-3-f3', 'coin-3-f4'], fps: 6, loop: true
    },
    // M11b: pickup FX one-shots (played via the renderer's play_fx). Frame
    // lists alias existing sprites where the geometry is shared (star.px,
    // carrot.px) — no duplicate files. Authored in graphics-lab/gen_fx.gjs.
    fx_sparkle: {
        frames: ['sparkle', 'star', 'sparkle-f3', 'sparkle-f4'], fps: 12, loop: false
    },
    fx_veg_burst: {
        frames: ['veg-burst', 'veg-burst-f2', 'veg-burst-f3', 'veg-burst-f4'], fps: 10, loop: false
    },
    fx_carrot_pop: {
        frames: ['carrot', 'carrot-pop-f2', 'carrot-pop-f3'], fps: 10, loop: false,
        layer: 'under' // ground-plane FX (drawn under Toudou)
    },
    // M11b slice 3: katana slash arc + mine explosion one-shots (gen_fx.gjs),
    // and the armed-mine indicator blink — which aliases the existing
    // mine.px (pixel-identical geometry, dark indicator) as the light-off
    // phase, so no new file was needed.
    fx_slash: {
        frames: ['slash', 'slash-f2', 'slash-f3'], fps: 14, loop: false
    },
    fx_boom: {
        frames: ['boom', 'boom-f2', 'boom-f3'], fps: 8, loop: false
    },
    mine_blink: {
        frames: ['mine-armed', 'mine'], fps: 2, loop: true
    },
    // M11b slice 4: toggle throw + arrow pop/shrink (gen_fx.gjs).
    // The toggle throw is a play_fx one-shot (layer 'under'); the arrow anims
    // are ENTITY-clocked (renderer.arrowFx, drawn in draw() with sprite_rot):
    // they replace the placed arrow's draw instead of compositing over it.
    fx_toggle_throw: {
        frames: ['toggle', 'toggle-throw-f2', 'toggle-throw-f3'], fps: 10, loop: false,
        layer: 'under' // ground-plane FX (drawn under Toudou)
    },
    fx_arrow_pop: {
        frames: ['arrow-small', 'arrow'], fps: 12, loop: false
    },
    fx_arrow_shrink: {
        frames: ['arrow', 'arrow-small'], fps: 12, loop: false
    },
    // M11b slice 5: win confetti (gen_fx.gjs) — played over Toudou alongside
    // the kept particle burst.
    fx_confetti: {
        frames: ['confetti', 'confetti-f2'], fps: 5, loop: false
    },
    // M12: ambient loops (gen_ambient.gjs; owner decisions 2026-12-21 —
    // tufts/flowers sway on the grass cells ONLY (owner revision 2026-12-21:
    // no island-fringe placement), the sun's rays shimmer; the tuft sway was
    // extended to 4 frames on owner request). The CLOUDS left ANIMS on owner
    // decision 2026-12-21 (static clouds, one sprite each — see CLOUD_SPRITES
    // in render-bg.js; the correspondence test covers their frames through
    // that list). Like the coin spins, these are ENTITY-clocked: drawn
    // directly in draw() with a per-decoration phase offset (this.elapsed +
    // ph) — they never go through play_fx (one-shots only). The derived
    // frames come from the committed M7 f1 sprites; reduced motion collapses
    // every loop to its first frame. The tuft cycle [f1, f4, f2, f3] is a
    // gust: neutral -> tips lean right -> full right lean -> full left lean
    // -> loop.
    ambient_tuft: {
        frames: ['tuft', 'tuft-f4', 'tuft-f2', 'tuft-f3'], fps: 0.7, loop: true
    },
    ambient_flower_1: {
        frames: ['flower-1', 'flower-1-f2'], fps: 0.5, loop: true
    },
    ambient_flower_2: {
        frames: ['flower-2', 'flower-2-f2'], fps: 0.5, loop: true
    },
    ambient_sun: {
        frames: ['sun', 'sun-f2'], fps: 0.8, loop: true
    },
    // M12 slice 13: the roaming butterfly (gen_butterfly.gjs; owner request
    // 2026-12-22, rev 2 same day: slower rest flap) — ONE two-frame flap
    // cycle shared by both behavioral states at different speeds: a fast
    // flutter while flying, a slow open/close while resting (1 fps — rev 2,
    // slowed from 2). Entity-clocked like the other ambient loops (drawn
    // directly in draw() from the renderer's butterfly state —
    // render-butterfly.js), never through play_fx. Reduced motion collapses
    // both to the first frame (the standing invariant).
    ambient_butterfly_fly: {
        frames: ['butterfly', 'butterfly-f2'], fps: 14, loop: true
    },
    ambient_butterfly_rest: {
        frames: ['butterfly', 'butterfly-f2'], fps: 1, loop: true
    }
};

// Frame list for an anim, optionally dir-specific. Returns null for an
// unknown anim (callers take their missing-sprite path — never a crash).
function anim_frames(name, dirName) {
    var a = ANIMS[name];
    if (!a) { return null; }
    if (dirName && dirName !== 'down' && a.dirs && a.dirs[dirName]) {
        return a.dirs[dirName];
    }
    return a.frames;
}

// Sprite name of an anim's current frame at tMs. reduced -> first frame;
// looping anims wrap, one-shots clamp on their last frame.
function anim_frame(name, dirName, tMs, reduced) {
    var frames = anim_frames(name, dirName);
    if (!frames || frames.length === 0) { return null; }
    if (reduced) { return frames[0]; }
    var idx = Math.floor(Math.max(0, tMs) * ANIMS[name].fps / 1000);
    if (ANIMS[name].loop) {
        idx = idx % frames.length;
    } else if (idx >= frames.length) {
        idx = frames.length - 1;
    }
    return frames[idx];
}

// Frame of an anim at a normalized phase (0..1) instead of a time — the hop
// cycle's frames map to the quarters of the procedural arc (render.js), not
// to fps time. reduced -> first frame; unknown anim -> null; out-of-range
// phases clamp onto the first/last frame.
function anim_frame_phase(name, dirName, phase01, reduced) {
    var frames = anim_frames(name, dirName);
    if (!frames || frames.length === 0) { return null; }
    if (reduced) { return frames[0]; }
    var idx = Math.floor(Math.max(0, Math.min(1, phase01)) * frames.length);
    return frames[Math.min(frames.length - 1, idx)];
}

// Duration in ms of one play-through of an anim's frame list (one-shots use
// it to know when they end; looping anims ignore it). dirName picks the
// dir-specific list when the anim has one — a directional one-shot expires on
// ITS list's length, not the base list's (thermos review 2026-12-21).
function anim_duration(name, dirName) {
    var frames = anim_frames(name, dirName);
    if (!frames || !frames.length) { return 0; }
    return frames.length / ANIMS[name].fps * 1000;
}
