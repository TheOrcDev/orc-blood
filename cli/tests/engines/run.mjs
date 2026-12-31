#!/usr/bin/env node
// Runs ORC BLOOD's browser-host checks in Firefox and WebKit (Safari's engine) on Linux, beside Chrome.
// Usage: node cli/tests/engines/run.mjs [--engine chrome|firefox|webkit|all] [--part start|input|touch|sound|saves|layout|all] [--json]
import { launchEngine } from '../../lib/browser.mjs';
import { options, print, stopped } from '../../lib/say.mjs';
import { ENGINES, ENGINE_SYSTEMS, PARTS, enginePins, systemName, wrong, wrongEngine } from '../../lib/tools.mjs';
import { CHECKS, PART_NAMES, createServer } from './harness.mjs';

const ALL_ENGINES = ['firefox', 'webkit'];
const VALID_ENGINES = ['chrome', ...ALL_ENGINES, 'all'];
const VALID_PARTS = [...PART_NAMES, 'all'];

const HELP = `node cli/tests/engines/run.mjs [--engine chrome|firefox|webkit|all] [--part start|input|touch|sound|saves|layout|all] [--json]
  Checks ORC BLOOD's browser host (cli/web/) without a window or a graphics card.
  --engine NAME   repeatable; default is firefox and webkit. Use chrome beside them to compare all three.
  --part NAME     repeatable; default is all six parts (${PART_NAMES.join(', ')}).
  Never downloads browsers on its own. Install optional engines first with: orc doctor --install --engines`;

async function main() {
  const { named, plain } = options(process.argv.slice(2), { engine: 'many', part: 'many' });
  if (named.help) {
    console.log(named.json ? JSON.stringify({ command: 'engines', text: HELP }, null, 1) : HELP);
    return;
  }
  if (plain.length) throw stopped(`engines takes no "${plain[0]}"`, 'Use --engine and --part. See --help.');

  const rawEngines = named.engine?.length ? named.engine : ALL_ENGINES;
  for (const e of rawEngines) if (!VALID_ENGINES.includes(e)) throw stopped(`there is no engine "${e}"`, `Use one of: ${VALID_ENGINES.join(', ')}.`, 'engines');
  const engines = [...new Set(rawEngines.flatMap((e) => (e === 'all' ? ['chrome', ...ALL_ENGINES] : [e])))];

  const rawParts = named.part?.length ? named.part : PART_NAMES;
  for (const p of rawParts) if (!VALID_PARTS.includes(p)) throw stopped(`there is no part "${p}"`, `Use one of: ${VALID_PARTS.join(', ')}.`, 'engines');
  const parts = [...new Set(rawParts.flatMap((p) => (p === 'all' ? PART_NAMES : [p])))];

  // Check prerequisites before starting any build or server; never download unasked.
  for (const need of ['blood', 'llvm', 'playwright']) {
    const w = wrong(need);
    if (w) throw stopped(`${PARTS[need].name} ${w}`, 'Run: orc doctor --install', need);
  }
  for (const e of engines) {
    if (e === 'chrome') {
      const w = wrong('browser');
      if (w) throw stopped(`${PARTS.browser.name} ${w}`, 'Run: orc doctor --install', 'browser');
    } else {
      if (!enginePins?.[e]) throw stopped(`orc has no optional ${e} build for ${systemName}`, ENGINE_SYSTEMS, e);
      const w = wrongEngine(e);
      if (w) throw stopped(`${ENGINES[e].name} ${w}`, 'Run: orc doctor --install --engines', e);
    }
  }

  const server = await createServer();
  const results = [], problems = [], unchecked = [], lines = [];
  const startedAt = Date.now();
  try {
    for (const engine of engines) {
      const engStart = Date.now();
      let browser;
      try { browser = await launchEngine(engine); } catch (e) {
        if (e.name === 'Stopped') {
          problems.push({ where: e.where ?? engine, what: e.message, fix: e.fix });
          results.push({ engine, ok: false, version: null, parts: [] });
          continue;
        }
        throw e;
      }
      const version = browser.version();
      const partResults = [];
      try {
        for (const part of parts) {
          const t0 = Date.now();
          try {
            const out = await CHECKS[part]({ browser, base: server.base, engine });
            const ms = Date.now() - t0;
            partResults.push({ part, ok: true, ms, notes: out.notes ?? [] });
            for (const u of out.unchecked ?? []) if (!unchecked.includes(u)) unchecked.push(u);
          } catch (e) {
            const ms = Date.now() - t0;
            partResults.push({ part, ok: false, ms, error: e.message });
            problems.push({ where: `${engine} ${part}`, what: e.message.split('\n')[0], fix: `Reproduce with: ORC_ENGINES=${engine} node --test cli/tests/engines/${part}.test.mjs` });
          }
        }
      } finally { await browser.close().catch(() => {}); }
      const ok = partResults.every((r) => r.ok);
      const ms = Date.now() - engStart;
      results.push({ engine, version, ok, ms, parts: partResults });
      lines.push(`${ok ? 'ok     ' : 'WRONG  '}  ${engine} (${version}): ${partResults.filter((r) => r.ok).length}/${partResults.length} parts in ${(ms / 1000).toFixed(1)}s`);
    }
  } finally { server.close(); }

  const totalMs = Date.now() - startedAt;
  const answer = {
    verdict: problems.length ? 'fail' : 'pass',
    engines: results,
    ms: totalMs,
    problems,
    unchecked,
    lines,
  };
  process.exitCode = print('engines', answer, Boolean(named.json));
}

try {
  await main();
} catch (e) {
  const json = process.argv.includes('--json');
  if (e.name === 'Stopped') process.exitCode = print('engines', { verdict: 'void', problems: [{ where: e.where ?? 'engines', what: e.message, fix: e.fix }] }, json);
  else {
    process.exitCode = print('engines', { verdict: 'void', problems: [{ where: 'engines', what: `engine checks broke: ${e.message}`, fix: 'Inspect the stack trace.' }] }, json);
    if (!json) console.error(e.stack);
  }
}
