import { config, profile, profilePath } from './config.js';
import { dailyPlan } from './plan.js';
import { dueVisits } from './due.js';
import { loadDone, saveDone } from './done.js';
import { runVisit } from './visit.js';
import { nowIn, sleep, log } from './util.js';

const args = process.argv.slice(2);
const opt = (name) => args.find((a) => a.startsWith(`--${name}=`))?.split('=')[1];
const { date, hour } = nowIn(config.timezone);

function summary(results) {
  const sent = results.filter((r) => r?.status === 'sent').length;
  const failed = results.filter((r) => r?.status === 'failed' || r?.status === 'crashed');
  log(`SUMMARY profile=${profile.name} planned=${results.length} sent=${sent} failed=${failed.length}`);
  for (const r of failed) log(`  ✖ ${r.visit?.id ?? '?'} ${r.visit?.scenario ?? ''}: ${r.error ?? 'nothing was delivered'}`);
  // Non-zero exit makes a failed hour visible in GitHub Actions / scheduled-task logs.
  if (failed.length && !sent) process.exitCode = 1;
}

if (args.includes('--plan')) {
  // Print today's (or --date=YYYY-MM-DD) plan.
  const d = opt('date') ?? date;
  console.log(`Profile ${profile.name} (${profilePath}) — ${config.timezone}, ${config.hourStart}:00–${config.hourEnd}:00`);
  console.table(dailyPlan(d).map(({ seed, ...v }) => v));
} else if (args.includes('--now')) {
  // Run one visit immediately. Optional --scenario=<id>.
  const scenarioId = opt('scenario');
  const plan = dailyPlan(date);
  let v = plan[0];
  if (scenarioId) {
    const s = profile.scenarios.find((x) => x.id === scenarioId);
    if (!s) throw new Error(`Unknown scenario "${scenarioId}". Options: ${profile.scenarios.map((x) => x.id).join(', ')}`);
    v = { ...plan[0], scenario: s.id, channel: s.channel };
  }
  summary([await runVisit({ ...v, id: `manual-${Date.now()}` })]);
} else if (args.includes('--hour')) {
  // Called by the scheduler: run the visits due now, including any that earlier runs missed today.
  const due = () => {
    const now = nowIn(config.timezone);
    return dueVisits(dailyPlan(now.date), now, done);
  };
  const done = loadDone(profile.name, date);
  if (args.includes('--count-only')) { console.log(due().length); process.exit(0); }
  log(`${profile.name} ${date} ${hour}:00 ${config.timezone} — ${due().length} visit(s) due`);
  const results = [];
  for (let v; (v = due()[0]);) {
    // Mark before starting: a crash loses one visit instead of sending it twice.
    done.add(v.id);
    if (!config.dryRun) saveDone(profile.name, date, done);
    const now = nowIn(config.timezone);
    const wait = (v.hour * 60 + v.minute - now.hour * 60 - now.minute) * 60_000;
    if (wait > 0 && !config.dryRun) await sleep(wait);
    results.push(await runVisit(v).catch((e) => {
      log(`✖ ${v.id}: ${e.message}`);
      return { visit: v, status: 'crashed', error: e.message };
    }));
  }
  if (results.length) summary(results);
} else {
  console.log('Usage: node src/run.js [--profile=profiles/x.yaml] --plan [--date=YYYY-MM-DD] | --now [--scenario=id] | --hour');
}
