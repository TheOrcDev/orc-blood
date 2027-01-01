// What `orc see --unseen` says: how much of a picture went to the graphics card and never became a point of it.
const share = (n, of) => `${of ? Math.round(100 * n / of) : 0}%`, k = (n) => (n >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : n >= 1e4 ? `${Math.round(n / 1e3)}k` : String(n));
const NAMES = { picture: 'the picture', mirror: 'the wet floor\'s mirror', sun: 'the sun\'s shadows', lamp: 'the lamps\' shadows' };

/** The passes of one kind together. For shadows `seen` is what the picture looks at. */
export function byKind(passes) {
  const out = new Map();
  for (const p of passes) {
    if (!NAMES[p.kind]) continue;
    const o = out.get(p.kind) ?? { kind: p.kind, passes: 0, things: 0, thingsSeen: 0, triangles: 0, trianglesSeen: 0, outside: 0, small: 0, back: 0, hidden: 0 };
    out.set(p.kind, o);
    if (p.again) { o.again = (o.again ?? 0) + p.triangles; continue; }
    const w = p.wholeThings, b = p.byTriangle;
    o.passes += 1;
    o.things += p.things;
    o.thingsSeen += p.read ?? p.shown;
    o.triangles += p.triangles;
    o.trianglesSeen += b.useful;
    o.outside += w.outside + b.outside;
    o.small += b.small;
    o.back += b.back;
    o.hidden += b.hidden + b.unread;
  }
  return [...out.values()];
}
export function unseenLines(kinds) {
  return kinds.map((o) => `${NAMES[o.kind]}: ${o.thingsSeen}/${o.things} things and ${k(o.trianglesSeen)}/${k(o.triangles)} triangles (${share(o.trianglesSeen, o.triangles)}) are seen; the rest is outside ${share(o.outside, o.triangles)}, `
    + `smaller than a point ${share(o.small, o.triangles)}, ${o.kind === 'picture' || o.kind === 'mirror' ? `turned away ${share(o.back, o.triangles)}, ` : ''}${o.kind === 'sun' ? 'where nobody looks' : 'behind others'} ${share(o.hidden, o.triangles)}`);
}
