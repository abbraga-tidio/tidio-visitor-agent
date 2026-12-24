import fs from 'node:fs';
import path from 'node:path';
import { chromium, devices } from 'playwright';
import nodemailer from 'nodemailer';
import { config, profile } from './config.js';
import { getCatalog } from './discover.js';
import { makePersona, nextChatMessage, writeEmail } from './llm.js';
import { sleep, humanPause, log } from './util.js';

const PROFILE_DIR = path.resolve('state/browser-profiles');
const LOCALES = { en: 'en-GB', pl: 'pl-PL', de: 'de-DE', es: 'es-ES', fr: 'fr-FR', pt: 'pt-PT', it: 'it-IT', nl: 'nl-NL', cs: 'cs-CZ', sv: 'sv-SE', da: 'da-DK', fi: 'fi-FI', ro: 'ro-RO' };
const RUN_LOG = path.resolve('state/runs.jsonl');

export async function runVisit(visit) {
  const catalog = await getCatalog(profile);
  const persona = await makePersona(visit, catalog);
  persona.catalog = catalog;
  const local = `${persona.firstName}.${persona.lastName}`.toLowerCase().normalize('NFD').replace(/[^a-z.]/g, '');
  persona.email = config.smtp.senderDomain ? `${local}@${config.smtp.senderDomain}` : `${local}+${visit.seed}@example.com`;
  log(`▶ ${visit.id} ${visit.scenario} [${visit.channel}] ${persona.firstName} ${persona.lastName} (${visit.lang}, ${visit.mood}, ${visit.device})`);

  const { catalog: _c, ...personaLog } = persona;
  const result = { profile: profile.name, visit, persona: { ...personaLog, scenario: persona.scenario.id }, startedAt: new Date().toISOString() };
  if (config.dryRun) { log('  DRY_RUN — skipping browser/email'); return { ...result, status: 'dry_run' }; }

  let transcript = '';
  const browsing = visit.channel !== 'email'
    ? await browseAndMaybeChat(visit, persona)
    : await browseAndMaybeChat({ ...visit, channel: 'browse' }, persona); // emailers usually visited the site too
  transcript = browsing.transcript;
  if (visit.channel !== 'email') {
    result.chatTranscript = transcript;
    result.chatMessagesSent = persona.messagesSent ?? 0;
  }
  if (browsing.error) result.error = browsing.error;

  const wantsEmail = visit.channel === 'email' || (visit.channel === 'chat_then_email' && !persona.satisfied);
  if (wantsEmail) {
    try { result.email = await sendEmail(visit, persona, transcript); }
    catch (e) { result.error = `email: ${e.message}`; log(`  ✖ email failed: ${e.message}`); }
  }
  const delivered = (result.chatMessagesSent ?? 0) > 0 || result.email?.sent;
  result.status = delivered ? 'sent' : 'failed';

  result.finishedAt = new Date().toISOString();
  fs.mkdirSync(path.dirname(RUN_LOG), { recursive: true });
  fs.appendFileSync(RUN_LOG, JSON.stringify(result) + '\n');
  return result;
}

async function browseAndMaybeChat(visit, persona) {
  fs.mkdirSync('state', { recursive: true });
  const deviceOpts = visit.device === 'desktop' ? { viewport: { width: 1440, height: 900 } } : devices[visit.device];
  const saved = visit.returning ? pickSavedProfile() : null;
  const { browser, context } = await launchBrowser({
    ...deviceOpts,
    locale: LOCALES[visit.lang] ?? visit.lang,
    ...(saved ? { storageState: saved } : {}),
  });
  const page = await context.newPage();
  let transcript = '', error;
  try {
    await browse(page, persona);
    if (visit.channel === 'chat' || visit.channel === 'chat_then_email') {
      transcript = await chat(page, visit, persona);
    }
    if (!saved && Math.random() < 0.5) await saveProfile(context, visit.id).catch(() => {});
  } catch (e) {
    error = e.message;
    log(`  ✖ ${e.message}`);
    await page.screenshot({ path: `state/error-${visit.id}.png` }).catch(() => {});
  } finally {
    await browser.close();
  }
  return { transcript, error };
}

