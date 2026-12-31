import { save_json, load_json, remove_raw } from '../storage.mjs';
import { CODE_LENGTH, LETTERS, score_fast } from './mastermind.mjs';

export var MAX_ROWS = 12;

export var PHASE_PLAYING = 'playing';
export var PHASE_WON = 'won';
export var PHASE_LOST = 'lost';

export var game_state = {
    secret_code: null,
    guess_rows: [],
    current_guess: [],
    game_phase: PHASE_PLAYING,
    game_save_suspended: false
};

export var GAME_STORAGE_KEY = 'mastermind-game';

var render_callback = null;

export function set_game_renderer(callback) {
    render_callback = callback;
}

export function request_render() {
    if (render_callback) {
        render_callback();
    }
}

export function save_game() {
    if (!game_state.secret_code) {
        return;
    }
    save_json(GAME_STORAGE_KEY, {
        secret: game_state.secret_code,
        rows: game_state.guess_rows,
        current: game_state.current_guess,
        phase: game_state.game_phase
    });
}

export function clear_saved_game() {
    remove_raw(GAME_STORAGE_KEY);
}

export function persist_game() {
    if (game_state.game_save_suspended) {
        return;
    }
    if (game_state.game_phase === PHASE_LOST) {
        clear_saved_game();
    } else {
        save_game();
    }
}

export function valid_color(v) {
    return Number.isInteger(v) && v >= 0 && v < LETTERS.length;
}

export function load_saved_game() {
    var data = load_json(GAME_STORAGE_KEY);
    if (!data || (data.phase !== PHASE_PLAYING && data.phase !== PHASE_WON) ||
        !Array.isArray(data.secret) ||
        data.secret.length !== CODE_LENGTH || !data.secret.every(valid_color) ||
        !Array.isArray(data.rows) || data.rows.length > MAX_ROWS ||
        (data.phase === PHASE_WON && data.rows.length === 0) ||
        (data.phase === PHASE_PLAYING && data.rows.length >= MAX_ROWS) ||
        !Array.isArray(data.current) || data.current.length > CODE_LENGTH ||
        !data.current.every(valid_color) ||
        (data.phase === PHASE_WON && data.current.length !== 0)) {
        return false;
    }
    for (var r = 0; r < data.rows.length; r++) {
        var row = data.rows[r];
        if (!row || !Array.isArray(row.code) || row.code.length !== CODE_LENGTH ||
            !row.code.every(valid_color) ||
            !Number.isInteger(row.black) || !Number.isInteger(row.white) ||
            row.black < 0 || row.white < 0 || row.black + row.white > CODE_LENGTH) {
            return false;
        }
        var key = score_fast(data.secret, row.code);
        if (row.black !== Math.floor(key / 10) || row.white !== key % 10 ||
            (row.black === CODE_LENGTH && r < data.rows.length - 1)) {
            return false;
        }
    }
    var last_row = data.rows[data.rows.length - 1];
    var won = !!last_row && last_row.black === CODE_LENGTH;
    if ((data.phase === PHASE_WON) !== won) {
        return false;
    }
    game_state.secret_code = data.secret.slice();
    game_state.guess_rows = data.rows.map(function(row) {
        return { code: row.code.slice(), black: row.black, white: row.white };
    });
    game_state.current_guess = data.current.slice();
    game_state.game_phase = data.phase;
    return true;
}

export function random_code() {
    var code = [];
    for (var i = 0; i < CODE_LENGTH; i++) {
        code.push(Math.floor(Math.random() * LETTERS.length));
    }
    return code;
}

export function new_game(secret) {
    game_state.secret_code = secret ? secret.slice() : random_code();
    game_state.guess_rows = [];
    game_state.current_guess = [];
    game_state.game_phase = PHASE_PLAYING;
    persist_game();
    request_render();
}

export function can_place() {
    return game_state.game_phase === PHASE_PLAYING && game_state.current_guess.length < CODE_LENGTH;
}

export function place_color(index) {
    if (index < 0 || index >= LETTERS.length || !can_place()) {
        return false;
    }
    game_state.current_guess.push(index);
    request_render();
    return true;
}

export function remove_last_peg() {
    if (game_state.game_phase !== PHASE_PLAYING || game_state.current_guess.length === 0) {
        return false;
    }
    game_state.current_guess.pop();
    request_render();
    return true;
}

export function remove_peg_at(at) {
    if (game_state.game_phase !== PHASE_PLAYING || at < 0 || at >= game_state.current_guess.length) {
        return false;
    }
    game_state.current_guess.length = at;
    request_render();
    return true;
}

export function can_submit() {
    return game_state.game_phase === PHASE_PLAYING && game_state.current_guess.length === CODE_LENGTH;
}

export function submit_guess() {
    if (!can_submit()) {
        return null;
    }
    var key = score_fast(game_state.secret_code, game_state.current_guess);
    var row = {
        code: game_state.current_guess.slice(),
        black: Math.floor(key / 10),
        white: key % 10
    };
    game_state.guess_rows.push(row);
    game_state.current_guess = [];
    if (row.black === CODE_LENGTH) {
        game_state.game_phase = PHASE_WON;
    } else if (game_state.guess_rows.length >= MAX_ROWS) {
        game_state.game_phase = PHASE_LOST;
    }
    persist_game();
    request_render();
    return row;
}

export function remaining_rows() {
    return MAX_ROWS - game_state.guess_rows.length;
}

export function feedback_pegs(black, white) {
    var pegs = [];
    var i;
    for (i = 0; i < black; i++) {
        pegs.push('black');
    }
    for (i = 0; i < white; i++) {
        pegs.push('white');
    }
    while (pegs.length < CODE_LENGTH) {
        pegs.push('empty');
    }
    return pegs;
}

export function row_pegs(i) {
    if (i < game_state.guess_rows.length) {
        return game_state.guess_rows[i].code;
    }
    if (i === game_state.guess_rows.length && game_state.game_phase === PHASE_PLAYING) {
        return game_state.current_guess;
    }
    return [];
}
