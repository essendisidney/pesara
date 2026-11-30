# Pesara

Pesara Limited · https://pesara.ke

| Folder | What it is |
| --- | --- |
| `app/` | The Pesara phone app (Expo / React Native). Members and admins use the same app. |
| `web/` | The website for pesara.ke (static HTML, no build step) with a live waitlist form |
| `supabase/` | Database migrations, edge functions (SMS login, M-Pesa) and database tests |

Supabase project: `pesara` (ref `xuykevtljyotigeyefok`, eu-west-1). All migrations below are applied.

## What is built

**Latest (redesign):** banking-style app with four tabs (Home, Finance, Activity, Profile). Sign in once with an SMS code,
then open the app with a 4-digit PIN or fingerprint. Every approved member gets a member number (PSR000001…) and their own
account in the books (`1200-PSR000001`); all payouts and payments post there, so the in-app statement matches the ledger.
Three financing products share one simple request flow: **Duka Stock**, **Asset Finance** (both murabaha: cost plus a fixed
markup) and **Qard Hassan** (interest-free, no markup, paid to the member's own M-Pesa). Product limits live in the
`financing_products` table, so new products need no app update.

1. **Foundation**: phone login with SMS code, member profiles and roles, append-only ledger, audit log.
2. **Onboarding**: details, duka profile, ID front/back and selfie (camera), data consent, submit for review.
3. **Admin review**: queue of members, ID photos via 10-minute links, approve / ask for more / reject with a note the member sees.
4. **Duka stock (murabaha)**: member requests stock → admin offers cost + fixed markup + instalment plan → member accepts →
   admin pays supplier → member confirms delivery → instalments paid. No interest, no late penalties, price fixed at acceptance.
   Every shilling posts to the ledger; profit is earned as instalments are paid.
5. **M-Pesa**: STK push from the app, Safaricom callback records the payment automatically (sandbox until the Paybill is live).
6. Later: chamas and groups, SMS reminders, Sadaka, takaful.

## Rules

- Money is stored as whole cents (`bigint`). Offers and instalments are whole shillings so M-Pesa can collect them.
- The ledger and payments are append-only. Mistakes are fixed with a reversing entry.
- Members can never change their own role or status; every money action goes through a checked database function.
- Only the publishable key is in the app and the website. Secrets live in Supabase edge function secrets.

## Still to switch on (Supabase dashboard)

1. **Authentication → Sign In / Providers → Phone**: enable. For testing before SMS works, add a test number
   `254722210711` with code `123456`. Disable **Email**.
2. **SMS codes through Taifa Mobile**: Authentication → Hooks → *Send SMS* → HTTPS → `https://xuykevtljyotigeyefok.supabase.co/functions/v1/send-sms`.
   Copy the hook secret it shows. Edge Functions → Secrets: `SEND_SMS_HOOK_SECRET`, `TAIFA_SMS_URL`, `TAIFA_API_KEY`, `TAIFA_SENDER_ID`.
   The request format in `supabase/functions/send-sms/index.ts` must be matched to Taifa's API (marked TODO).
3. **M-Pesa (sandbox first)**: create an app on developer.safaricom.co.ke, then set secrets
   `MPESA_ENV=sandbox`, `MPESA_CONSUMER_KEY`, `MPESA_CONSUMER_SECRET`, `MPESA_SHORTCODE=174379`,
   `MPESA_PASSKEY` (the sandbox passkey from the Daraja test credentials page) and `MPESA_CALLBACK_TOKEN` (any long random string).
   When the KCB Paybill is live: `MPESA_ENV=production` and the real shortcode and passkey.

## Run the app

```bash
cd app
npm install
npm start          # scan the QR code with Expo Go
```

`app/.env` already points at the project. The camera (ID photos) needs a development build:
`npx eas-cli@latest build --profile development --platform android`.

## Checks

```bash
cd app && npm run typecheck && npm test
cd supabase/tests && npm i @electric-sql/pglite && node db.test.mjs     # 57 database rule checks
```

## Website

`web/` is plain files. Upload to cPanel (or Vercel free tier) and point pesara.ke at it. The waitlist form writes to Supabase.
