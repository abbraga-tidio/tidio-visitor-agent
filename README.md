# Tidio visitor agent

Simulated shoppers for your test store. Every day it sends a handful of realistic visitors to your website. They browse, open the Tidio widget and chat (or email support), so your Tidio inbox has fresh, varied conversations to work with. Claude plays each shopper.

## Get started

**Now (≈10 minutes): chat visits**
1. Install the agent and run `/visitor-setup` (below).
2. Answer a few questions about your site; the defaults are fine.
3. See one test conversation arrive in your Tidio inbox.
4. Turn on the hourly schedule.

You need a website with your Tidio widget on it and an Anthropic API key.

**Later (optional, any time)**
- **Email visits:** connect your own free Mailgun account, ≈10 minutes: [docs/mailgun-setup.md](docs/mailgun-setup.md)
- **Your own scenarios, languages and hours:** edit your profile, or run `/visitor-setup` again
- **A real sending domain,** so senders look less fake: last section of the Mailgun guide

## Install
```bash
git clone <this repo> && cd <repo>
npm install && npx playwright install chrome
claude        # then type:  /visitor-setup
```
`/visitor-setup` asks about your site, hours and channels (proposing sensible defaults), writes your profile, helps you check that the Tidio widget on your site belongs to your project, runs one test visit you can see in your inbox, and sets up the hourly schedule. It ends with what you can add later.

Prefer doing it by hand? Copy `profiles/default.yaml` to `profiles/<you>.yaml`, keep only the keys you change, copy `.env.example` to `.env`, set `PROFILE` and `ANTHROPIC_API_KEY`, then run `npm run doctor`.

## Profiles
A profile is one YAML file: site, timezone and active hours, visits per day, channels (chat/email), languages, devices, scenarios, catalog. `profiles/default.yaml` is the proposed default and documents every key; your file overrides only what differs, for example:

```yaml
name: my-store
site:
  url: https://my-store.myshopify.com
  brand: My Store
schedule:
  timezone: Europe/Warsaw
  active_hours: "9-17"
channels:
  email: false
```

With `catalog: auto` products are read from the site (Shopify `/products.json`, or product links on the homepage).

## Commands
| Command | What it does |
|---|---|
| `npm run doctor` | Checks everything: API key, site, Tidio widget + public key, SMTP, today's plan |
| `npm run test-email` | Sends one real test email to your support address |
| `npm run plan` | Today's visits (deterministic per date) |
| `HEADLESS=false npm run visit -- --scenario=<id>` | One visit now, in a visible browser |
| `npm run hourly` | Runs the visits due now, plus any missed earlier today (what the scheduler calls) |
| `npm run discover -- --url=<site>` | Lists the products the agent would find |

Add `--profile=profiles/x.yaml` to any command to use a profile other than `PROFILE` in `.env`.

## Scheduling
- **GitHub Actions (default):** `.github/workflows/visitors.yml` fires twice an hour and exits right away when nothing is due. GitHub can delay or skip scheduled runs, so each run also catches up on visits missed earlier that day; some may arrive after your active hours. In your copy of the repo, set the variable `PROFILE` and the secret `ANTHROPIC_API_KEY` (plus `SMTP_*`, `SENDER_DOMAIN`, `STORE_PASSWORD` if used). You can run a single scenario from the Actions tab.
- **Claude scheduled task (experimental):** see step 3B in `.claude/skills/visitor-setup/SKILL.md`.

Each run prints `SUMMARY profile=… planned=… sent=… failed=…` and logs every visit to `state/runs.jsonl`. Failure screenshots are saved in `state/`. An hour where every visit failed exits non-zero, so GitHub shows the run as failed and emails you.

## Nothing in your inbox?
1. `npm run doctor`: the **Tidio public key** it prints must match Tidio → Settings → Developer in the project you're watching.
2. Check that the schedule ran (Actions tab) and look for the `SUMMARY` line.
3. Email visits need your own Mailgun login, in `.env` and, for scheduled visits, in GitHub secrets. If `SMTP_HOST` or `SENDER_DOMAIN` is missing, emails are only logged. See [docs/mailgun-setup.md](docs/mailgun-setup.md).

## Notes
- Visitors are identified with `setVisitorData` and tagged `synthetic` + `scenario:<id>` (tag name configurable), so you can filter them in Tidio.
- Simulated chats count toward the project's Lyro conversation limit.
- Widget handling reads the widget's shadow DOM (`#tidio-chat`). If Tidio changes the widget, adjust the `tidio` helpers in `src/visit.js`.
