// Preflight: checks everything a run needs and says exactly what to fix.
// Usage: node src/doctor.js [--profile=profiles/x.yaml] [--skip-browser]
import nodemailer from 'nodemailer';
import Anthropic from '@anthropic-ai/sdk';
import { config, profile, profilePath } from './config.js';
import { activeScenarios } from './profile.js';
import { discover } from './discover.js';
import { dailyPlan } from './plan.js';
import { nowIn } from './util.js';
import { launchBrowser } from './visit.js';

let failures = 0;
const ok = (msg) => console.log(`  ✔ ${msg}`);
const warn = (msg) => console.log(`  ! ${msg}`);
const fail = (msg, fix) => { failures++; console.log(`  ✖ ${msg}${fix ? `\n      → ${fix}` : ''}`); };

console.log(`\nProfile: ${profile.name} (${profilePath})`);
ok(`site ${config.storeUrl}, ${config.timezone} ${config.hourStart}:00–${config.hourEnd}:00, ${config.visitsMin}–${config.visitsMax} visits/day`);
ok(`channels: ${Object.entries(profile.channels).filter(([, v]) => v).map(([k]) => k).join(' + ')}; ${activeScenarios(profile).length} scenario(s) active`);
if (profile.name === 'default' || /example\.com/.test(config.storeUrl)) {
  fail('still using the default example profile', 'run /visitor-setup in Claude Code, or copy profiles/default.yaml to profiles/<you>.yaml and set PROFILE in .env');
}

console.log('\nClaude API');
if (!process.env.ANTHROPIC_API_KEY) fail('ANTHROPIC_API_KEY is not set', 'add it to .env (or as a repo secret for GitHub Actions)');
else {
  try {
    await new Anthropic().messages.create({ model: config.model, max_tokens: 5, messages: [{ role: 'user', content: 'ping' }] });
    ok(`key works (model ${config.model})`);
  } catch (e) { fail(`API call failed: ${e.message.split('\n')[0]}`, 'check the key and model name'); }
}

console.log('\nWebsite');
try {
  const res = await fetch(config.storeUrl, { redirect: 'follow' });
  res.ok ? ok(`reachable (HTTP ${res.status})`) : fail(`HTTP ${res.status} from ${config.storeUrl}`);
  if (res.url.includes('/password') && !config.storePassword) fail('store is password-protected', 'set site.password in the profile or STORE_PASSWORD in .env');
} catch (e) { fail(`cannot reach ${config.storeUrl}: ${e.message}`); }

const catalog = Array.isArray(profile.catalog) ? profile.catalog : await discover(config.storeUrl, profile.browse.product_link);
catalog.length ? ok(`${catalog.length} product(s) ${Array.isArray(profile.catalog) ? 'listed in profile' : 'found on the site'}: ${catalog.slice(0, 4).map((p) => p.name).join(', ')}${catalog.length > 4 ? '…' : ''}`)
  : warn('no products found — personas will talk about products generically. Add a `catalog:` list to the profile for better conversations.');

if (profile.channels.chat && !process.argv.includes('--skip-browser')) {
  console.log('\nTidio widget (opens the site in Chrome)');
  let browser;
  try {
    const launched = await launchBrowser();
    browser = launched.browser;
    const page = await launched.context.newPage();
    await page.goto(config.storeUrl, { waitUntil: 'domcontentloaded', timeout: 45_000 });
    if (page.url().includes('/password') && config.storePassword) {
      await page.fill('input[type="password"]', config.storePassword);
      await page.press('input[type="password"]', 'Enter');
      await page.waitForLoadState('domcontentloaded');
    }
    const found = await page.waitForSelector('#tidio-chat', { timeout: 30_000 }).then(() => true).catch(() => false);
    if (!found) fail('Tidio widget not found on the page', 'install the Tidio widget on the site (Tidio → Settings → Installation) and make sure it shows on the homepage');
    else {
      const key = await page.evaluate(() =>
        [...document.scripts].map((s) => s.src).find((s) => /code\.tidio\.co\/[a-z0-9]+\.js/i.test(s))?.match(/tidio\.co\/([a-z0-9]+)\.js/i)?.[1]);
      ok('widget loads');
      key ? ok(`Tidio public key on the site: ${key}  ← must match your project (Tidio → Settings → Developer)`)
        : warn('could not read the Tidio public key from the page; check by hand that the widget belongs to your project');
    }
  } catch (e) {
    fail(`browser check failed: ${e.message.split('\n')[0]}`, /Chromium distribution 'chrome'/.test(e.message) ? 'run: npx playwright install chrome' : undefined);
  } finally { await browser?.close(); }
}

if (profile.channels.email) {
  console.log('\nEmail');
  const { host, user, pass, senderDomain } = config.smtp;
  if (!host || !user || !pass || !senderDomain) fail('email channel is on but SMTP_HOST/SMTP_USER/SMTP_PASS/SENDER_DOMAIN are not all set', 'follow docs/mailgun-setup.md, or set channels.email: false in the profile');
  else if (!config.supportEmail) fail('email.support_address is not set in the profile', 'set it to the mailbox connected to your Tidio project');
  else if (/your-test-domain|example\./.test(senderDomain)) fail(`SENDER_DOMAIN is a placeholder (${senderDomain})`, 'use your Mailgun sandbox domain or a domain you verified (docs/mailgun-setup.md)');
  else {
    try {
      await nodemailer.createTransport({ host, port: config.smtp.port, secure: config.smtp.port === 465, auth: { user, pass } }).verify();
      ok(`SMTP login works (${host}); emails go from *@${senderDomain} to ${config.supportEmail}`);
    } catch (e) { fail(`SMTP login failed: ${e.message}`); }
  }
}

console.log('\nToday');
const { date, hour } = nowIn(config.timezone);
const plan = dailyPlan(date);
const left = plan.filter((v) => v.hour >= hour);
ok(`${plan.length} visit(s) planned for ${date}; ${left.length} still to come (now ${hour}:00 ${config.timezone})`);

console.log(failures ? `\n${failures} problem(s) to fix.\n` : '\nAll good. Next: run one visible visit with  HEADLESS=false npm run visit\n');
process.exitCode = failures ? 1 : 0;
