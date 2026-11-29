# TaskOrbit production email setup

Password reset is implemented through Laravel's password broker. The reset request uses the email address submitted by the user to find the account and sends the notification to that account's email address. The sender address is configured separately; it is not the recipient.

## Required production environment

Configure these values in the hosting provider's environment settings (never commit real credentials):

```dotenv
APP_ENV=production
APP_DEBUG=false
APP_URL=https://taskorbit.infy.click
FRONTEND_BASE_URL=https://taskorbit.infy.click

MAIL_MAILER=smtp
MAIL_HOST=<SMTP_HOST_FROM_YOUR_EMAIL_PROVIDER>
MAIL_PORT=<SMTP_PORT_FROM_YOUR_EMAIL_PROVIDER>
MAIL_USERNAME=<SMTP_USERNAME_FROM_YOUR_EMAIL_PROVIDER>
MAIL_PASSWORD=<SMTP_PASSWORD_FROM_YOUR_EMAIL_PROVIDER>
MAIL_ENCRYPTION=tls
MAIL_FROM_ADDRESS=<VERIFIED_SENDER_EMAIL_FROM_YOUR_PROVIDER>
MAIL_FROM_NAME="TaskOrbit"
```

Use the SMTP host, port, encryption, username, password, and verified sender supplied by a transactional email provider (for example Resend, Brevo, Postmark, or Amazon SES). Do not use the development Mailpit host in production. The provider must authorize the sender address/domain before it can deliver mail reliably. The provider's sandbox mode may restrict recipient addresses.

## After changing hosting environment variables

1. Clear/rebuild Laravel's cached configuration using the hosting terminal/deployment command: `php artisan optimize:clear` then `php artisan config:cache`.
2. Confirm the hosting platform has deployed the latest `main` commit.
3. Submit Forgot Password using an email address that belongs to an existing TaskOrbit account and is accessible to you.
4. Check the inbox, spam/junk folder, and the email provider's delivery/event log.
5. Open the reset link and verify it returns to `https://taskorbit.infy.click/auth/reset-password`, accepts a new password, and allows login with that password.

The repository cannot contain or verify hosting-only SMTP credentials. A successful GitHub commit alone does not prove email delivery. Do not repeatedly request reset links during testing: the password broker throttles repeat requests for 60 seconds and tokens expire after 60 minutes by default.

## Local development

The sample `.env.example` uses Mailpit on port 1025 for local email capture. Mailpit is a development inbox, not an internet mail delivery service. For production, replace it with the SMTP provider settings above.
