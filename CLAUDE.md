# Tidio visitor agent

**New user?** If `.env` is missing or its `PROFILE` is unset or `profiles/default.yaml`, this person hasn't been onboarded. Unless they asked for something specific, tell them so in a line and start the `visitor-setup` skill: chat visits now, email and extras later.

- Email uses each person's own Mailgun: `docs/mailgun-setup.md`. Never reuse or share someone else's login.
- Secrets live only in `.env` (and GitHub Actions secrets). Never print them, ask for them in chat, or commit them.
- This is a shared public repo. Personal profiles belong in the user's own copy.
