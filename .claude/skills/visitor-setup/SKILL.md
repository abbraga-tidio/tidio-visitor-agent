---
name: visitor-setup
description: Set up the Tidio visitor agent for a new user — their website, Tidio project, visit profile (channels, hours, languages, scenarios) and schedule — then verify a test conversation lands in their Tidio inbox. Use when someone runs /visitor-setup, says "set up the visitor agent", "configure it for my site", "change my visit profile", "set up email / Mailgun", or when `npm run doctor` reports the default profile is still in use.
---

# Visitor agent setup

Goal: in ~10 minutes the user has a profile for their site, one test conversation visible in their Tidio inbox, and an hourly schedule. Talk plainly; the user may not be technical. Ask a few questions at a time, and always show the proposed default so they can just say "ok".

## Start: show the map
Check what's already done (`.env`, `PROFILE`, their profile, `channels.email`), then open with this short map, marking finished steps, and begin the first unfinished one:

> **Now (~10 min):** 1. your site and profile → 2. a test chat in your inbox → 3. hourly schedule
> **Later (optional):** email visits with your own Mailgun (~10 min) · custom scenarios and languages · a real sending domain

Give one step at a time: what to do, where to click, and what they should see. Wait for them before the next. If they came for one thing only (e.g. email), go straight to it.

## 0. Prerequisites (check, don't lecture)
- `node -v` ≥ 20. `npm install` if `node_modules/` is missing. `npx playwright install chrome` if Chrome isn't installed.
- Their **Tidio project** has the widget installed on the website they want to test (Tidio → Settings → Installation). Lyro or Flows are optional; without them chats wait for a human operator.
- An **Anthropic API key** for the personas (`ANTHROPIC_API_KEY`). It goes in `.env` only — never in the profile or a commit.

## 1. Interview → profile
Read `profiles/default.yaml` and propose it. Ask only what changes per person:
1. Website URL (and password, if it's a locked Shopify dev store). Brand name + one-line description of what it sells.
2. Timezone and hours visits should arrive (default 9–18), visits per day (default 4–6), peak (early/even/late).
3. Channels: chat (default on). Email: leave it off for now and say it comes later (step 4). If they want it right away, finish the chat test first.
4. Shopper languages (default English) and visitors' timezone.
5. Scenarios: show the default list (ids + one-line goals). Offer to drop, reweight, or add store-specific ones. Goals may use `{product}` and `{sold_out_product}`.

Then run `npm run discover -- --url=<url>` and show the products found. If none are found, ask for 3–6 products and write them under `catalog:`; otherwise keep `catalog: auto`.

Write `profiles/<short-name>.yaml` containing **only the keys that differ from default.yaml** (usually just `name`, `site`, `schedule` and whatever else they changed). Set `PROFILE=profiles/<short-name>.yaml` in `.env` (create it from `.env.example` if missing) and ask the user to paste their API key into `.env` themselves (on a Mac: `! open -e .env`), not into the chat.

## 2. Verify
1. `npm run doctor` — fix every ✖ before going on. Read the **Tidio public key** line back to the user and ask them to compare it with Tidio → Settings → Developer → Public key. A mismatch means chats go to another project; this is the most common reason for "nothing in my inbox".
2. One visible test visit: `HEADLESS=false npm run visit -- --scenario=<first chat scenario>` (run it in the background; it takes 1–3 minutes). Ask the user to open their Tidio inbox and confirm the conversation is there (filter by the `synthetic` tag).
3. Show `npm run plan` so they see today's schedule.

## 3. Schedule — ask which they prefer
**A. GitHub Actions (recommended, proven).**
- They need their own copy of this repo: "Use this template" on GitHub (or fork), private is fine.
- Commit their profile file to that copy.
- In the copy: Settings → Secrets and variables → Actions → Variables: `PROFILE=profiles/<short-name>.yaml`; Secrets: `ANTHROPIC_API_KEY` (+ `SMTP_*`, `SENDER_DOMAIN`, `STORE_PASSWORD` if used). With `gh`: `gh variable set PROFILE --body ...` and `gh secret set ANTHROPIC_API_KEY`.
- Test: Actions → Simulated visitors → Run workflow with a scenario id. The run log ends with a `SUMMARY ... sent=1` line.

**B. Claude scheduled task (experimental).** Use `/schedule` to create an hourly cloud task on their repo copy, with the secrets as environment variables and this prompt:
> In this repo run `npm ci && npx playwright install --with-deps chrome && node src/run.js --hour`. Report the SUMMARY line. If it failed, report the error lines and the screenshot names in state/.

Run it once right away and check that the SUMMARY line says `sent=1` or more on an hour with visits. If Chrome cannot start or the widget is not found in the cloud, fall back to A.

## 4. Finish: what they can do later
Recap in a few lines what now works, then offer the "later" list and ask if they want email now. Stopping here is fine; `/visitor-setup` picks up again any time.

**Email visits.** Walk them through `docs/mailgun-setup.md` one step at a time. Everyone creates **their own** Mailgun account; never reuse a colleague's login or domain.
- Once they give you the sandbox domain, fill in `SMTP_HOST`, `SMTP_PORT` and `SENDER_DOMAIN` in `.env` for them. They enter `SMTP_USER` and `SMTP_PASS` themselves. Never ask for the password or API key in chat, and never print `SMTP_PASS`; only check whether it is set.
- Set `channels.email: true` and `email.support_address` in their profile.
- Run `npm run doctor`. Before `npm run test-email`, confirm they clicked Mailgun's confirmation link and are ok with one real email being sent. "Accepted" is not "delivered": ask them to find it in their Tidio inbox.
- If they use GitHub Actions, email isn't done until the five values are Actions secrets in their copy and the profile change is pushed. Ask before uploading secrets.

**Custom scenarios, languages, hours:** see below.
**Real sending domain:** last section of `docs/mailgun-setup.md`.

## Changing an existing profile later
Edit the user's profile file, run `npm run plan` to show the effect, and `npm run doctor`. If they use GitHub Actions, the change needs to be committed and pushed to their copy.

## Don'ts
- Never put API keys or SMTP passwords in a profile or commit `.env`.
- Don't point the agent at a website the user doesn't own or isn't allowed to test.
- Simulated chats count toward the Tidio project's Lyro conversation limit — mention it if they pick more than ~10 visits/day.
