// A Chrome window of orc's own, for a game that can't start in the browser that somebody uses. It draws with WebGPU also where Chrome holds
// it back, and Chrome says of that switch that it is for one's own development only. So it runs in a profile of its own, beside the person's
// browser and without touching it, and reaches this computer and nothing else.
import fs from 'node:fs';
import path from 'node:path';
import { HOME } from './tools.mjs';

/** Where that window keeps what a browser keeps. */
export const PROFILE = path.join(HOME, 'window');
const NAMES = ['google-chrome-stable', 'google-chrome', 'microsoft-edge-stable', 'microsoft-edge', 'chromium', 'chromium-browser'];
const isFile = (f) => fs.statSync(f, { throwIfNoEntry: false })?.isFile() ?? false;

/** A Chrome, Edge or Chromium that is installed here, or null. Only from places with a whole path: never one that lies in a game's folder. */
export function chromeHere({ env = process.env, platform = process.platform, has = isFile } = {}) {
  if (platform === 'darwin') return ['Google Chrome', 'Microsoft Edge', 'Chromium'].flatMap((n) => ['/Applications', ...(env.HOME ? [`${env.HOME}/Applications`] : [])].map((d) => `${d}/${n}.app/Contents/MacOS/${n}`)).find(has) ?? null;
  if (platform === 'win32') return ['Google\\Chrome\\Application\\chrome.exe', 'Microsoft\\Edge\\Application\\msedge.exe'].flatMap((n) => [env.ProgramFiles, env['ProgramFiles(x86)'], env.LOCALAPPDATA].filter(Boolean).map((d) => path.win32.join(d, n))).find(has) ?? null;
  const folders = (env.PATH ?? '').split(':').filter((d) => d.startsWith('/'));
  return NAMES.flatMap((n) => folders.map((d) => path.posix.join(d, n))).find(has) ?? null;
}

/** What that Chrome is started with. */
export const switches = (url, { profile = PROFILE, platform = process.platform } = {}) => [
  `--user-data-dir=${profile}`, `--app=${url}`, '--no-first-run', '--no-default-browser-check',
  // the two switches that the stop page names
  '--enable-unsafe-webgpu', ...(platform === 'linux' ? ['--enable-features=Vulkan'] : []),
  // No page from the net: all but 127.0.0.1 is sent to a proxy that isn't there, also localhost and other numbers of this computer.
  // (--host-resolver-rules would do it, too, but then Chrome's warning names that instead of the switch it is about.)
  '--proxy-server=http://127.0.0.1:1', '--proxy-bypass-list=<-loopback>;127.0.0.1',
  '--disable-background-networking', '--disable-component-update', '--disable-sync', '--disable-extensions',
  ...(platform === 'linux' ? ['--password-store=basic'] : []),
];

/** Why no window can be opened here, or null. */
export function noWindow({ env = process.env, platform = process.platform } = {}) {
  if (env.ORC_NO_BROWSER) return 'ORC_NO_BROWSER is set';
  if (env.CI || env.SSH_CONNECTION || env.SSH_TTY) return 'this is not the computer you sit at';
  if (platform !== 'darwin' && platform !== 'win32' && !env.DISPLAY && !env.WAYLAND_DISPLAY) return 'there is no screen here';
  return null;
}

const SEEN = {
  held: (name) => `it sees the graphics card${name ? ` (${name})` : ''} and doesn't let the game use it`,
  soft: () => 'it draws without the graphics card',
  none: () => 'it finds no graphics card',
  old: () => 'it has no WebGPU',
};
/** What a page says of itself when it can't start: { seen, name, own }, or null for anything else. Whoever is on this computer could send it, so nothing is taken over as it comes. */
export function cannot(text) {
  let said;
  try { said = JSON.parse(text); } catch { return null; }
  if (!said || !Object.hasOwn(SEEN, said.seen)) return null;
  const name = typeof said.name === 'string' ? said.name.replace(/[^\w .+-]/g, '').trim().slice(0, 60) : '';
  return { seen: said.seen, name: name || null, own: said.own === true };
}
export const inWords = ({ seen, name }) => SEEN[seen](name);
