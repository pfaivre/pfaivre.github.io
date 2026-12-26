// Pure data tables: level definitions and vegetable types.
// Leaf module — zero imports. Both engine.mjs and map-generator.mjs import
// from here, which breaks what would otherwise be a circular dependency
// (engine's score_run needs LEVELS.length; map-generator needs engine's
// simulation primitives).

export const VEGETABLES = [
    { id: 'tomate',        label: 'Tomate' },
    { id: 'radis',         label: 'Radis' },
    { id: 'poireau',       label: 'Poireau' },
    { id: 'chou-fleur',    label: 'Chou-fleur' },
    { id: 'mais',          label: 'Maïs' },
    { id: 'poivron-jaune', label: 'Poivron jaune' },
    { id: 'poivron-rouge', label: 'Poivron rouge' },
    { id: 'aubergine',     label: 'Aubergine' }
];

export const VEGETABLE_BY_ID = {};
VEGETABLES.forEach(function(v) {
    v.sprite = 'veg-' + v.id;
    VEGETABLE_BY_ID[v.id] = v;
});

export const LEVELS = [
    { w: 15, h: 10, carrots: [2, 2], bushes: [30, 32], walls_up: [0, 0], walls_down: [0, 0], mines: [0, 0], katanas: [0, 0], cut_grass: [0, 0],   time: 60 },
    { w: 15, h: 10, carrots: [2, 3], bushes: [34, 39], walls_up: [0, 0], walls_down: [0, 0], mines: [0, 0], katanas: [0, 0], cut_grass: [0, 0],   time: 60 },
    { w: 15, h: 10, carrots: [3, 3], bushes: [29, 33], walls_up: [1, 1], walls_down: [0, 0], mines: [0, 0], katanas: [0, 0], cut_grass: [24, 24], time: 60 },
    { w: 15, h: 10, carrots: [3, 3], bushes: [2, 4],   walls_up: [0, 0], walls_down: [0, 0], mines: [0, 0], katanas: [0, 0], cut_grass: [30, 40], time: 60 },
    { w: 15, h: 10, carrots: [3, 4], bushes: [8, 12],  walls_up: [1, 2], walls_down: [0, 0], mines: [0, 0], katanas: [0, 0], cut_grass: [20, 30], time: 60 },
    { w: 15, h: 10, carrots: [4, 4], bushes: [16, 22], walls_up: [2, 2], walls_down: [1, 1], mines: [0, 0], katanas: [0, 0], cut_grass: [10, 20], time: 60 },
    { w: 15, h: 10, carrots: [4, 4], bushes: [24, 30], walls_up: [2, 3], walls_down: [1, 1], mines: [1, 2], katanas: [0, 0], cut_grass: [0, 10],  time: 60 },
    { w: 15, h: 10, carrots: [4, 5], bushes: [30, 36], walls_up: [3, 3], walls_down: [1, 1], mines: [1, 2], katanas: [0, 0], cut_grass: [0, 0],   time: 60 },
    { w: 15, h: 10, carrots: [5, 5], bushes: [34, 40], walls_up: [3, 3], walls_down: [2, 2], mines: [0, 0], katanas: [0, 0], cut_grass: [0, 0],   time: 60 },
    { w: 15, h: 10, carrots: [5, 5], bushes: [38, 44], walls_up: [3, 3], walls_down: [2, 2], mines: [0, 0], katanas: [0, 0], cut_grass: [0, 0],   time: 60 },
    { w: 15, h: 10, carrots: [5, 6], bushes: [42, 48], walls_up: [4, 4], walls_down: [2, 2], mines: [0, 0], katanas: [1, 1], cut_grass: [0, 0],   time: 60 },
    { w: 15, h: 10, carrots: [6, 6], bushes: [46, 52], walls_up: [4, 4], walls_down: [2, 2], mines: [2, 3], katanas: [1, 2], cut_grass: [0, 0],   time: 75 },
    { w: 15, h: 10, carrots: [6, 6], bushes: [50, 56], walls_up: [4, 4], walls_down: [2, 2], mines: [3, 4], katanas: [2, 2], cut_grass: [0, 0],   time: 75 },
    { w: 15, h: 10, carrots: [6, 7], bushes: [54, 60], walls_up: [4, 4], walls_down: [2, 2], mines: [4, 4], katanas: [2, 2], cut_grass: [0, 0],   time: 90 },
    { w: 15, h: 10, carrots: [7, 7], bushes: [58, 64], walls_up: [4, 4], walls_down: [2, 2], mines: [5, 5], katanas: [3, 3], cut_grass: [0, 0],   time: 90 },
    { w: 15, h: 10, carrots: [7, 8], bushes: [62, 68], walls_up: [4, 4], walls_down: [2, 2], mines: [5, 5], katanas: [3, 3], cut_grass: [0, 0],   time: 105 },
    { w: 15, h: 10, carrots: [8, 8], bushes: [66, 72], walls_up: [4, 4], walls_down: [2, 2], mines: [6, 6], katanas: [3, 3], cut_grass: [0, 0],   time: 105 },
    { w: 15, h: 10, carrots: [8, 8], bushes: [70, 76], walls_up: [4, 4], walls_down: [2, 2], mines: [6, 6], katanas: [3, 3], cut_grass: [0, 0],   time: 120 }
];
