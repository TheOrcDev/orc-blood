// WebGPU's compatibility mode, for graphics chips that don't reach all of WebGPU (older phones with OpenGL ES 3.1, in Chrome since 146).
// Loaded only where the browser finds nothing better, and then the game and its drawing commands are the same as everywhere: what the
// mode forbids is changed here, on the way to the card. Its rules: github.com/gpuweb/gpuweb/blob/main/proposals/compatibility-mode.md
// A new effect must run in it, too: cli/tests/older.test.mjs draws all of them.

/** Dots of the canvas's longer side. Such a chip takes pictures of 4096, and on high quality the light is drawn up to 1.5 times as large as the canvas (`Ease` in kit/plain). */
export const MOST = 2730;

/** The way to such a chip, or null where the browser doesn't know the mode or finds no chip for it. */
export const findOlder = (options) => navigator.gpu.requestAdapter({ ...options, featureLevel: 'compatibility' });

/** What the device is asked for beyond the mode's own limits: figures and crowds read their joints from storage in the vertex step.
 *  A chip that has none there draws only games without figures. */
export const olderLimits = ({ limits }) => ({ requiredLimits: { maxStorageBuffersInVertexStage: Math.min(2, limits.maxStorageBuffersInVertexStage ?? 0) } });

/** The same shader for that mode: a flat value may come from any corner, and depth is read as a plain picture. */
export function olderShader(code) {
  let out = code.replace(/@interpolate\(\s*flat\s*\)/g, '@interpolate(flat, either)');
  for (const [, name] of [...out.matchAll(/\bvar\s+(\w+)\s*:\s*texture_depth_2d\s*;/g)]) {
    out = out.replace(new RegExp(`(\\bvar\\s+${name}\\s*:\\s*)texture_depth_2d(\\s*;)`), '$1texture_2d<f32>$2');
    const read = new RegExp(`\\btextureLoad\\(\\s*${name}\\s*,`, 'g');
    for (let m; (m = read.exec(out));) {
      let end = out.indexOf('(', m.index), open = 0;
      do { open += out[end] === '(' ? 1 : out[end] === ')' ? -1 : 0; end += 1; } while (open && end < out.length);
      out = `${out.slice(0, end)}.x${out.slice(end)}`;
    }
  }
  return out;
}
/** One line of a layout for that mode: the depth that `olderShader` reads as a plain picture. */
export const olderEntry = (entry) => (entry.texture?.sampleType === 'depth' && entry.texture.viewDimension === '2d' ? { ...entry, texture: { ...entry.texture, sampleType: 'unfilterable-float' } } : entry);
