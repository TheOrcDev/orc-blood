// What of a game's words is for the hands: places to tap, and the line in which a player types to somebody who talks (CONTRACT.md, "Text, boxes, icons and
// images"). The game says where, and gets no more than an action or the words. The page alone owns the line: what it is for, that an AI answers, and
// that none of its keys reach the game.
import { plain } from './voice.js';

const FINGER = 44, READS = 16;      // pixels: what a finger finds, and letters below which an iPhone zooms into a line

/** How much of the picture a phone's keyboard covers, above and below. `view`: { top, height }, `eye`: the browser's visualViewport. One phone moves the
 *  page up under the keyboard, another makes the window smaller, and in a zoomed page it says nothing about keyboards. */
export function under({ top, height }, eye) {
  if (!eye || eye.scale > 1.05) return { top: 0, bottom: 0 };
  const px = (n) => Math.max(0, Math.round(n));
  return { top: px(eye.offsetTop - top), bottom: px(top + height - eye.offsetTop - eye.height) };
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
  }
  /** `on`: { tap(action), type(who, words), leave(who), typing(yes), real }. Without it all is only there to be seen, as in `orc see`. */
  connect(on) { this.on = on; if (this.line) this.hint(this.line.hint); }
  /** `put(style, w)` places something as the words are placed. */
  lay(field, taps, put, { unit, scale = 1 }) {
    if (!field && !taps.length && !this.place.isConnected) return;
    if (!this.place.isConnected) this.words.after(this.place);
    taps.forEach((t, i) => {
      const e = this.buttons[i] ??= this.button();
      put(e.style, t);
      Object.assign(e.style, { width: `${t.w * unit}px`, height: `${t.h * unit}px` });
      e.does = t.action;
      if (e.getAttribute('aria-label') !== t.says) e.setAttribute('aria-label', t.says);
      if (!e.isConnected) this.place.append(e);
    });
    for (const e of this.buttons.splice(taps.length)) e.remove();
    if (!field) { this.shut(); return; }
    // another person's line is another line: nothing half typed goes to them
    if (this.line && this.line.who !== field.who) this.shut();
    const l = this.line ??= this.open(field.who);
    put(l.form.style, field);
    Object.assign(l.form.style, { width: `${field.w * unit}px`, height: `${Math.max(FINGER, field.size * 2 * unit)}px`, fontSize: `${Math.max(READS, field.size * unit * scale)}px` });
    if (l.hint !== field.says) this.hint(field.says);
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
    // said by the page and not by the game, which may be anybody's
    const says = `${plain(text)}${this.on?.real ? ' (an AI answers)' : ''}`.trim() || 'Say something';
    this.line.field.placeholder = says;
    this.line.field.setAttribute('aria-label', says);
  }
  open(who) {
    const form = document.createElement('form'), field = document.createElement('input'), cross = document.createElement('button');
    Object.assign(field, { type: 'text', maxLength: 200, autocomplete: 'off', spellcheck: false, enterKeyHint: 'send', name: 'words' });
    cross.type = 'button';
    cross.textContent = '×';
    cross.setAttribute('aria-label', 'Leave');
    form.append(field, cross);
    for (const e of ['keydown', 'keyup', 'keypress', 'pointerdown', 'click', 'wheel']) form.addEventListener(e, (x) => x.stopPropagation());
    form.addEventListener('submit', (x) => { x.preventDefault(); });
    field.addEventListener('keydown', (x) => {
      // an Enter that ends a word in Japanese or Chinese writing sends nothing
      if (x.isComposing || x.keyCode === 229) return;
      if (x.key === 'Escape') { x.preventDefault(); this.leave(); } else if (x.key === 'Enter') { x.preventDefault(); if (!x.repeat && this.on?.type(who, field.value)) field.value = ''; }
    });
    field.addEventListener('focus', () => this.types(true));
    field.addEventListener('blur', () => this.types(false));
    // the line keeps the keys while a finger goes to the cross: else a phone's keyboard goes away, all moves, and the finger finds nothing
    form.addEventListener('mousedown', (x) => { if (x.target !== field) x.preventDefault(); });
    cross.addEventListener('click', () => { cross.blur(); this.leave(); });
    this.place.append(form);
    return { who, form, field, hint: null };
  }
  types(yes) { if (yes !== this.typing) { this.typing = yes; this.on?.typing(yes); } }
  shut() { if (!this.line) return; const { form } = this.line; this.line = null; form.remove(); this.types(false); }
  leave() {
    if (!this.line) return;
    this.line.field.value = '';
    this.line.field.blur();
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
