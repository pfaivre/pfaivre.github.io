// Debug-page compatibility shim.
// Imports every runtime .mjs module and assigns their exports to globalThis,
// so debug pages (`debug/*.html`) and browser test pages can keep using
// global-style access instead of rewriting every inline script to use imports.
//
// Load order in debug pages:
//   1. <script type="module" src="global-shim.mjs"></script>
//   2. <script type="module"> ... inline debug code using globals ... </script>
//
// Module scripts execute in document order, so the shim has assigned every
// export before the inline module script runs. All modules are self-contained
// ES modules — no classic script dependencies remain.
//
// Render extension modules (camera, sprites, particles) are imported for
// their Renderer.prototype side effects only — they export nothing.

import * as levels from '../src/core/levels.mjs';
import * as engine from '../src/core/engine.mjs';
import * as mapGenerator from '../src/core/map-generator.mjs';
import * as autotile from '../src/core/autotile.mjs';
import * as storage from '../src/core/storage.mjs';
import * as version from '../src/core/version.mjs';
import * as layout from '../src/ui/layout.mjs';
import * as gestures from '../src/ui/gestures.mjs';
import * as frame from '../src/ui/frame.mjs';
import * as animations from '../src/render/animations.mjs';
import * as grass from '../src/render/grass.mjs';
import * as renderer from '../src/render/renderer.mjs';
import * as text from '../src/render/text.mjs';
import * as effects from '../src/render/effects.mjs';
import * as toudou from '../src/render/toudou.mjs';
import * as butterfly from '../src/render/butterfly.mjs';
import * as board from '../src/render/board.mjs';
import * as background from '../src/render/background.mjs';
import * as ui from '../src/render/ui.mjs';
import * as transition from '../src/render/transition.mjs';
import * as spritesData from '../src/generated/sprites-pixel-data.mjs';
import * as sprites from '../src/render/sprites.mjs';
import * as particles from '../src/render/particles.mjs';
// Side-effect imports: extend Renderer.prototype, export nothing.
import '../src/render/camera.mjs';

const modules = [
    levels, engine, mapGenerator, autotile, storage, version,
    layout, gestures, frame, animations, grass, renderer,
    text, effects, toudou, butterfly, board, background, ui,
    transition, spritesData, sprites, particles,
];

for (const mod of modules) {
    for (const key of Object.keys(mod)) {
        if (key !== 'default' && !(key in globalThis)) {
            globalThis[key] = mod[key];
        }
    }
}
