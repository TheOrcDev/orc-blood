#!/usr/bin/env node
// Names somebody who gave a thing to blood-resources in docs/resources.md, in one commit whose author is that person. Only with their yes: the box in
// their pull request there. Usage, on a branch of your own: node tools/name-gift.mjs PULL_REQUEST_NUMBER
// It only commits. A merge commit has to bring the branch to main: a squash or a rebase writes a new commit, and then the person may be lost.
// Everything a stranger wrote is data here: names are checked and escaped, and nothing of it goes through a shell. Asks GitHub through `gh`.
import { spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

export const REPO = 'TheOrcDev/blood-resources', LIST = 'docs/resources.md';
const ID = /^[a-z0-9-]{3,40}$/, LOGIN = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,37}[A-Za-z0-9])?$/, HASH = /^[0-9a-f]{40}$/;
const KINDS = ['model', 'picture', 'sound', 'music'], LICENCES = ['CC0-1.0', 'CC-BY-4.0'];
const BOX = /^[ \t]*[-*] \[([ xX])\] Name me in ORC BLOOD's repo\b/gm;
const HEAD = '| Thing | Kind | Given by | Licence |\n|---|---|---|---|\n';

export class Stop extends Error {}
const stop = (why, todo) => { throw new Stop(`${why}. ${todo}`); };

