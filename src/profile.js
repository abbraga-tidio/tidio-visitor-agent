import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import YAML from 'yaml';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DEFAULT = path.join(ROOT, 'profiles/default.yaml');
const CHANNELS = ['chat', 'email', 'chat_then_email'];

// Objects merge key by key; arrays and scalars from the user profile replace the default.
function merge(base, over) {
  if (over === undefined) return base;
  if (!isObj(base) || !isObj(over)) return over;
  const out = { ...base };
  for (const [k, v] of Object.entries(over)) out[k] = merge(base[k], v);
  return out;
}
const isObj = (x) => x && typeof x === 'object' && !Array.isArray(x);

export function loadProfile(file) {
  const read = (f) => YAML.parse(fs.readFileSync(f, 'utf8')) ?? {};
  const full = path.resolve(file);
  if (!fs.existsSync(full)) throw new Error(`Profile not found: ${file} (set PROFILE in .env or pass --profile=...)`);
  const p = full === DEFAULT ? read(DEFAULT) : merge(read(DEFAULT), read(full));
  validate(p, file);
  return p;
}

function validate(p, file) {
  const errs = [];
  const hours = String(p.schedule?.active_hours ?? '').match(/^(\d{1,2})-(\d{1,2})$/);
  if (!hours || +hours[1] >= +hours[2] || +hours[2] > 24) errs.push('schedule.active_hours must look like "9-18" (end > start, end ≤ 24)');
  try { new Intl.DateTimeFormat('en', { timeZone: p.schedule?.timezone }); } catch { errs.push(`schedule.timezone "${p.schedule?.timezone}" is not a valid IANA timezone`); }
  if (!/^https?:\/\//.test(p.site?.url ?? '')) errs.push('site.url must start with http(s)://');
  if (!p.channels?.chat && !p.channels?.email) errs.push('enable at least one of channels.chat / channels.email');
  if (p.channels?.email && !p.email?.support_address) errs.push('channels.email is on but email.support_address is empty');
  if (!Array.isArray(p.scenarios) || !p.scenarios.length) errs.push('scenarios must be a non-empty list');
  for (const s of p.scenarios ?? []) {
    if (!s.id || !s.goal || !CHANNELS.includes(s.channel)) errs.push(`scenario ${JSON.stringify(s.id)} needs id, goal and channel (${CHANNELS.join('|')})`);
  }
  if (p.catalog !== 'auto' && !Array.isArray(p.catalog)) errs.push('catalog must be "auto" or a list of products');
  if (errs.length) throw new Error(`Invalid profile ${file}:\n  - ${errs.join('\n  - ')}`);
}

// Scenarios that can run with the channels this profile has switched on.
export function activeScenarios(p) {
  return p.scenarios.filter((s) =>
    s.channel === 'chat' ? p.channels.chat
      : s.channel === 'email' ? p.channels.email
        : p.channels.chat && p.channels.email);
}
