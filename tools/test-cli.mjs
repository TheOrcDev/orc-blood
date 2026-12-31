#!/usr/bin/env node
// Runs the tests of `orc`, and says at the end which took longest.
// Usage: node tools/test-cli.mjs [FILE.test.mjs... or options of node --test]      without files all of cli/tests
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const root = path.join(import.meta.dirname, '..'), given = process.argv.slice(2), some = given.some((a) => a.endsWith('.mjs'));
const files = some ? [] : fs.readdirSync(path.join(root, 'cli/tests')).filter((f) => f.endsWith('.test.mjs')).map((f) => path.join(root, 'cli/tests', f));
const r = spawnSync(process.execPath, ['--test', '--test-reporter=spec', '--test-reporter-destination=stdout', `--test-reporter=${pathToFileURL(path.join(import.meta.dirname, 'slow-tests.mjs'))}`, '--test-reporter-destination=stdout', ...given, ...files], { stdio: 'inherit' });
process.exitCode = r.status ?? 1;
