
const ANIMS = {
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
        frames: ['toudou-poof', 'toudou-poof-f2', 'toudou-poof-f3', 'toudou-poof-f4', 'toudou-poof-f5'],
        fps: 10, loop: false
    },
    coin_spin_1: {
        frames: ['coin-1', 'coin-1-f2', 'coin-1-f3', 'coin-1-f4'], fps: 6, loop: true
    },
    coin_spin_2: {
        frames: ['coin-2', 'coin-2-f2', 'coin-2-f3', 'coin-2-f4'], fps: 6, loop: true
    },
    coin_spin_3: {
        frames: ['coin-3', 'coin-3-f2', 'coin-3-f3', 'coin-3-f4'], fps: 6, loop: true
    },
    fx_sparkle: {
        frames: ['sparkle', 'star', 'sparkle-f3', 'sparkle-f4'], fps: 12, loop: false
    },
    fx_veg_burst: {
        frames: ['veg-burst', 'veg-burst-f2', 'veg-burst-f3', 'veg-burst-f4'], fps: 10, loop: false
    },
    fx_carrot_pop: {
        frames: ['carrot', 'carrot-pop-f2', 'carrot-pop-f3'], fps: 10, loop: false,
        layer: 'under'
    },
    fx_slash: {
        frames: ['slash', 'slash-f2', 'slash-f3'], fps: 14, loop: false
    },
    fx_boom: {
        frames: ['boom', 'boom-f2', 'boom-f3'], fps: 8, loop: false
    },
    mine_blink: {
        frames: ['mine-armed', 'mine'], fps: 2, loop: true
    },
    fx_toggle_throw: {
        frames: ['toggle', 'toggle-throw-f2', 'toggle-throw-f3'], fps: 10, loop: false,
        layer: 'under'
    },
    fx_arrow_pop: {
        frames: ['arrow-small', 'arrow'], fps: 12, loop: false
    },
    fx_arrow_shrink: {
        frames: ['arrow', 'arrow-small'], fps: 12, loop: false
    },
    fx_confetti: {
        frames: ['confetti', 'confetti-f2'], fps: 5, loop: false
    },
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
    ambient_butterfly_fly: {
        frames: ['butterfly', 'butterfly-f2'], fps: 14, loop: true
    },
    ambient_butterfly_rest: {
        frames: ['butterfly', 'butterfly-f2'], fps: 1, loop: true
    }
};

// Frame list for an anim, optionally dir-specific. Returns null for an
// unknown anim (callers take their missing-sprite path — never a crash).
export function anim_frames(name, dirName) {
    var a = ANIMS[name];
    if (!a) { return null; }
    if (dirName && dirName !== 'down' && a.dirs && a.dirs[dirName]) {
        return a.dirs[dirName];
    }
    return a.frames;
}

export function anim_frame(name, dirName, tMs, reduced) {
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

export function anim_frame_phase(name, dirName, phase01, reduced) {
    var frames = anim_frames(name, dirName);
    if (!frames || frames.length === 0) { return null; }
    if (reduced) { return frames[0]; }
    var idx = Math.floor(Math.max(0, Math.min(1, phase01)) * frames.length);
    return frames[Math.min(frames.length - 1, idx)];
}

export function anim_duration(name, dirName) {
    var frames = anim_frames(name, dirName);
    if (!frames || !frames.length) { return 0; }
    return frames.length / ANIMS[name].fps * 1000;
}

export { ANIMS };
