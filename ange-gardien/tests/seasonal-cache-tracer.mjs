// Generic canvas content, lifecycle tracing and sequence validation for the
// seasonal browser harness. Scenario and renderer policy stay in the HTML.

export function compareData(aa, bb) {
  if (aa.length !== bb.length) {
    return { max: 255, changed: Math.ceil(Math.max(aa.length, bb.length) / 4),
      mean: 255, lengthMismatch: true };
  }
  let max = 0, changed = 0, total = 0;
  for (let i = 0; i < aa.length; i += 4) {
    let different = false;
    for (let k = 0; k < 4; k++) {
      const d = Math.abs(aa[i + k] - bb[i + k]);
      if (d > max) { max = d; }
      if (d !== 0) { different = true; total += d; }
    }
    if (different) { changed++; }
  }
  return { max: max, changed: changed, mean: changed ? total / (changed * 4) : 0 };
}
export function canvasData(canvas) {
  return canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data; }

export function createSeasonalCacheTracer(deps) {
  if (!deps || typeof deps.snapped !== 'function') {
    throw new Error('createSeasonalCacheTracer requires snapped(r, button)');
  }
  // Sources larger than this (capture layers) never feed a content-integrity
  // check; their mid-draw copies are skipped (see the drawImage wrapper).
  const SOURCE_COPY_MAX_PIXELS = 1000000;

  function cacheCount(r) {
    const state = r._seasonalButtonCache;
    return state && state.face && state.face.entries ? Object.keys(state.face.entries).length : 0; }
  // Frame-boundary snapshots compare exact bytes, while the pixel-writing
  // APIs used here are also traced for operation-order integrity. Saved native
  // method references or other uninstrumented call paths with perfect byte
  // restoration are outside the operation-order guarantee; net snapshot changes
  // still fail.
  function canvasContent(canvas) {
    if (!canvas) { return null; }
    const width = canvas.width, height = canvas.height;
    return { width: width, height: height,
      bytes: width && height ? canvasData(canvas) : new Uint8ClampedArray(0) };
  }
  function contentEqual(a, b) {
    if (a === null || b === null || a === undefined || b === undefined) { return a === b; }
    if (a.width !== b.width || a.height !== b.height || a.bytes.length !== b.bytes.length) { return false; }
    for (let i = 0; i < a.bytes.length; i++) { if (a.bytes[i] !== b.bytes[i]) { return false; } }
    return true;
  }
  function keyListEqual(a, b) {
    if (a === null || b === null || a === undefined || b === undefined) { return a === b; }
    return a.length === b.length && a.every((key, i) => key === b[i]);
  }
  // Owner, generation, entry, canvas identity and content are all pinned.
  function snapshotFace(cache) {
    if (cache === undefined || cache === null) { return cache; }
    const entries = cache.entries || {};
    return {
      owner: cache, fields: Object.assign({}, cache), keys: Object.keys(cache).sort(), scale: cache.scale,
      entries: Object.keys(entries).sort().map(key => {
        const entry = entries[key];
        return { key: key, entry: entry, canvas: entry && entry.canvas,
          content: canvasContent(entry && entry.canvas), fields: Object.assign({}, entry) };
      })
    };
  }
  function cacheSnapshot(r) {
    const state = r._seasonalButtonCache;
    return { owner: state, ownerFields: state ? Object.assign({}, state) : null,
      ownerKeys: state ? Object.keys(state).sort() : null,
      face: snapshotFace(state ? state.face : undefined) };
  }
  function fieldsEqual(a, b) {
    const ak = Object.keys(a || {}), bk = Object.keys(b || {});
    return ak.length === bk.length && ak.every(key => Object.prototype.hasOwnProperty.call(b, key) && a[key] === b[key]); }
  function faceSnapshotEqual(a, b) {
    if (a === undefined || b === undefined || a === null || b === null) { return a === b; }
    if (a.owner !== b.owner || !fieldsEqual(a.fields, b.fields) ||
        !keyListEqual(a.keys, b.keys) || a.scale !== b.scale || a.entries.length !== b.entries.length) { return false; }
    for (let i = 0; i < a.entries.length; i++) {
      const aa = a.entries[i], bb = b.entries[i];
      if (aa.key !== bb.key || aa.entry !== bb.entry || aa.canvas !== bb.canvas ||
          !contentEqual(aa.content, bb.content) || !fieldsEqual(aa.fields, bb.fields)) { return false; }
    }
    return true;
  }
  function cacheSnapshotEqual(a, b) {
    return a.owner === b.owner && fieldsEqual(a.ownerFields, b.ownerFields) &&
      keyListEqual(a.ownerKeys, b.ownerKeys) && faceSnapshotEqual(a.face, b.face);
  }
  function cacheRecords(snapshot) {
    const records = [], face = snapshot.face;
    if (face) { face.entries.forEach(entry => records.push({ route: 'face', key: entry.key,
      entry: entry.entry, canvas: entry.canvas, content: entry.content })); }
    return records; }
  function sameRecord(a, b) {
    return a.route === b.route && a.key === b.key && a.entry === b.entry && a.canvas === b.canvas; }
  function addRecord(records, record) {
    if (!records.some(existing => sameRecord(existing, record))) { records.push(record); } }
  function woodSnapshot(r) {
    const owner = r._woodTextures, keys = owner ? Object.keys(owner).sort() : null;
    return { owner: owner, keys: keys, entries: keys ? keys.map(key => ({
      key: key, canvas: owner[key], content: canvasContent(owner[key]) })) : [] };
  }
  function woodSnapshotEqual(a, b) {
    if (a.owner !== b.owner || !keyListEqual(a.keys, b.keys) || a.entries.length !== b.entries.length) { return false; }
    for (let i = 0; i < a.entries.length; i++) {
      const aa = a.entries[i], bb = b.entries[i];
      if (aa.key !== bb.key || aa.canvas !== bb.canvas || !contentEqual(aa.content, bb.content)) { return false; }
    }
    return true;
  }
  // Native wood is setup, not measured work. Every measured frame must then
  // preserve the complete wood owner/key/canvas/byte snapshot.
  function prewarmWood(r, b) {
    if (!b.wood || Math.round(b.w) < 16 || Math.round(b.h) < 12) { return; }
    const f = deps.snapped(r, b);
    r.wood_texture(f.w, f.h, b.wood_seed);
  }
  // Trace allocations, pixel writes, source-use ordering and canvas resets.
  // Every patched prototype/descriptor is restored in finally.
  function traceFrame(r, draw) {
    const before = cacheSnapshot(r), woodBefore = woodSnapshot(r);
    const scratchBefore = r._scratch || null, scratchContentBefore = canvasContent(scratchBefore);
    const ops = [], restores = [];
    let seq = 0, output;
    function record(op) { op.seq = seq++; ops.push(op); }
    const proto = CanvasRenderingContext2D.prototype;
    function wrapContext(name, makeOp, after) {
      const original = proto[name];
      if (typeof original !== 'function') { return; }
      proto[name] = function() {
        const op = makeOp(this, arguments);
        record(op);
        const result = original.apply(this, arguments);
        if (after) { after(op); }
        return result;
      };
      restores.push(() => { proto[name] = original; });
    }
    try {
      const originalCreate = document.createElement;
      document.createElement = function(tag) {
        const created = originalCreate.apply(document, arguments);
        if (String(tag).toLowerCase() === 'canvas') {
          record({ type: 'allocate', destination: created, source: null });
        }
        return created;
      };
      restores.push(() => { document.createElement = originalCreate; });
      wrapContext('drawImage', (ctx, args) => {
        const source = args[0];
        return { type: 'drawImage', destination: ctx.canvas,
          source: source && typeof source.getContext === 'function' ? source : null,
          alpha: ctx.globalAlpha, args: Array.prototype.slice.call(args, 1) };
      }, op => {
        // Mid-draw source copies feed the content-integrity checks, which only
        // ever inspect face entries, wood textures and the scratch composite.
        // Skip very large sources (capture layers): their multi-MB copies are
        // pure memory churn, and reading them mid-draw can also perturb
        // GPU-backed rendering (readback demotion mid-frame).
        if (op.source && op.source.width * op.source.height <= SOURCE_COPY_MAX_PIXELS) {
          op.sourceContent = canvasContent(op.source);
        }
      });
      wrapContext('fillRect', (ctx, args) => ({ type: 'fillRect', destination: ctx.canvas,
        source: null, style: ctx.fillStyle, args: Array.prototype.slice.call(args) }));
      wrapContext('clearRect', (ctx, args) => ({ type: 'clearRect', destination: ctx.canvas,
        source: null, args: Array.prototype.slice.call(args) }));
      wrapContext('putImageData', (ctx, args) => ({ type: 'putImageData', destination: ctx.canvas,
        source: null, args: Array.prototype.slice.call(args) }));
      ['strokeRect', 'fill', 'stroke', 'fillText', 'strokeText', 'drawFocusIfNeeded'].forEach(name => {
        wrapContext(name, (ctx, args) => ({ type: name, destination: ctx.canvas,
          source: null, args: Array.prototype.slice.call(args) }));
      });
      wrapContext('reset', (ctx, args) => ({ type: 'contextReset', destination: ctx.canvas,
        source: null, args: Array.prototype.slice.call(args) }));
      ['width', 'height'].forEach(property => {
        const descriptor = Object.getOwnPropertyDescriptor(HTMLCanvasElement.prototype, property);
        if (!descriptor || !descriptor.get || !descriptor.set) { return; }
        Object.defineProperty(HTMLCanvasElement.prototype, property, {
          configurable: descriptor.configurable, enumerable: descriptor.enumerable,
          get: descriptor.get,
          set: function(value) {
            record({ type: 'reset', destination: this, source: null, property: property, value: value });
            return descriptor.set.call(this, value);
          }
        });
        restores.push(() => { Object.defineProperty(HTMLCanvasElement.prototype, property, descriptor); });
      });
      output = draw();
    } finally {
      for (let i = restores.length - 1; i >= 0; i--) { restores[i](); }
    }
    const scratchAfter = r._scratch || null;
    return { before: before, after: cacheSnapshot(r), woodBefore: woodBefore, woodAfter: woodSnapshot(r),
      scratchBefore: scratchBefore, scratchAfter: scratchAfter,
      scratchContentBefore: scratchContentBefore, scratchContentAfter: canvasContent(scratchAfter),
      ops: ops, output: output, outputCanvas: r.canvas };
  }
  function classifyFrame(traced, knownRecords, knownScratch) {
    const beforeRecords = cacheRecords(traced.before), afterRecords = cacheRecords(traced.after);
    const records = knownRecords.slice();
    afterRecords.forEach(record => addRecord(records, record)); beforeRecords.forEach(record => addRecord(records, record));
    const woodEntries = traced.woodBefore.entries.concat(traced.woodAfter.entries);
    const wood = woodEntries.map(entry => entry.canvas).filter((canvas, index, all) =>
      canvas && all.indexOf(canvas) === index);
    const presentations = traced.ops.filter(op => op.destination === traced.output);
    const wrongOutputOps = traced.output === traced.outputCanvas ? [] : traced.ops.filter(op =>
      op.destination === traced.outputCanvas);
    const registered = new Set();
    function register(canvas) { if (canvas) { registered.add(canvas); } }
    register(traced.output); register(traced.outputCanvas);
    register(traced.scratchBefore); register(traced.scratchAfter);
    records.forEach(record => register(record.canvas));
    woodEntries.forEach(entry => register(entry.canvas));
    knownScratch.forEach(register);
    const allocations = traced.ops.filter(op => op.type === 'allocate');
    const unexpectedAllocations = allocations.filter(op => !registered.has(op.destination));
    const unexpectedCanvasOps = traced.ops.filter(op => op.destination && op.type !== 'allocate' &&
      !registered.has(op.destination));
    const unexpectedSources = traced.ops.filter(op => op.type === 'drawImage' && op.source &&
      !registered.has(op.source));
    const outputSourceOps = traced.ops.filter(op => op.type === 'drawImage' &&
      (op.source === traced.output || op.source === traced.outputCanvas));
    // Directed source -> destination edges must be acyclic and every
    // participating offscreen canvas must reach the real output/layer.
    const graphCanvases = new Set(registered);
    traced.ops.forEach(op => {
      if (op.destination) { graphCanvases.add(op.destination); }
      if (op.source) { graphCanvases.add(op.source); }
    });
    const offscreen = Array.from(graphCanvases).filter(canvas =>
      canvas !== traced.output && canvas !== traced.outputCanvas);
    const indices = new Map(offscreen.map((canvas, index) => [canvas, index]));
    const edges = offscreen.map(() => []), reverse = offscreen.map(() => []);
    const participants = new Set(), directToOutput = new Set();
    traced.ops.forEach(op => {
      const sourceIndex = indices.get(op.source), destinationIndex = indices.get(op.destination);
      if (sourceIndex !== undefined) { participants.add(sourceIndex); }
      if (destinationIndex !== undefined) { participants.add(destinationIndex); }
      if (op.type !== 'drawImage' || sourceIndex === undefined) { return; }
      if (op.destination === traced.output) { directToOutput.add(sourceIndex); }
      if (destinationIndex !== undefined) {
        edges[sourceIndex].push(destinationIndex); reverse[destinationIndex].push(sourceIndex);
      }
    });
    const reachesOutput = new Set(directToOutput), queue = Array.from(directToOutput);
    for (let i = 0; i < queue.length; i++) {
      reverse[queue[i]].forEach(parent => {
        if (!reachesOutput.has(parent)) { reachesOutput.add(parent); queue.push(parent); }
      });
    }
    const disconnected = Array.from(participants).filter(index => !reachesOutput.has(index))
      .map(index => offscreen[index]);
    const states = offscreen.map(() => 0);
    let cycle = false;
    function visit(index) {
      if (states[index] === 1) { cycle = true; return; }
      if (states[index] === 2) { return; }
      states[index] = 1;
      edges[index].forEach(visit);
      states[index] = 2;
    }
    for (let i = 0; i < offscreen.length; i++) { visit(i); }
    // A canvas may be written only before its first use as a source in this
    // frame. This applies to output presentation and offscreen composites.
    const writeTypes = new Set(['drawImage', 'fillRect', 'clearRect', 'putImageData', 'reset',
      'contextReset', 'strokeRect', 'fill', 'stroke', 'fillText', 'strokeText', 'drawFocusIfNeeded']);
    const postUseWrites = [];
    offscreen.forEach(canvas => {
      const uses = traced.ops.filter(op => op.type === 'drawImage' && op.source === canvas);
      if (!uses.length) { return; }
      const firstUse = Math.min.apply(null, uses.map(op => op.seq));
      traced.ops.forEach(op => {
        if (op.destination === canvas && writeTypes.has(op.type) && op.seq > firstUse) {
          postUseWrites.push(op);
        }
      });
    });
    const prewarmedWoodWrites = traced.ops.filter(op => writeTypes.has(op.type) &&
      traced.woodBefore.entries.some(entry => entry.canvas === op.destination));
    // Source bytes at each use must match both frame-boundary snapshots.
    const contentErrors = [];
    function contentError(message) { if (contentErrors.indexOf(message) < 0) { contentErrors.push(message); } }
    traced.ops.forEach(op => {
      if (op.type !== 'drawImage' || !op.sourceContent) { return; }
      const beforeFace = beforeRecords.find(record => record.canvas === op.source);
      const afterFace = afterRecords.find(record => record.canvas === op.source);
      const beforeWood = traced.woodBefore.entries.find(entry => entry.canvas === op.source);
      const afterWood = traced.woodAfter.entries.find(entry => entry.canvas === op.source);
      if (beforeFace && !contentEqual(beforeFace.content, op.sourceContent)) { contentError('face changed before use'); }
      if (afterFace && !contentEqual(op.sourceContent, afterFace.content)) { contentError('face changed after use'); }
      if (beforeWood && !contentEqual(beforeWood.content, op.sourceContent)) { contentError('wood changed before use'); }
      if (afterWood && !contentEqual(op.sourceContent, afterWood.content)) { contentError('wood changed after use'); }
      if (op.source === traced.scratchAfter &&
          !contentEqual(op.sourceContent, traced.scratchContentAfter)) { contentError('scratch changed after use'); }
    });
    const presented = [], directBlits = [], unrecognizedBlits = [];
    function present(record, op) {
      const existing = presented.find(item => sameRecord(item, record));
      if (existing) { existing.operations++; return; }
      const beforeRecord = beforeRecords.find(item => sameRecord(item, record));
      const afterRecord = afterRecords.find(item => sameRecord(item, record));
      const scratch = record.route === 'disabled-scratch';
      presented.push({ route: record.route, key: record.key, entry: record.entry,
        canvas: record.canvas, operations: 1,
        destinationOps: traced.ops.filter(item => item.destination === record.canvas && item.type !== 'allocate').length,
        existedBefore: !!beforeRecord || (scratch && traced.scratchBefore === record.canvas),
        current: !!afterRecord || (scratch && traced.scratchAfter === record.canvas),
        beforeContent: beforeRecord ? beforeRecord.content : scratch ? traced.scratchContentBefore : null,
        atPresentation: op.sourceContent || null,
        afterContent: afterRecord ? afterRecord.content : scratch ? traced.scratchContentAfter : null });
    }
    presentations.forEach(op => {
      if (op.type !== 'drawImage') { return; }
      let recognized = false;
      if (op.source && op.args.length === 8) {
        records.forEach(record => {
          if (record.canvas === op.source) { present(record, op); recognized = true; }
        });
        if (op.source === traced.scratchBefore || op.source === traced.scratchAfter ||
            knownScratch.indexOf(op.source) >= 0) {
          present({ route: 'disabled-scratch', key: null, entry: null, canvas: op.source }, op);
          recognized = true;
        }
      }
      // Direct wood is source plus four args; all other output blits fail.
      if (!recognized && op.source && op.args.length === 4 && wood.indexOf(op.source) >= 0) {
        directBlits.push(op); recognized = true;
      }
      if (!recognized) { unrecognizedBlits.push(op); }
    });
    function captureSetup(op) {
      if (traced.output === traced.outputCanvas ||
          ['allocate', 'reset', 'clearRect'].indexOf(op.type) < 0) { return false; }
      return !presentations.some(other => other.seq < op.seq &&
        ['allocate', 'reset', 'clearRect'].indexOf(other.type) < 0 && writeTypes.has(other.type));
    }
    const unrecognizedOutputWrites = presentations.filter(op =>
      op.type !== 'drawImage' && op.type !== 'fillRect' && !captureSetup(op));
    const integrityErrors = [];
    function integrityError(message) { if (integrityErrors.indexOf(message) < 0) { integrityErrors.push(message); } }
    unexpectedAllocations.forEach(() => integrityError('unexpected allocation'));
    unexpectedCanvasOps.forEach(() => integrityError('unregistered destination'));
    unexpectedSources.forEach(() => integrityError('unregistered source'));
    outputSourceOps.forEach(() => integrityError('output used as source'));
    wrongOutputOps.forEach(() => integrityError('write around capture layer'));
    unrecognizedOutputWrites.forEach(op => integrityError('unrecognized output ' + op.type));
    prewarmedWoodWrites.forEach(op => integrityError('prewarmed wood ' + op.type));
    postUseWrites.forEach(op => integrityError('post-use ' + op.type));
    disconnected.forEach(() => integrityError('disconnected canvas'));
    if (cycle) { integrityError('canvas cycle'); }
    contentErrors.forEach(integrityError);
    const directFills = presentations.filter(op => op.type === 'fillRect').length;
    const face = presented.some(p => p.route === 'face');
    const scratch = presented.some(p => p.route === 'disabled-scratch');
    const direct = directBlits.length > 0 || directFills > 0;
    const invalid = unrecognizedBlits.length > 0 || integrityErrors.length > 0;
    const route = invalid || (face ? 1 : 0) + (scratch ? 1 : 0) + (direct ? 1 : 0) > 1 ? 'mixed' :
      face ? 'face' : scratch ? 'disabled-scratch' : direct ? 'direct' : 'blank';
    return Object.assign({}, traced, { presentations: presentations, presented: presented,
      directFills: directFills, directBlits: directBlits, unrecognizedBlits: unrecognizedBlits,
      allocations: allocations, unexpectedAllocations: unexpectedAllocations,
      unexpectedCanvasOps: unexpectedCanvasOps, unexpectedSources: unexpectedSources,
      outputSourceOps: outputSourceOps, wrongOutputOps: wrongOutputOps,
      unrecognizedOutputWrites: unrecognizedOutputWrites, prewarmedWoodWrites: prewarmedWoodWrites,
      postUseWrites: postUseWrites, disconnected: disconnected, cycle: cycle,
      contentErrors: contentErrors, integrityErrors: integrityErrors, route: route });
  }
  function classifyRealFrame(traced, r, initial, initialWood, knownRecords, knownScratch) {
    const frame = classifyFrame(traced, knownRecords, knownScratch);
    frame.count = cacheCount(r);
    frame.cacheUnchanged = cacheSnapshotEqual(initial, frame.after);
    frame.stable = cacheSnapshotEqual(frame.before, frame.after);
    frame.woodUnchanged = woodSnapshotEqual(traced.woodBefore, traced.woodAfter);
    frame.woodInitialUnchanged = woodSnapshotEqual(initialWood, traced.woodAfter);
    cacheRecords(frame.after).forEach(record => addRecord(knownRecords, record));
    if (r._scratch && knownScratch.indexOf(r._scratch) < 0) { knownScratch.push(r._scratch); }
    return frame;
  }
  function expectedRoutes(route, expectCached, disabled) {
    if (!expectCached) { const fallback = disabled ? 'disabled-scratch' : 'direct';
      return [fallback, fallback, fallback, fallback]; }
    return route === 'face' ? ['face', 'face', 'face', 'face'] : null; }
  function presentationFor(frame, route) {
    const matches = frame.presented.filter(p => p.route === route);
    return matches.length === 1 ? matches[0] : null; }
  function samePresentation(a, b) {
    return !!a && !!b && a.key === b.key && a.entry === b.entry && a.canvas === b.canvas; }
  function sequenceError(message, errors) {
    return { ok: false, error: message, errors: errors || [message] };
  }
  function comparableDelta(delta) {
    return !!delta && !delta.lengthMismatch && !delta.dimensionMismatch;
  }
  function exactDelta(delta) {
    return comparableDelta(delta) && delta.max === 0 && delta.changed === 0 && delta.mean === 0;
  }
  function validateSequence(frames, route, expectCached, disabled) {
    const expected = expectedRoutes(route, expectCached, disabled);
    if (!expected) { return sequenceError('unknown cached route ' + route); }
    if (frames.length !== 4) { return sequenceError('expected three measured frames plus one verification frame'); }
    const errors = [];
    function reject(message) { errors.push(message); }
    for (let i = 0; i < 4; i++) {
      const frame = frames[i], prefix = 'frame' + (i + 1);
      if (frame.route !== expected[i]) {
        reject(prefix + ' route ' + frame.route + ' != ' + expected[i]);
      }
      if (frame.unrecognizedBlits.length || frame.integrityErrors.length || frame.wrongOutputOps.length) {
        reject(prefix + ' integrity: ' + frame.integrityErrors.join(',') +
          ',unrecognized=' + frame.unrecognizedBlits.length);
      }
      // Capture layers are expected once per frame. A cold face or scratch
      // allocation is allowed only in its staging frame; wood is prewarmed.
      const capture = frame.output !== frame.outputCanvas;
      let expectedAllocations = capture ? 1 : 0;
      if (expected[i] === 'face' && i === 0) { expectedAllocations++; }
      if (expected[i] === 'disabled-scratch' && frame.scratchBefore !== frame.scratchAfter) {
        expectedAllocations++;
      }
      if (frame.allocations.length !== expectedAllocations) {
        reject(prefix + ' allocations ' + frame.allocations.length + ' != ' + expectedAllocations);
      }
      if (!frame.woodUnchanged || !frame.woodInitialUnchanged) {
        reject(prefix + ' changed prewarmed wood state or bytes');
      }
      if (frame.delta && frame.delta.dimensionMismatch) { reject(prefix + ' output/oracle dimensions differ'); }
      if (frame.delta && frame.delta.lengthMismatch) { reject(prefix + ' output/oracle byte lengths differ'); }
      if (!exactDelta(frame.delta)) { reject(prefix + ' failed independent byte-exact oracle'); }
      if (!comparableDelta(frame.oracleCoverage)) {
        reject(prefix + ' oracle/blank dimensions or byte lengths differ');
      }
      if (!frame.oracleNonblank) { reject(prefix + ' has a blank independent oracle'); }
      if (expected[i] === 'direct') {
        // Zero seasonal fills are valid (tiny autumn). The independent
        // nonblank oracle and exact delta prove visible direct output.
        if (frame.presented.length !== 0 || frame.directBlits.length !== 1) {
          reject(prefix + ' is not one direct wood blit without face/scratch presentation');
        }
      }
      if (expected[i] === 'disabled-scratch') {
        const scratch = presentationFor(frame, 'disabled-scratch');
        if (!scratch || scratch.operations !== 1 || scratch.destinationOps === 0 || !scratch.current ||
            !contentEqual(scratch.atPresentation, scratch.afterContent)) {
          reject(prefix + ' is not an independent, post-write-free disabled scratch draw');
        }
      }
      if (expected[i] !== 'face' && (!frame.cacheUnchanged || !frame.stable)) {
        reject(prefix + ' changed fallback face cache state or bytes');
      }
    }
    if (!expectCached) {
      return errors.length ? sequenceError(errors.join(' | '), errors) : { ok: true };
    }
    const first = presentationFor(frames[0], 'face');
    if (!first || first.operations !== 1 || first.destinationOps === 0 ||
        first.existedBefore || !first.current || frames[0].stable || frames[0].count !== 1 ||
        frames[0].after.ownerKeys.join(',') !== 'face' ||
        !contentEqual(first.atPresentation, first.afterContent)) {
      reject('face frame1 did not stage and present one new face-only entry with stable bytes');
    }
    let previous = first;
    for (let i = 1; i < 4; i++) {
      const current = presentationFor(frames[i], 'face');
      if (!current || current.operations !== 1 || current.destinationOps !== 0 ||
          !current.existedBefore || !current.current || !frames[i].stable ||
          frames[i].count !== 1 || !samePresentation(previous, current)) {
        reject('face frame' + (i + 1) + ' did not hit the same entry without rebake');
      } else if (!contentEqual(previous.atPresentation, current.beforeContent) ||
          !contentEqual(previous.atPresentation, current.atPresentation) ||
          !contentEqual(previous.atPresentation, current.afterContent)) {
        reject('face frame' + (i + 1) + ' changed settled canvas bytes');
      }
      if (current) { previous = current; }
    }
    return errors.length ? sequenceError(errors.join(' | '), errors) : { ok: true };
  }

  return {
    cacheCount: cacheCount,
    cacheSnapshot: cacheSnapshot,
    cacheSnapshotEqual: cacheSnapshotEqual,
    cacheRecords: cacheRecords,
    woodSnapshot: woodSnapshot,
    prewarmWood: prewarmWood,
    traceFrame: traceFrame,
    classifyRealFrame: classifyRealFrame,
    expectedRoutes: expectedRoutes,
    comparableDelta: comparableDelta,
    exactDelta: exactDelta,
    validateSequence: validateSequence
  };
}
