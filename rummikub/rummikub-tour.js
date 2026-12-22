var GUIDED_TOUR_STORAGE_KEY = 'rummikub-guided-tour-seen';

var GUIDED_TOUR_STEPS = [
    {
        id: 'objectif',
        title: 'Bienvenue dans Rummikub',
        text: 'Le but est de vider votre rack en posant vos tuiles sur la table. Vous commencez avec 14 tuiles ; la pioche et la table sont communes.'
    },
    {
        id: 'groupes',
        title: 'Créez des groupes valides',
        text: 'Un groupe contient au moins 3 tuiles. Deux formes sont possibles :',
        bullets: [
            'Une suite : des tuiles de la même couleur, avec des numéros qui se suivent.',
            'Un brelan : 3 ou 4 tuiles de même numéro, chacune d’une couleur différente.'
        ],
        examples: [
            {
                label: 'Suite : 5, 6, 7 rouge',
                tiles: [{ color: 1, number: 5 }, { color: 1, number: 6 }, { color: 1, number: 7 }]
            },
            {
                label: 'Brelan : trois 8 de couleurs différentes',
                tiles: [{ color: 0, number: 8 }, { color: 1, number: 8 }, { color: 2, number: 8 }]
            }
        ]
    },
    {
        id: 'premiere-pose',
        title: 'La première pose : 30 points',
        text: 'Pour votre première pose validée, posez au moins 30 points en nouveaux groupes pris dans votre rack. Vous pouvez combiner plusieurs groupes dans le même tour. Les groupes déjà sur la table ne peuvent pas être modifiés.',
        examples: [
            {
                label: 'Suite noire : 15 points',
                tiles: [{ color: 0, number: 4 }, { color: 0, number: 5 }, { color: 0, number: 6 }]
            },
            {
                label: 'Suite orange : 15 points',
                tiles: [{ color: 3, number: 4 }, { color: 3, number: 5 }, { color: 3, number: 6 }]
            }
        ],
        caption: 'Total : 15 + 15 = 30 points.'
    },
    {
        id: 'selection',
        title: 'Déplacez vos tuiles',
        text: 'Cliquez sur une ou plusieurs tuiles de votre rack, puis sur « Nouveau groupe » ou sur un groupe de la table. Vous pouvez aussi les glisser-déposer. Cliquez sur votre rack pour y remettre la sélection ; « Annuler le tour » restaure toute la position de départ.'
    },
    {
        id: 'tour',
        title: 'Validez ou piochez',
        text: 'Après avoir posé au moins une tuile, « Valider » termine votre tour si tous les groupes sont valides. Si vous ne pouvez pas jouer, « Piocher » ajoute une tuile et termine votre tour. Tant que des changements sont en attente, validez-les ou annulez-les avant de piocher.'
    },
    {
        id: 'reorganisation',
        title: 'Réorganisez la table',
        text: 'Après la première pose, vous pouvez déplacer des tuiles entre les groupes pour créer de nouvelles combinaisons. Chaque groupe doit rester valide et les tuiles déjà sur la table au début du tour ne peuvent pas retourner dans votre rack.'
    },
    {
        id: 'jokers',
        title: 'Utilisez les jokers',
        text: 'Un joker remplace n’importe quelle tuile dans une suite ou un brelan. Il vaut 30 points pour le calcul de la première pose.',
        examples: [
            {
                label: 'Le joker remplace le 5 rouge',
                tiles: [{ color: 1, number: 4 }, { color: 'joker', number: 0 }, { color: 1, number: 6 }]
            }
        ]
    },
    {
        id: 'fin',
        title: 'Terminez et gagnez',
        text: 'Vous gagnez en vidant votre rack après un tour valide. En mode solo, la partie se termine quand la pioche est vide ; contre l’IA, le joueur avec le moins de tuiles gagne alors. « Indice » propose une pose et « Jouer le coup » anime des poses automatiquement sans valider le tour.'
    }
];

var guided_tour_step_index = 0;
var guided_tour_last_focus = null;
var guided_tour_seen = false;

function guided_tour_clamp_index(index) {
    return Math.max(0, Math.min(index, GUIDED_TOUR_STEPS.length - 1));
}

function guided_tour_next_index(index) {
    return guided_tour_clamp_index(index + 1);
}

function guided_tour_previous_index(index) {
    return guided_tour_clamp_index(index - 1);
}

function guided_tour_mark_seen() {
    guided_tour_seen = true;
    save_raw(GUIDED_TOUR_STORAGE_KEY, '1');
}

function make_guided_tour_tile(tile) {
    var el = document.createElement('span');
    el.className = 'tile' + (tile.color === 'joker' ? ' joker' : ' color-' + COLORS[tile.color]);
    el.textContent = tile_label(tile);
    el.setAttribute('aria-hidden', 'true');
    var letter = document.createElement('span');
    letter.className = 'tile-letter';
    letter.textContent = tile_color_letter(tile);
    el.appendChild(letter);
    return el;
}

