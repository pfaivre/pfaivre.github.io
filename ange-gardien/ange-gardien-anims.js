/* ange-gardien-anims.js — M11 (SPEC §9.3): data-driven sprite animations.
   ANIMS = { name: { frames: [...], fps, loop, dirs? } } — pure data + pure
   helpers, no DOM: loaded by the game pages (after sprites-pixel-data.js,
   before ange-gardien-render.js) AND by the gjs test suite
   (ange-gardien.test-anims.js reads this file through read_src).

   Conventions:
   - Frame files are sprites-pixel/<name>.px; the unsuffixed sprite is frame 1
     of its family, extra frames take -f2/-f3/-f4 (graphics-lab/gen_toudou.gjs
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
     (one cycle per SIM_STEP_MS hop). */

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
        frames: ['toudou-poof', 'toudou-poof-f2', 'toudou-poof-f3'], fps: 10, loop: false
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
