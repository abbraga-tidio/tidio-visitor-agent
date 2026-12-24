import { config, profile } from './config.js';
import { activeScenarios } from './profile.js';
import { seededRng, randInt, pick, weighted } from './util.js';

// Where in the active window a visit lands: r in [0,1) → fraction of the span.
const PEAK = {
  early: (r) => 1 - Math.sqrt(1 - r),
  even: (r) => r,
  late: (r) => Math.sqrt(r),
};

// Builds the deterministic plan for a date: N visits, each with an hour/minute,
// scenario, language, mood and device. Hourly runs execute the slots for their hour.
export function dailyPlan(date) {
  const rng = seededRng(`${profile.name}-${date}`);
  const scenarios = activeScenarios(profile);
  const { languages, devices, moods, returning_rate } = profile.audience;
  const shape = PEAK[profile.schedule.peak] ?? PEAK.even;
  const n = randInt(rng, config.visitsMin, config.visitsMax);
  const visits = [];
  // Guarantee a useful daily mix when both channels are on: at least 2 chats and 1 email.
  const forced = [
    scenarios.filter((s) => s.channel === 'chat'),
    scenarios.filter((s) => s.channel === 'chat'),
    scenarios.filter((s) => s.channel === 'email' || s.channel === 'chat_then_email'),
  ].filter((pool) => pool.length && pool.length < scenarios.length);
  for (let i = 0; i < n; i++) {
    const scenario = weighted(rng, forced[i] ?? scenarios);
    const span = config.hourEnd - config.hourStart;
    const hour = config.hourStart + Math.min(span - 1, Math.floor(shape(rng()) * span));
    visits.push({
      id: `${date}-${i + 1}`,
      hour,
      minute: randInt(rng, 0, 50),
      scenario: scenario.id,
      channel: scenario.channel,
      lang: weighted(rng, languages).code,
      mood: pick(rng, moods),
      device: weighted(rng, devices).name,
      returning: rng() < returning_rate,
      seed: Math.floor(rng() * 1e9),
    });
  }
  return visits.sort((a, b) => a.hour - b.hour || a.minute - b.minute);
}