function render_guided_tour() {
    guided_tour_step_index = guided_tour_clamp_index(guided_tour_step_index);
    var step = GUIDED_TOUR_STEPS[guided_tour_step_index];
    document.getElementById('guided-tour-progress').textContent =
        'Étape ' + (guided_tour_step_index + 1) + ' sur ' + GUIDED_TOUR_STEPS.length;
    document.getElementById('guided-tour-step-title').textContent = step.title;
    document.getElementById('guided-tour-step-text').textContent = step.text;

    var bullets = document.getElementById('guided-tour-bullets');
    bullets.innerHTML = '';
    bullets.classList.toggle('hidden', !step.bullets || step.bullets.length === 0);
    (step.bullets || []).forEach(function(text) {
        var item = document.createElement('li');
        item.textContent = text;
        bullets.appendChild(item);
    });

    var examples = document.getElementById('guided-tour-examples');
    examples.innerHTML = '';
    examples.classList.toggle('hidden', !step.examples || step.examples.length === 0);
    (step.examples || []).forEach(function(example) {
        var wrapper = document.createElement('div');
        wrapper.className = 'guided-tour-example';
        var label = document.createElement('div');
        label.className = 'guided-tour-example-label';
        label.setAttribute('aria-hidden', 'true');
        label.textContent = example.label;
        wrapper.appendChild(label);
        var tiles = document.createElement('div');
        tiles.className = 'guided-tour-tiles';
        tiles.setAttribute('role', 'img');
        tiles.setAttribute('aria-label', example.label + ' : ' + example.tiles.map(tile_full_label).join(', '));
        example.tiles.forEach(function(tile) {
            tiles.appendChild(make_guided_tour_tile(tile));
        });
        wrapper.appendChild(tiles);
        examples.appendChild(wrapper);
    });

    var caption = document.getElementById('guided-tour-caption');
    caption.textContent = step.caption || '';
    caption.classList.toggle('hidden', !step.caption);
    document.getElementById('btn-tour-previous').disabled = guided_tour_step_index === 0;
    document.getElementById('btn-tour-next').textContent =
        guided_tour_step_index === GUIDED_TOUR_STEPS.length - 1 ? 'Terminer' : 'Suivant';
}

function open_guided_tour() {
    guided_tour_step_index = 0;
    guided_tour_mark_seen();
    guided_tour_last_focus = document.activeElement;
    var overlay = document.getElementById('guided-tour-modal');
    overlay.classList.remove('hidden');
    render_guided_tour();
    overlay.querySelector('.modal').focus();
}

function close_guided_tour() {
    var overlay = document.getElementById('guided-tour-modal');
    if (!overlay || overlay.classList.contains('hidden')) {
        return;
    }
    overlay.classList.add('hidden');
    if (guided_tour_last_focus && guided_tour_last_focus !== document.body &&
        document.contains(guided_tour_last_focus)) {
        guided_tour_last_focus.focus();
    }
    guided_tour_last_focus = null;
}

function maybe_open_guided_tour() {
    if (guided_tour_seen || load_raw(GUIDED_TOUR_STORAGE_KEY) === '1') {
        return false;
    }
    open_guided_tour();
    return true;
}

function on_guided_tour_next() {
    if (guided_tour_step_index >= GUIDED_TOUR_STEPS.length - 1) {
        close_guided_tour();
        return;
    }
    guided_tour_step_index = guided_tour_next_index(guided_tour_step_index);
    render_guided_tour();
}

function on_guided_tour_previous() {
    guided_tour_step_index = guided_tour_previous_index(guided_tour_step_index);
    render_guided_tour();
}

function guided_tour_focusables() {
    var overlay = document.getElementById('guided-tour-modal');
    var els = overlay.querySelectorAll('button, input, select, a[href]');
    var items = [];
    for (var i = 0; i < els.length; i++) {
        if (!els[i].disabled) {
            items.push(els[i]);
        }
    }
    return items;
}

if (typeof document !== 'undefined') {
    document.getElementById('btn-guided-tour').addEventListener('click', function() {
        tap_feedback();
        open_guided_tour();
    });
    document.getElementById('btn-tour-close').addEventListener('click', close_guided_tour);
    document.getElementById('btn-tour-previous').addEventListener('click', on_guided_tour_previous);
    document.getElementById('btn-tour-next').addEventListener('click', on_guided_tour_next);
    document.getElementById('guided-tour-modal').addEventListener('click', function(event) {
        if (event.target === this) {
            close_guided_tour();
        }
    });
    document.addEventListener('keydown', function(event) {
        var overlay = document.getElementById('guided-tour-modal');
        if (!overlay || overlay.classList.contains('hidden')) {
            return;
        }
        if (event.key === 'Escape') {
            event.preventDefault();
            event.stopImmediatePropagation();
            close_guided_tour();
            return;
        }
        if (event.key !== 'Tab') {
            return;
        }
        var items = guided_tour_focusables();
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
