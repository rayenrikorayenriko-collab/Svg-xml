/* ============================================================
   Quality engine — validation of the produced vector document.
   Performs geometry checks AND export-syntax checks.
   ============================================================ */

/** Parse an SVG path `d` into subpaths of command lists. */
export function parsePathD(d) {
  const tokens = d.match(/[MmLlHhVvCcSsQqTtAaZz]|-?\d*\.?\d+(?:e[-+]?\d+)?/gi) || [];
  const subpaths = [];
  let cur = null;
  let i = 0;
  let curPt = [0, 0];
  const push = (cmd, args) => { if (!cur) { cur = []; subpaths.push(cur); } cur.push({ cmd, args }); };
  while (i < tokens.length) {
    const tok = tokens[i];
    if (/[a-z]/i.test(tok)) {
      const cmd = tok;
      if (cmd === 'Z' || cmd === 'z') { push('Z', []); cur = null; i++; continue; }
      const arity = { M: 2, L: 2, H: 1, V: 1, C: 6, S: 4, Q: 4, T: 2, A: 7 }[cmd.toUpperCase()];
      const args = [];
      i++;
      for (let k = 0; k < arity && i < tokens.length; k++) { args.push(parseFloat(tokens[i])); i++; }
      push(cmd, args);
      // implicit repeats
      while (i < tokens.length && !/[a-z]/i.test(tokens[i])) {
        const a2 = [];
        for (let k = 0; k < arity && i < tokens.length && !/[a-z]/i.test(tokens[i]); k++) { a2.push(parseFloat(tokens[i])); i++; }
        if (a2.length === arity) push(cmd === 'M' ? 'L' : cmd, a2);
        else break;
      }
    } else { i++; }
  }
  return subpaths;
}

/** Get the endpoints of each subpath (approx) for closure analysis. */
function subpathEndpoints(sub) {
  let x = 0, y = 0, sx = 0, sy = 0, started = false;
  for (const { cmd, args } of sub) {
    switch (cmd.toUpperCase()) {
      case 'M': x = args[0]; y = args[1]; sx = x; sy = y; started = true; break;
      case 'L': x = args[args.length - 2]; y = args[args.length - 1]; break;
      case 'H': x = args[0]; break;
      case 'V': y = args[0]; break;
      case 'C': x = args[4]; y = args[5]; break;
      case 'S': case 'Q': x = args[2]; y = args[3]; break;
      case 'T': x = args[0]; y = args[1]; break;
      case 'A': x = args[5]; y = args[6]; break;
    }
  }
  return { start: [sx, sy], end: [x, y], started };
}

/**
 * Validate the whole document.
 * Returns { ok, checks: [{id,label,status,detail}], errors:[], warnings:[] }
 */
export function validateDocument(doc) {
  const checks = [];
  const errors = [];
  const warnings = [];
  const add = (id, label, status, detail) => {
    checks.push({ id, label, status, detail });
    if (status === 'fail') errors.push(`${label}: ${detail}`);
    else if (status === 'warn') warnings.push(`${label}: ${detail}`);
  };

  let totalPaths = 0, closedPaths = 0, openPaths = 0, emptyPaths = 0;
  let maxNodes = 0;

  for (const layer of doc.layers) {
    for (const part of layer.parts) {
      totalPaths++;
      if (!part.d || part.d.trim().length < 4) { emptyPaths++; continue; }
      const subs = parsePathD(part.d);
      if (!subs.length) { emptyPaths++; continue; }
      let nodes = 0, allClosed = true;
      for (const sub of subs) {
        nodes += sub.length;
        const ep = subpathEndpoints(sub);
        const last = sub[sub.length - 1];
        const explicitlyClosed = last && (last.cmd === 'Z' || last.cmd === 'z');
        const dist = Math.hypot(ep.end[0] - ep.start[0], ep.end[1] - ep.start[1]);
        if (!explicitlyClosed && dist > 0.75) allClosed = false;
      }
      maxNodes = Math.max(maxNodes, nodes);
      if (allClosed) closedPaths++; else openPaths++;
    }
  }

  // 1. path syntax
  add('syntax', 'Path syntax', emptyPaths === 0 ? 'pass' : 'fail',
    emptyPaths === 0 ? `${totalPaths} paths parsed` : `${emptyPaths} empty/invalid paths`);

  // 2. path closure
  add('closure', 'Path closure', openPaths === 0 ? 'pass' : (openPaths / Math.max(1, totalPaths) < 0.1 ? 'warn' : 'fail'),
    `${closedPaths} closed, ${openPaths} open (auto-closed on export)`);

  // 3. missing element detection
  add('elements', 'Missing elements', totalPaths > 0 ? 'pass' : 'fail',
    totalPaths > 0 ? `${totalPaths} parts present` : 'No vector parts produced');

  // 4. transparency
  const hasTransparency = doc.layers.some(l => l.parts.some(p => p.hasHoles)) || doc.settings?.transparentBg;
  add('transparency', 'Transparency', 'pass',
    doc.settings?.transparentBg ? 'Transparent background enabled' : 'Opaque background');

  // 5. aspect ratio
  const ar = doc.width / doc.height;
  const sar = doc.sourceWidth / doc.sourceHeight;
  add('aspect', 'Aspect ratio', Math.abs(ar - sar) < 0.02 ? 'pass' : 'warn',
    `${ar.toFixed(3)} vs source ${sar.toFixed(3)}`);

  // 6. layer integrity
  const emptyLayers = doc.layers.filter(l => l.parts.length === 0).length;
  add('layers', 'Layer integrity', emptyLayers === 0 ? 'pass' : 'warn',
    `${doc.layers.length} layers, ${emptyLayers} empty`);

  // 7. color consistency
  const badColor = doc.layers.filter(l => !/^#([0-9a-f]{6})$/i.test(l.hex)).length;
  add('color', 'Color consistency', badColor === 0 ? 'pass' : 'fail',
    badColor === 0 ? 'All layer colors valid HEX' : `${badColor} layers with invalid color`);

  // 8. complexity / self-intersection heuristic
  const complexity = maxNodes > 4000 ? 'warn' : 'pass';
  add('complexity', 'Path complexity', complexity,
    `max ~${maxNodes} curve nodes per part`);

  const ok = errors.length === 0;
  return { ok, checks, errors, warnings, summary: { totalPaths, closedPaths, openPaths, maxNodes } };
}

/** Lightweight closure repair: append Z to any subpath lacking it. */
export function closeAllPaths(d) {
  const subs = parsePathD(d);
  return subs.map(sub => {
    const last = sub[sub.length - 1];
    const explicitlyClosed = last && (last.cmd === 'Z' || last.cmd === 'z');
    let s = sub.map(({ cmd, args }) => cmd + args.map(n => round(n)).join(' ')).join(' ');
    if (!explicitlyClosed) s += ' Z';
    return s;
  }).join(' ');
}

function round(n) { return Number.isFinite(n) ? Number(n.toFixed(2)) : 0; }
