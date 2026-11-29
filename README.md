# Pesara

Pesara Limited · https://pesara.ke

| Folder | What it is |
| --- | --- |
| `app/` | The Pesara phone app (Expo / React Native) |
| `web/` | The website for pesara.ke (static HTML, no build step) |
| `supabase/` | Database migrations, the SMS login hook and database tests |

## Build plan

1. **Foundation**: phone login with SMS code, member profiles and roles, append-only ledger, audit log, website with waitlist. *(this step)*
2. **Onboarding**: profile, ID and selfie, data consent, duka profile, pending review.
3. **Admin back office**: review and approve members, notes, audit trail.
4. **Duka stock**: order, offer at a fixed agreed price, supplier paid directly, instalment schedule, reminders.
5. **M-Pesa**: STK push for instalments, B2B to suppliers. Sandbox until the KCB Paybill is live.
6. Later: chamas and groups, Sadaka, takaful.

## Rules

- Money is stored as whole cents (`bigint`), never decimals.
- The ledger is append-only. Mistakes are fixed with a reversing entry.
- Members can never change their own role or status.
- Secrets never go in the app or the website. Only the Supabase publishable key is public.

## Setting up Supabase (one time)

1. Create a project named `pesara` (free tier) in the Nairobi-nearest region available.
2. SQL editor: run each file in `supabase/migrations/` in order.
3. Authentication → Sign In / Providers: enable **Phone**, disable **Email**.
4. Authentication → Hooks: add a **Send SMS** hook pointing at the `send-sms` edge function, then deploy it:
   `supabase functions deploy send-sms --no-verify-jwt` and set the secrets listed at the top of `supabase/functions/send-sms/index.ts`.
5. Copy the project URL and publishable key into `app/.env` and the top of the script in `web/index.html`.

Database tests: `cd supabase/tests && npm i @electric-sql/pglite && node foundation.test.mjs`

## Website

`web/` is plain files. Upload them to any host (cPanel, or Vercel free tier) and point pesara.ke at it.
