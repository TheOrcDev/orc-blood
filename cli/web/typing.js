// What of a game's words is for the hands: places to tap, and the line in which a player types to somebody who talks (CONTRACT.md, "Text, boxes, icons and
// images"). The game says where, and gets no more than an action or the words. It may be anybody's, so the page alone owns the line: that it is there only
// while somebody hears, can be seen wherever a game puts it, says that an AI answers, and that none of its keys reach the game.
import { plain } from './voice.js';

const FINGER = 44, READS = 16, NARROW = 240, HINT = 60;      // pixels: what a finger finds, and letters below which an iPhone zooms into a line

/** How much of the picture a phone's keyboard covers, above and below. `view`: { top, height }, `eye`: the browser's visualViewport. One phone moves the
 *  page up under the keyboard, another makes the window smaller, and in a zoomed page it says nothing about keyboards. */
export function under({ top, height }, eye) {
  if (!eye || eye.scale > 1.05) return { top: 0, bottom: 0 };
  const px = (n) => Math.max(0, Math.round(n));
  return { top: px(eye.offsetTop - top), bottom: px(top + height - eye.offsetTop - eye.height) };
}

const between = (x, least, most) => Math.max(least, Math.min(x, Math.max(least, most)));
/** The line where the game wants it, but whole on the picture and large enough to be read. All in pixels but the size; `edges`: what a notch or a keyboard covers. */
export function placed(field, { unit, width, height, edges }) {
  const size = between(field.size, 2, 8), wide = Math.min(Math.max(NARROW, field.w * unit), width - edges.left - edges.right - 16), high = Math.max(FINGER, size * 2 * unit), at = field.corner;
  // from an edge inwards, or from the middle to both sides
  const along = (v, near, far, whole, long, edge) => (edge ? between(v, 0, whole - near - far - long) : between(v, near + (long - whole) / 2, (whole - long) / 2 - far));
  return { size, wide, high, x: along(field.x * unit, edges.left, edges.right, width, wide, /[lr]/.test(at)) / unit, y: along(field.y * unit, edges.top, edges.bottom, height, high, /^[tb]/.test(at)) / unit };
}

/** How high the line stands by itself, in pixels: { low, fixed }. `fixed` to the bottom it goes up with it, and `low` counts from there; any other is only kept
 *  whole on the picture, and `low` counts from the picture's lower end. `edges`: what a notch or a keyboard covers, without what `above` adds, or it would swing. */
export function lowOf({ field, unit, width, height }, edges) {
  const { y, high } = placed(field, { unit, width, height, edges });
  if (/^b/.test(field.corner)) return { low: y * unit, fixed: true };
  return { low: /^t/.test(field.corner) ? height - edges.top - y * unit - high : height / 2 - y * unit - high / 2, fixed: false };
}
/** How far the lower edge has to go up, so that the page's own Controls button doesn't lie on the line and its cross. `form`, `button`: where the two are now;
 *  `floor`: the lower end of the picture. All in pixels. */
export function above({ low, fixed = true, form, button, floor, height }) {
  const beside = !button?.height || form.right + 6 <= button.left || form.left >= button.right + 6;
  if (beside || button.top < floor - height / 2) return 0;
  const need = Math.round(floor - button.top + 6);
  return low >= need ? 0 : fixed ? Math.round(need - low) : need;
}

