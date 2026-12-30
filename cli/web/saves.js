// Keeps a game's save in this browser, and brings it back at the next visit. Only for whoever plays: the tools never come
// here. What lies in the store is never trusted. It may be broken, or written by another page at this address, and whatever
// it is, the game has to begin.
import { MOST_SAVE } from './game.js';

/** The game's first ten seconds, in steps: a save that ends it by then is blamed. */
const EARLY = 600;
/** Milliseconds between two looks at what is to be kept. */
const PAUSE = 1000;
const browserStore = () => { try { return globalThis.localStorage ?? null; } catch { return null; } };

export class Keeper {
  /** `id`: from the game's `about`. `say(text)`: for the console, never for whoever plays. */
  constructor(id, { store = browserStore(), say = () => {} } = {}) {
    Object.assign(this, { store, say, key: `orc save ${id}`, loaded: false, last: null, wrote: -Infinity, told: new Set(), entered: false, settled: false });
    this.aside = `${this.key} refused`;
    this.trying = `${this.key} trying`;
    this.strikes = `${this.key} strikes`;
  }
  // A private window or a full store throws at any of these.
  get(key) { try { const v = this.store?.getItem(key); return typeof v === 'string' ? v : null; } catch { return null; } }
  set(key, value) { try { this.store.setItem(key, value); return true; } catch { return false; } }
  drop(key) { try { this.store?.removeItem(key); } catch { /* nothing to do about it */ } }
  once(text) { if (!this.told.has(text)) { this.told.add(text); this.say(text); } }
  count() { const v = this.get(this.strikes); return v === '1' || v === '2' ? Number(v) : 0; }

  /** Gives the game what was kept, before anything else is asked of it. The answer is the game to go on with: a new one from
   *  `anew()` when it was refused or stopped the game, so that nothing half read stays. */
  begin(game, anew) {
    const hung = this.get(this.trying) !== null, had = this.get(this.key);
    this.drop(this.trying);
    if (had === null) { this.drop(this.strikes); return game; }
    // The page was ended inside the game, so nobody could say that it hung.
    if (hung) this.set(this.strikes, String(Math.min(2, this.count() + 1)));
    if (this.count() >= 2) {
      this.putAside(had, 'the game stopped twice soon after it');
      // Without it the game may stop just the same. Then it wasn't the save.
      this.blamed = had;
      return game;
    }
    let why = 'it is broken, or newer than this game';
    this.enter(true);
    try { this.loaded = game.load(had); } catch (e) { why = e.message; }
    this.leave();
    if (this.loaded) { this.last = had; return game; }
    this.putAside(had, why);
    if (!game.i.dead) game.free();
    return anew();
  }
  /** Out of the way, but not lost. The room it had is free before it is written again. */
  putAside(text, why) {
    for (const key of [this.key, this.strikes, this.trying]) this.drop(key);
    const kept = text.length <= MOST_SAVE && new TextEncoder().encode(text).length <= MOST_SAVE && this.set(this.aside, text);
    this.once(`the save in this browser was not used: ${why}.${kept ? ` It lies under "${this.aside}" now.` : ''}`);
  }

  /** Round what may never end because of a save. A page can't be closed in between, so a mark that stays means that it hung. */
  enter(always = false) { if (always || this.loaded) this.entered = this.set(this.trying, '1'); }
  leave() { if (this.entered) { this.entered = false; this.drop(this.trying); } }

  /** Whether something of the game is kept that a new beginning would find. */
  get kept() { return this.last !== null; }
  /** The save made the game stop twice: the next beginning puts it aside. */
  blames() { return this.loaded && this.count() >= 2; }
  /** The game stopped by its own fault after so many steps. */
  stopped(steps) {
    this.leave();
    if (steps >= EARLY) return;
    if (this.loaded) this.set(this.strikes, String(Math.min(2, this.count() + 1)));
    else if (this.blamed !== undefined) { this.drop(this.aside); this.set(this.key, this.blamed); }
  }
  /** After each picture, and `atOnce` when the page is hidden or left. */
  keep(game, now, atOnce = false) {
    if (game.steps >= EARLY && !this.settled) { this.settled = true; this.blamed = undefined; this.drop(this.strikes); }
    if (!game.steps || (!atOnce && now - this.wrote < PAUSE)) return;
    this.wrote = now;
    const { text, wrong } = game.save();
    if (wrong) return this.once(`the game's progress is not kept: ${wrong}`);
    // Nothing to keep is no reason to forget.
    if (!text || text === this.last) return;
    if (this.set(this.key, text)) this.last = text; else this.once('the game\'s progress can\'t be kept: this browser has no room for it, or allows none');
  }
}
