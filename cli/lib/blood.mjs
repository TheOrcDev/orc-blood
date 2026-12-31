// orc blood: the compiler's own guide and its search, for reading. Everything that builds or checks goes through the other
// commands, because they set the way round Blood's known mistakes.
import path from 'node:path';
import { inLine } from './line.mjs';
import { bringPackages, findGame } from './project.mjs';
import { plainly, stopped } from './say.mjs';
import { runBlood } from './tools.mjs';

export const help = `orc blood guide [TOPIC]        how the language works: std, language, ownership, traps, ... (guide list names all)
orc blood show NAME...         a function or type: its source, --sig for one line, --callers
orc blood map [PATTERN]        what there is, for example: orc blood map --sig 'kit.*'
  Only for reading, and passed on as Blood says it, also with --json. orc check, orc see and orc play do the rest.`;
const READ = ['guide', 'show', 'map'];

export async function blood(argv, { json = false } = {}) {
  if (!READ.includes(argv[0])) throw stopped(argv[0] ? `orc doesn't pass on "blood ${argv[0]}"` : 'it does not say what to read', `For reading there are: ${READ.join(', ')}. To check or build, use: orc check`);
  const work = (cwd) => runBlood([...(json ? ['--json'] : []), ...argv], { cwd }), game = argv[0] === 'guide' ? null : findGame();
  const r = game ? await inLine(game, 'orc blood', async () => { await bringPackages(game); return work(game); }) : await work(path.resolve('.'));
  if (r.code !== 0) {
    // Blood says it in its own form; ours has the same everywhere.
    let said = `${r.err}\n${r.out}`.trim();
    try { const j = JSON.parse(r.out); said = [j.message ?? j.error ?? said, ...(j.diagnostics ?? [])].join('\n'); } catch { /* it was text */ }
    throw stopped(said.split('\n').filter((l) => l.trim()).slice(0, 8).join('\n') || `it ended with ${r.code}`, argv[0] === 'guide' ? 'See the topics: orc blood guide list' : 'See: orc help blood', `orc blood ${argv.join(' ')}`);
  }
  process.stdout.write(plainly(r.out));
  return { plain: 0 };
}
