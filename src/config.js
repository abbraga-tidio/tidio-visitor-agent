import 'dotenv/config';
import { loadProfile } from './profile.js';

// Environment = secrets and run switches. Everything about *what* to simulate lives in the profile.
const env = (k, d) => (process.env[k] ?? d);
const arg = (name) => process.argv.find((a) => a.startsWith(`--${name}=`))?.split('=').slice(1).join('=');

export const profilePath = arg('profile') ?? env('PROFILE', 'profiles/default.yaml');
export const profile = loadProfile(profilePath);

const [hStart, hEnd] = String(profile.schedule.active_hours).split('-').map(Number);
const [vMin, vMax] = [].concat(profile.schedule.visits_per_day);

export const config = {
  profileName: profile.name,
  storeUrl: profile.site.url.replace(/\/$/, ''),
  storePassword: env('STORE_PASSWORD', profile.site.password ?? ''),
  supportEmail: profile.email.support_address,
  model: env('ANTHROPIC_MODEL', 'claude-haiku-4-5'),
  visitsMin: vMin,
  visitsMax: vMax ?? vMin,
  hourStart: hStart,
  hourEnd: hEnd,
  timezone: profile.schedule.timezone,
  headless: env('HEADLESS', 'true') !== 'false',
  dryRun: env('DRY_RUN', 'false') === 'true',
  smtp: {
    host: env('SMTP_HOST', ''),
    port: Number(env('SMTP_PORT', 587)),
    user: env('SMTP_USER', ''),
    pass: env('SMTP_PASS', ''),
    senderDomain: env('SENDER_DOMAIN', ''),
  },
  chat: {
    maxTurns: profile.chat.max_turns,
    replyTimeoutMs: profile.chat.reply_timeout_s * 1000,
    settleMs: profile.chat.settle_s * 1000,
  },
};