export class Hands {
  /** `words`: the element of the words. This lies over it. */
  constructor(words) {
    this.words = words;
    this.place = document.createElement('div');
    this.place.id = 'hands';
    this.buttons = [];
    this.line = null;
    this.on = null;
    this.typing = false;
    this.moved = false;      // whether the line came, went or changed its place since somebody looked
  }
  /** `on`: { tap(action), type(who, words), leave(who), typing(yes, to), `to` is what takes the keys instead, hears(): whether anybody is there, real(): whether that is an AI }. Without it all is only there to be seen, as in `orc see`. */
  connect(on) { this.on = on; this.look(); }
  /** Asked after every picture: when nobody hears any more the line goes, whatever the game writes. */
  look() { if (this.line && this.on) { if (!this.on.hears()) this.shut(); else this.line.ai.hidden = !this.on.real(); } }
  /** `put(style, w)` places something as the words are placed. */
  lay(field, all, put, { unit, scale = 1, width, height, edges }) {
    const taps = all.slice(0, 32);
    if (this.on && !this.on.hears()) field = null;
    if (!field && !taps.length && !this.place.isConnected) return;
    if (!this.place.isConnected) this.words.after(this.place);
    taps.forEach((t, i) => {
      const e = this.buttons[i] ??= this.button();
      put(e.style, t);
      Object.assign(e.style, { width: `${t.w * unit}px`, height: `${t.h * unit}px` });
      e.does = t.action;
      if (e.getAttribute('aria-label') !== t.says) e.setAttribute('aria-label', t.says);
      // never over the line
      if (!e.isConnected) this.place.insertBefore(e, this.line?.form ?? null);
    });
    for (const e of this.buttons.splice(taps.length)) e.remove();
    if (!field) { this.shut(); return; }
    // another person's line is another line: nothing half typed goes to them
    if (this.line && this.line.who !== field.who) this.shut();
    const l = this.line ??= this.open(field.who);
    const { size, wide, high, x, y } = placed(field, { unit, width, height, edges });
    put(l.form.style, { corner: field.corner, x, y });
    Object.assign(l.form.style, { width: `${wide}px`, height: `${high}px`, fontSize: `${Math.max(READS, size * unit * scale)}px` });
    // it may stand where the page has a button of its own
    l.at = { field, unit, width, height };
    this.moved = true;
    if (l.hint !== field.says) this.hint(field.says);
    this.look();
  }
  button() {
    const e = document.createElement('button');
    e.type = 'button';
    // only the way down: a button of the mouse that went down on the picture and comes up here has to be heard
    e.addEventListener('pointerdown', (x) => x.stopPropagation());
    e.addEventListener('mousedown', (x) => x.preventDefault());
    e.addEventListener('keydown', (x) => { if (['Enter', 'Space'].includes(x.code)) x.stopPropagation(); });
    e.addEventListener('click', (x) => { x.stopPropagation(); e.blur(); this.on?.tap(e.does); });
    return e;
  }
  hint(text) {
    this.line.hint = text;
    const says = [...plain(text)].slice(0, HINT).join('') || 'Say something';
    this.line.field.placeholder = says;
    this.line.field.setAttribute('aria-label', says);
  }
  open(who) {
    const form = document.createElement('form'), field = document.createElement('input'), cross = document.createElement('button'), ai = document.createElement('span');
    // Beside the words and not in the hint, which is the game's and goes with the first letter
    ai.className = 'ai';
    ai.textContent = 'AI answers';
    ai.hidden = true;
    Object.assign(field, { type: 'text', maxLength: 200, autocomplete: 'off', spellcheck: false, enterKeyHint: 'send', name: 'words' });
    cross.type = 'button';
    cross.textContent = '×';
    cross.setAttribute('aria-label', 'Leave');
    form.append(field, ai, cross);
    for (const e of ['keydown', 'keyup', 'keypress', 'pointerdown', 'click', 'wheel']) form.addEventListener(e, (x) => x.stopPropagation());
    const send = () => { if (this.on?.type(who, field.value)) field.value = ''; };
    // an Android keyboard tells of its Send key only in this way: its keydown says nothing but 229
    form.addEventListener('submit', (x) => { x.preventDefault(); send(); });
    field.addEventListener('keydown', (x) => {
      // an Enter that ends a word in Japanese or Chinese writing sends nothing
      if (x.isComposing || x.keyCode === 229) return;
      if (x.key === 'Enter') { x.preventDefault(); if (!x.repeat) send(); }
    });
    // on its cross, too
    form.addEventListener('keydown', (x) => { if (x.key === 'Escape' && !x.isComposing && x.keyCode !== 229) { x.preventDefault(); this.leave(); } });
    field.addEventListener('focus', () => this.types(true));
    field.addEventListener('blur', (x) => this.types(false, x.relatedTarget));
    // the line keeps the keys while a finger goes to the cross: else a phone's keyboard goes away, all moves, and the finger finds nothing
    for (const e of ['pointerdown', 'mousedown']) form.addEventListener(e, (x) => { if (x.target !== field) x.preventDefault(); });
    cross.addEventListener('click', () => { cross.blur(); this.leave(); });
    this.place.append(form);
    return { who, form, field, ai, hint: null };
  }
  types(yes, to = null) { if (yes !== this.typing) { this.typing = yes; this.on?.typing(yes, to); } }
  shut() { if (!this.line) return; const { form } = this.line; this.line = null; this.moved = true; form.remove(); this.types(false); }
  leave() {
    if (!this.line) return;
    this.line.field.value = '';
    if (this.line.form.contains(document.activeElement)) document.activeElement.blur();
    this.on?.leave(this.line.who);
  }
  /** A key that the line doesn't have: Escape leaves it all the same, and Enter goes into it if the game has no use for Enter. True when it was meant for the line. */
  key(e, enter) {
    if (!this.line || !this.on || e.repeat || e.metaKey || e.ctrlKey || e.altKey) return false;
    if (e.code === 'Escape') { e.preventDefault(); this.leave(); return true; }
    if (e.code !== 'Enter' || enter || e.target?.closest?.('button, a, input')) return false;
    e.preventDefault();
    document.exitPointerLock?.();
    this.line.field.focus();
    return true;
  }
  clear() { this.shut(); for (const e of this.buttons.splice(0)) e.remove(); this.place.remove(); this.on = null; }
}