// A Chrome that Tidio's widget accepts: real Chrome channel, real UA, no webdriver traces.
export async function launchBrowser(contextOpts = {}) {
  const browser = await chromium.launch({
    headless: config.headless,
    channel: 'chrome', // Use installed Chrome so Tidio's fingerprint checks pass.
    args: ['--disable-blink-features=AutomationControlled'],
  });
  const context = await browser.newContext({
    viewport: { width: 1440, height: 900 },
    locale: 'en-GB',
    timezoneId: profile.audience.timezone ?? profile.schedule.timezone,
    // Use a real-Chrome UA so Tidio's fingerprint checks pass in headless mode too.
    userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
    ...contextOpts,
  });
  // Stealth overrides — must run before any page script executes.
  await context.addInitScript(() => {
    Object.defineProperty(navigator, 'webdriver', { get: () => undefined });
    // Provide the window.chrome object that real Chrome exposes.
    if (!window.chrome) window.chrome = { runtime: {} };
    // Report a non-zero plugin count (headless Chrome has 0).
    Object.defineProperty(navigator, 'plugins', { get: () => [1, 2, 3] });
  });
  return { browser, context };
}

async function browse(page, persona) {
  const base = config.storeUrl;
  const { listing, product_link: productLink, extra_pages: extra = [], add_to_cart_rate: cartRate = 0.3 } = profile.browse;
  await page.goto(base, { waitUntil: 'domcontentloaded' });
  await unlockIfNeeded(page);
  await humanPause(3000, 9000);
  await scroll(page);

  // Product links: from the listing page if it exists, else from the homepage, else from the catalog.
  const linksOnPage = () => page.$$eval('a[href]', (as, pl) =>
    [...new Set(as.map((a) => a.getAttribute('href')).filter((h) => h && h.includes(pl)))], productLink);
  let productLinks = [];
  if (listing) {
    const res = await page.goto(`${base}${listing}`, { waitUntil: 'domcontentloaded' }).catch(() => null);
    if (res?.ok()) { await humanPause(); productLinks = await linksOnPage(); }
  }
  if (!productLinks.length) {
    await page.goto(base, { waitUntil: 'domcontentloaded' });
    productLinks = await linksOnPage();
  }
  if (!productLinks.length) productLinks = (persona.catalog ?? []).map((p) => p.url).filter(Boolean);

  // Prefer the persona's product, then 0–2 others.
  const slug = persona.interestedIn.toLowerCase().normalize('NFD').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  const known = (persona.catalog ?? []).find((p) => p.name === persona.interestedIn)?.url;
  const ordered = [...(known ? [known] : []), ...productLinks.filter((h) => slug && h.includes(slug)), ...productLinks.sort(() => Math.random() - 0.5)];
  const toView = [...new Set(ordered)].slice(0, 1 + Math.floor(Math.random() * 3));
  for (const href of toView) {
    await page.goto(new URL(href, base).href, { waitUntil: 'domcontentloaded' }).catch(() => {});
    log(`  · viewed ${href}`);
    await humanPause(4000, 12000);
    await scroll(page);
  }
  if (toView.length && Math.random() < cartRate) await tryAddToCart(page);
  if (extra.length && Math.random() < 0.25) {
    await page.goto(new URL(extra[Math.floor(Math.random() * extra.length)], base).href, { waitUntil: 'domcontentloaded' }).catch(() => {});
    await humanPause();
  }
  // Return to the product of interest so the chat starts from a natural page.
  if (toView[0]) await page.goto(new URL(toView[0], base).href, { waitUntil: 'domcontentloaded' }).catch(() => {});
  log('  · browsing done');
}

async function tryAddToCart(page) {
  try {
    const add = page.locator('button[name="add"], form[action*="/cart/add"] [type="submit"]').first();
    if (!(await add.isVisible({ timeout: 3000 }).catch(() => false))) return;
    const label = ((await add.innerText().catch(() => '')) || '').toLowerCase();
    if ((await add.isDisabled().catch(() => false)) || /sold out|unavailable|wyprzedan|niedostępn|ausverkauft/.test(label)) {
      log('  · product sold out, skipping add to cart');
      return;
    }
    await add.click({ timeout: 5000 });
    log('  · added to cart');
    await humanPause(2000, 4000);
    // Close a cart drawer/popup if the theme opened one.
    await page.keyboard.press('Escape').catch(() => {});
    if (page.url().includes('/cart')) await page.goBack({ waitUntil: 'domcontentloaded' }).catch(() => {});
  } catch (e) {
    log(`  · add to cart failed (${e.message.split('\n')[0]}), continuing`);
  }
}

