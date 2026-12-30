# Email visits: set up your own Mailgun

Optional, about 10 minutes. Do this after chat visits work. Everyone uses **their own** Mailgun account; don't share logins.

The free account's **sandbox domain** is enough: it needs no DNS setup. It only sends to recipients you authorize, and the agent only emails one address, your support address.

## Before you start
The support address must be a mailbox connected to your Tidio project, otherwise emails never reach your Tidio inbox.

## Steps
1. **Create a free account** at https://www.mailgun.com and log in at https://app.mailgun.com.
2. **Find your sandbox domain** under Sending → Domains. It looks like `sandbox123abc.mailgun.org`. (Opening that address in a browser gives a 404. That's normal: it only sends email, it isn't a website.)
3. **Authorize your support address.** On the sandbox domain's page, add it under *Authorized recipients*. Mailgun emails it a confirmation link, which should arrive in your Tidio inbox. **Click the link**, or Mailgun will refuse to deliver.
4. **Get the SMTP login.** In the domain's *SMTP credentials* (may be under Domain settings), create a user or reset the password of the existing one. Copy the password right away; it may be shown only once. You need the SMTP password, **not** the API key.
5. **Fill in `.env`** (on a Mac: `open -e .env`), then save:
   ```
   SMTP_HOST=smtp.mailgun.org
   SMTP_PORT=587
   SMTP_USER=<full login, e.g. you@sandbox123abc.mailgun.org>
   SMTP_PASS="<the SMTP password>"
   SENDER_DOMAIN=sandbox123abc.mailgun.org
   ```
   Never paste the password into a chat, a profile or a commit.
6. **Turn email on in your profile:**
   ```yaml
   channels:
     email: true
   email:
     support_address: support@your-domain.com
   ```
7. **Test it:**
   ```bash
   npm run doctor       # checks the SMTP login
   npm run test-email   # sends one real email to your support address
   ```
   Look for "Visitor agent test email" in your Tidio inbox (and spam).
8. **If your visits run on GitHub Actions**, add the same five values as Actions secrets in your copy of the repo. `.env` is not uploaded, so without this scheduled emails are not sent. Each command asks for the value:
   ```bash
   for k in SMTP_HOST SMTP_PORT SMTP_USER SMTP_PASS SENDER_DOMAIN; do gh secret set $k; done
   ```
   Commit and push the profile change too.

## Problems
| What you see | Fix |
|---|---|
| Sandbox address gives a 404 in the browser | Normal, see step 2 |
| `SMTP login failed` | Use the SMTP password, not the API key; `SMTP_USER` must be the full address |
| Login works but sending is refused | The support address isn't authorized, or the confirmation link wasn't clicked |
| Accepted but not in Tidio | Check spam, then Mailgun's Sending → Logs, then that the mailbox is connected to your Tidio project |
| Works locally, not on schedule | The GitHub secrets are missing (step 8) |

## Later: a real sending domain
Sandbox senders look fake (`anna.smith@sandbox123abc.mailgun.org`) and are more likely to land in spam. To improve that, add a domain you own in Mailgun, create the DNS records it lists, wait until it's verified, create an SMTP user for it, and update `SMTP_USER`, `SMTP_PASS` and `SENDER_DOMAIN`. For an EU-region domain, set `SMTP_HOST=smtp.eu.mailgun.org`.

Another SMTP provider works too: use its host, login and a domain verified with it.
