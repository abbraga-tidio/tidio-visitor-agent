// Sends one real test email to the profile's support address.
// Usage: npm run test-email [-- --profile=profiles/x.yaml]
import nodemailer from 'nodemailer';
import { config } from './config.js';

const { host, port, user, pass, senderDomain } = config.smtp;
const missing = Object.entries({ SMTP_HOST: host, SMTP_USER: user, SMTP_PASS: pass, SENDER_DOMAIN: senderDomain, 'email.support_address (profile)': config.supportEmail })
  .filter(([, v]) => !v).map(([k]) => k);

if (missing.length) {
  console.error(`✖ Not set: ${missing.join(', ')}\n  → see docs/mailgun-setup.md`);
  process.exitCode = 1;
} else if (config.dryRun) {
  console.log(`DRY_RUN: would send a test email to ${config.supportEmail}`);
} else {
  try {
    const res = await nodemailer.createTransport({ host, port, secure: port === 465, auth: { user, pass } }).sendMail({
      from: `"Test Visitor" <test.visitor@${senderDomain}>`,
      to: config.supportEmail,
      subject: 'Visitor agent test email',
      text: 'Hi, this is a one-off test from the Tidio visitor agent, checking that email delivery works.',
    });
    console.log(`✔ ${host} accepted the email for ${config.supportEmail} (${res.response})\n  Now check that it arrived in your Tidio inbox (and spam).`);
  } catch (e) {
    console.error(`✖ Sending failed: ${e.message}\n  → see "Problems" in docs/mailgun-setup.md`);
    process.exitCode = 1;
  }
}