// Helpers that operate inside Tidio's Shadow DOM (#tidio-chat).
const tidio = {
  root: (page) => page.evaluate(() => document.getElementById('tidio-chat')?.shadowRoot),
  inputVisible: (page) => page.evaluate(() => {
    const ta = document.getElementById('tidio-chat')?.shadowRoot?.getElementById('new-message-textarea');
    return !!(ta && ta.offsetParent);
  }).catch(() => false),
  bodyText: (page) => page.evaluate(() =>
    document.getElementById('tidio-chat')?.shadowRoot
      ?.getElementById('tidio-chat-root')?.innerText ?? ''
  ).catch(() => ''),
  clickLauncher: (page) => page.evaluate(() => {
    const root = document.getElementById('tidio-chat')?.shadowRoot;
    const btn = root?.querySelector('button[aria-label="Open chat widget"]');
    if (btn) { btn.click(); return true; }
    return false;
  }),
  clickChatCta: (page) => page.evaluate(() => {
    const root = document.getElementById('tidio-chat')?.shadowRoot;
    // The home-screen CTA: "Chat with us" by default, or a translated/custom label.
    const buttons = [...(root?.querySelectorAll('button') ?? [])].filter((b) => b.offsetParent);
    const label = (b) => (b.textContent ?? '').trim();
    const btn = buttons.find((b) => label(b).startsWith('Chat with us'))
      ?? buttons.find((b) => /chat|message|talk|czat|napisz|wiadomo|schreib|nachricht|escr[ií]b|habla|mensaje|écri|discut|convers|messaggio|scrivi|bericht|conversa/i.test(label(b)));
    if (btn) { btn.click(); return true; }
    return false;
  }),
  sendMessage: (page, msg) => page.evaluate((msg) => {
    const root = document.getElementById('tidio-chat')?.shadowRoot;
    const ta = root?.getElementById('new-message-textarea');
    if (!ta) return false;
    ta.focus();
    document.execCommand('insertText', false, msg);
    // Click the send button after a brief tick so React's state updates.
    setTimeout(() => {
      const btn = root?.querySelector('button[aria-label="Send"], button[aria-label="Send message"]')
        ?? [...(root?.querySelectorAll('button') ?? [])].find(b => b.textContent?.trim().startsWith('Send'));
      if (btn && !btn.disabled) btn.click();
      else ta.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', keyCode: 13, which: 13, bubbles: true }));
    }, 200);
    return true;
  }, msg),
};

async function chat(page, visit, persona) {
  // Tidio V4 renders in a Shadow DOM host element (#tidio-chat). Real Chrome is
  // required (channel:'chrome') so Tidio's fingerprint checks pass.
  log('  · opening chat widget');
  await page.waitForSelector('#tidio-chat', { timeout: 30_000 })
    .catch(() => { throw new Error('Tidio widget (#tidio-chat) not found within 30s'); });

  // Wait for Tidio's ready event so setVisitorData / addVisitorTags are wired up.
  await page.evaluate(() => new Promise(resolve => {
    const api = window.tidioChatApi;
    if (!api) return resolve();
    if (api.readyEventWasFired) return resolve();
    const once = () => resolve();
    api.on?.('ready', once);
    setTimeout(once, 8000);
  }));

  await page.evaluate(({ p, scenario, tag }) => {
    const api = window.tidioChatApi;
    if (!api) return;
    api.setVisitorData?.({ name: `${p.firstName} ${p.lastName}`, email: p.email, city: p.city, country: p.country });
    api.addVisitorTags?.([tag, `scenario:${scenario}`]);
  }, { p: { firstName: persona.firstName, lastName: persona.lastName, email: persona.email, city: persona.city, country: persona.country }, scenario: visit.scenario, tag: profile.tidio.tag });

  const bodyText = () => tidio.bodyText(page);
  await ensureChatInput(page, visit);

  let transcript = await bodyText();
  for (let turn = 0; turn < config.chat.maxTurns; turn++) {
    const move = await nextChatMessage(persona, visit, transcript, turn);
    persona.satisfied = move.satisfied ?? persona.satisfied;
    if (move.message) {
      // Capture state BEFORE sending — Lyro may reply within seconds.
      const before = await bodyText();
      // Quick-reply button with the exact text? Click it via shadow-piercing locator.
      const button = page.getByRole('button', { name: move.message, exact: true });
      if (await button.isVisible({ timeout: 500 }).catch(() => false)) {
        await button.click();
      } else {
        await page.evaluate(() => window.scrollTo(0, 0));
        await tidio.sendMessage(page, move.message);
      }
      persona.messagesSent = (persona.messagesSent ?? 0) + 1;
      log(`  > ${move.message}`);
      if (!move.end) {
        await sleep(600); // let the send button click settle
        transcript = await waitForReply(bodyText, before);
        if (transcript === before) { log('  … no reply, leaving'); break; }
        log(`  < ${diff(before, transcript).slice(0, 160).replace(/\s+/g, ' ')}`);
        await humanPause(3000, 10000); // reading time
      }
    }
    if (move.end) break;
  }
  return transcript;
}

