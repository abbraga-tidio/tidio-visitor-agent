// Remembers which of today's planned visits were already started, so a later run can catch up
// on missed ones without repeating any. GitHub Actions carries this file between runs in its cache.
import fs from 'node:fs';
import path from 'node:path';

const fileFor = (profileName) => path.resolve(`state/done-${profileName}.json`);

export function loadDone(profileName, date) {
  try {
    const saved = JSON.parse(fs.readFileSync(fileFor(profileName), 'utf8'));
    return new Set(saved.date === date ? saved.ids : []);
  } catch { return new Set(); }
}

export function saveDone(profileName, date, ids) {
  fs.mkdirSync('state', { recursive: true });
  fs.writeFileSync(fileFor(profileName), JSON.stringify({ date, ids: [...ids] }));
}
