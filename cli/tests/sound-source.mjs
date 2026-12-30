// cli/web/sound.js with what it imports, as one text that a page of the tests can load.
import fs from 'node:fs';
import path from 'node:path';
const read = (f) => fs.readFileSync(path.join(import.meta.dirname, '../web', f), 'utf8');
export const soundSource = () => read('heard.js').replace(/^export /gm, '') + read('sound.js').replace(/^import .*$/m, '');