// Gets the Tidio shadow-DOM widget to a state where the textarea is visible.
// Flow: launcher bubble → "Chat with us" home-screen CTA → textarea.
async function ensureChatInput(page, visit) {
  for (let attempt = 1; attempt <= 4; attempt++) {
    if (await tidio.inputVisible(page)) return;

    await page.evaluate(() => window.scrollTo(0, 0));

    // Click the launcher bubble to open the widget.
    if (await tidio.clickLauncher(page)) {
      log('  · clicked Tidio launcher');
      await humanPause(1500, 2500);
    }

    // Click "Chat with us" CTA if we're on the home screen.
    if (await tidio.clickChatCta(page)) {
      log('  · clicked "Chat with us"');
      await humanPause(1500, 2500);
    }
  }

  if (await tidio.inputVisible(page)) return;

  const widgetText = await tidio.bodyText(page);
  await page.screenshot({ path: `state/widget-${visit.id}.png` }).catch(() => {});
  log(`  ✖ no message box. widget text: "${widgetText.slice(0, 200).replace(/\s+/g, ' ')}"`);
  throw new Error(`Could not reach the chat input (screenshot: state/widget-${visit.id}.png)`);
}

async function waitForReply(read, before) {
  const deadline = Date.now() + config.chat.replyTimeoutMs;
  let last = before, lastChange = Date.now();
  while (Date.now() < deadline) {
    await sleep(1000);
    const now = await read();
    if (now !== last) { last = now; lastChange = Date.now(); }
    else if (last !== before && Date.now() - lastChange > config.chat.settleMs) return last;
  }
  return last;
}


async function sendEmail(visit, persona, chatTranscript) {
  const { subject, body } = await writeEmail(persona, visit, chatTranscript);
  if (!config.smtp.host || !config.smtp.senderDomain) { log(`  ✉ (SMTP not configured) would send: ${subject}`); return { subject, sent: false }; }
  const tx = nodemailer.createTransport({
    host: config.smtp.host, port: config.smtp.port, secure: config.smtp.port === 465,
    auth: { user: config.smtp.user, pass: config.smtp.pass },
  });
  await tx.sendMail({
    from: `"${persona.firstName} ${persona.lastName}" <${persona.email}>`,
    to: config.supportEmail, subject, text: body,
    headers: { 'X-Synthetic-Visitor': visit.id },
  });
  log(`  ✉ sent "${subject}" from ${persona.email}`);
  return { subject, sent: true };
}

async function unlockIfNeeded(page) {
  if (!page.url().includes('/password') || !config.storePassword) return;
  await page.fill('input[type="password"]', config.storePassword);
  await page.press('input[type="password"]', 'Enter');
  await page.waitForLoadState('domcontentloaded');
}

async function scroll(page) {
  for (let i = 0; i < 2 + Math.floor(Math.random() * 4); i++) {
    await page.mouse.wheel(0, 300 + Math.random() * 600);
    await sleep(600 + Math.random() * 1500);
  }
}

function pickSavedProfile() {
  if (!fs.existsSync(PROFILE_DIR)) return null;
  const files = fs.readdirSync(PROFILE_DIR).filter((f) => f.endsWith('.json'));
  return files.length ? path.join(PROFILE_DIR, files[Math.floor(Math.random() * files.length)]) : null;
}

function saveProfile(context, id) {
  fs.mkdirSync(PROFILE_DIR, { recursive: true });
  return context.storageState({ path: path.join(PROFILE_DIR, `${id}.json`) });
}

const diff = (a, b) => (b.startsWith(a) ? b.slice(a.length) : b.slice(-300)).trim();