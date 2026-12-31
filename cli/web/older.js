// WebGPU's compatibility mode, for graphics chips that don't reach all of WebGPU (older phones with OpenGL ES 3.1, in Chrome since 146).
// Loaded only where the browser finds nothing better, and then the game and its drawing commands are the same as everywhere: what the
// mode forbids is changed here, on the way to the card. Its rules: github.com/gpuweb/gpuweb/blob/main/proposals/compatibility-mode.md
// A new effect must run in it, too: cli/tests/older.test.mjs draws all of them.

/** Dots of the canvas's longer side. Such a chip takes pictures of 4096, and on high quality the light is drawn up to 1.5 times as large as the canvas (`Ease` in kit/plain). */
export const MOST = 2730;

/** The way to such a chip, or null where the browser doesn't know the mode or finds no chip for it. */
export const findOlder = (options) => navigator.gpu.requestAdapter({ ...options, featureLevel: 'compatibility' }).catch(() => null);

/** What the device is asked for beyond the mode's own limits: figures and crowds read their joints from storage in the vertex step.
 *  A chip that has none there draws only games without figures. */
export const olderLimits = ({ limits: { maxStorageBuffersInVertexStage: n } }) => (n ? { requiredLimits: { maxStorageBuffersInVertexStage: Math.min(2, n) } } : undefined);

/** The same shader for that mode: a flat value may come from any corner, a slope is as fine as the chip makes it, and depth is read as a plain picture. So a game's own shader may read a
 *  `texture_depth_2d` with textureLoad, and compares only in a `texture_depth_2d_array`, as the engine's do; no comment inside a textureLoad(..). */
export function olderShader(code) {
  let out = code.replace(/@interpolate\(\s*flat\s*(?:,\s*first\s*)?\)/g, '@interpolate(flat, either)').replace(/\b(dpdx|dpdy|fwidth)Fine\b/g, '$1');
  for (const [, name] of [...out.matchAll(/(?<!\/\/[^\n]*)\bvar\s+(\w+)\s*:\s*texture_depth_2d\s*;/g)]) {
    out = out.replace(new RegExp(`(\\bvar\\s+${name}\\s*:\\s*)texture_depth_2d(\\s*;)`, 'g'), '$1texture_2d<f32>$2');
    const read = new RegExp(`\\btextureLoad\\(\\s*${name}\\s*,`, 'g');
    for (let m; (m = read.exec(out));) {
      let end = out.indexOf('(', m.index), open = 0;
      do { open += out[end] === '(' ? 1 : out[end] === ')' ? -1 : 0; end += 1; } while (open && end < out.length);
      out = `${out.slice(0, end)}.x${out.slice(end)}`;
    }
  }
  return out;
}
/** One line of a layout for that mode: the depth that `olderShader` reads as a plain picture, and storage only for the colours of a picture
 *  (`harm`) on a chip that has none for the corners. */
export function olderEntry(entry, { maxStorageBuffersInVertexStage: n }) {
  if (entry.texture?.sampleType === 'depth' && entry.texture.viewDimension === '2d') return { ...entry, texture: { ...entry.texture, sampleType: 'unfilterable-float' } };
  return entry.buffer?.type === 'read-only-storage' && n === 0 ? { ...entry, visibility: GPUShaderStage.FRAGMENT } : entry;
}