/** A stranger's words as one cell of a table: nothing in it can be a link, HTML, a new cell or a new line. */
export function cell(words) {
  if (typeof words !== 'string' || !words.trim() || [...words].length > 40) stop('the thing\'s name isn\'t 1 to 40 signs', 'Mend entry.json there');
  if (/[\p{C}\p{Zl}\p{Zp}]|\p{M}{3}/u.test(words)) stop('the thing\'s name has signs that nobody sees', 'Mend entry.json there');
  return words.trim().replace(/\s+/g, ' ').replace(/[!-&(-+./:-@[-`{-~]/g, '\\$&');
}

/** What GitHub says about the pull request, as a line of the list and an author. `ask(path)` gives GitHub's answer, already read as JSON. */
export function gift(number, ask) {
  if (!/^[1-9]\d{0,6}$/.test(String(number))) stop('that is no number of a pull request', `Usage: node tools/name-gift.mjs NUMBER, as it stands in ${REPO}`);
  const pr = ask(`repos/${REPO}/pulls/${number}`), who = pr?.user ?? {};
  if (pr?.merged !== true || pr.base?.ref !== 'main' || pr.base?.repo?.full_name !== REPO || !HASH.test(pr.merge_commit_sha ?? '')) stop(`pull request ${number} isn't merged into main`, 'Name people only for what is in');
  const boxes = [...String(pr.body ?? '').replace(/\r/g, '').matchAll(BOX)];
  if (boxes.length !== 1 || boxes[0][1] === ' ') stop('the box "Name me in ORC BLOOD\'s repo" isn\'t ticked', 'No yes, no line. Don\'t tick it for them');
  if (who.type !== 'User' || !LOGIN.test(who.login ?? '') || !Number.isSafeInteger(who.id) || who.id < 1) stop('it wasn\'t opened by a person\'s account', 'Nobody is named for a program');
  const files = ask(`repos/${REPO}/pulls/${number}/files?per_page=100`);
  if (!Array.isArray(files) || files.length !== pr.changed_files) stop('it changes over 100 files', 'Look at it by hand');
  const ids = [...new Set(files.map((f) => /^things\/([^/]+)\//.exec(f.filename)?.[1]).filter(Boolean))], id = ids[0];
  if (ids.length !== 1 || !ID.test(id) || !files.some((f) => f.filename === `things/${id}/entry.json` && f.status === 'added')) stop('it doesn\'t bring exactly one new thing', 'Look at it by hand');
  const read = (file, ref) => { const f = ask(`repos/${REPO}/contents/${file}?ref=${ref}`); if (f?.type !== 'file' || f.encoding !== 'base64' || !(f.size < 1 << 20)) stop(`${file} can't be read there`, 'Look at it by hand'); return Buffer.from(f.content, 'base64'); };
  const json = (bytes, file) => { try { return JSON.parse(bytes.toString('utf8')); } catch { return stop(`${file} there isn't JSON`, 'Mend it there'); } };
  // Merged isn't read yet. The list there says which files were, each with its checksum.
  const things = json(read('listed.json', 'main'), 'listed.json')?.things ?? {}, sum = Object.hasOwn(things, id) ? things[id]?.files?.['entry.json'] : undefined;
  if (!sum) stop(`${id} isn't in listed.json there`, 'First it has to be read and listed');
  const bytes = read(`things/${id}/entry.json`, pr.merge_commit_sha);
  if (crypto.createHash('sha256').update(bytes).digest('hex') !== sum) stop(`the entry of ${id} isn't the one that was read`, 'Look at what changed since');
  const entry = json(bytes, 'entry.json');
  if (String(entry?.maker).toLowerCase() !== who.login.toLowerCase()) stop('its maker isn\'t who opened the pull request', 'Nobody signs for somebody else');
  if (!KINDS.includes(entry.kind) || !LICENCES.includes(entry.licence)) stop('its kind or its licence isn\'t one we know', 'Mend entry.json there');
  return { id, login: who.login, mail: `${who.id}+${who.login}@users.noreply.github.com`, line: `| [${cell(entry.name)}](https://github.com/${REPO}/tree/main/things/${id}) | ${entry.kind} | [${who.login}](https://github.com/${who.login}) | ${entry.licence} |` };
}

/** The list with that line in it, in the order of the ids. The same text again if it is there already. */
export function withLine(text, { id, line }) {
  const parts = text.split(HEAD);
  if (parts.length !== 2) stop(`the table in ${LIST} isn't there, or more than once`, 'Put its head back as it was');
  const end = /(?:^\|.*\n)*/m.exec(parts[1])[0], lines = end.split('\n').filter(Boolean), idOf = (l) => /\/tree\/main\/things\/([a-z0-9-]+)\) \| /.exec(l)?.[1];
  if (!parts[1].startsWith(end) || lines.some((l) => !idOf(l))) stop(`a line in the table of ${LIST} can't be read`, 'Mend it');
  const old = lines.find((l) => idOf(l) === id);
  if (old === line) return text;
  if (old) stop(`${id} stands in ${LIST} already, with other words`, 'Change that line by hand if it is right');
  const all = [...lines, line].sort((a, b) => (idOf(a) < idOf(b) ? -1 : 1));
  return `${parts[0]}${HEAD}${all.join('\n')}\n${parts[1].slice(end.length)}`;
}

/** Writes the line and commits it, with the person as author and whoever runs this as committer. */
export function commit(root, found, number) {
  const git = (...a) => { const r = spawnSync('git', ['-C', root, ...a], { encoding: 'utf8' }); if (r.status !== 0) stop(`git ${a[0]} said: ${(r.stderr || r.stdout).trim()}`, 'Nothing is pushed'); return r.stdout.trim(); };
  const branch = git('rev-parse', '--abbrev-ref', 'HEAD');
  if (['main', 'next', 'HEAD'].includes(branch)) stop(`this is ${branch === 'HEAD' ? 'no branch' : branch}`, 'Make a branch of your own from next first');
  if (git('status', '--porcelain', '--untracked-files=no')) stop('something here isn\'t committed', 'Commit it or put it away first');
  const file = path.join(root, LIST), before = fs.readFileSync(file, 'utf8'), after = withLine(before, found);
  if (after === before) return null;
  fs.writeFileSync(file, after);
  try {
    git('add', '--', LIST);
    git('commit', '-q', `--author=${found.login} <${found.mail}>`, '-m', `Name who gave ${found.id}`, '-m', `Pull request ${number} in blood-resources.`);
  } catch (e) { git('reset', '-q', '--', LIST); fs.writeFileSync(file, before); throw e; }
  return git('rev-parse', 'HEAD');
}

if (process.argv[1] && import.meta.url === pathToFileURL(fs.realpathSync(process.argv[1])).href) {
  const ask = (what) => { const r = spawnSync('gh', ['api', what], { encoding: 'utf8', maxBuffer: 1 << 26 }); if (r.status !== 0) stop(`GitHub didn't answer: ${(r.stderr || String(r.error)).trim().split('\n')[0]}`, 'Is `gh auth status` well, and the number right?'); return JSON.parse(r.stdout); };
  try {
    if (process.argv.length !== 3) stop('it needs one number', `Usage: node tools/name-gift.mjs NUMBER, the pull request in ${REPO}`);
    const found = gift(process.argv[2], ask), made = commit(path.join(import.meta.dirname, '..'), found, process.argv[2]);
    console.log(made ? `${made}\n${found.line}\nCommitted, not pushed. Join it with a merge commit, never with a squash.` : `${found.id} stands in ${LIST} already. Nothing to do.`);
  } catch (e) { if (!(e instanceof Stop)) throw e; console.error(`name-gift: ${e.message}`); process.exit(1); }
}
