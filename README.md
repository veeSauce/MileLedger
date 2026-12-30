# MileLedger

MileLedger is a freight ledger prototype for company drivers, owner-drivers, and fleet owners. It tracks bills of lading, miles, trip expenses, and net income.

## Demo

- First 30 days free, then $10/month
- Quick demo logins: `driver@mileledger.demo`, `owner@mileledger.demo`, `fleet@mileledger.demo`

## Scripts

```bash
npm install
npm run dev
npm run build
npm test
```

The Vite dev server runs at `http://127.0.0.1:43123`. `npm run build` typechecks the app and builds the frontend. Database migrations run during build only when `DATABASE_URL` is set; otherwise the build continues and pending migrations apply on the first runtime query.

## Environment

Secrets are loaded from the environment. Do not commit `.env` files or API keys.

| Variable | Purpose |
| --- | --- |
| `DATABASE_URL` | Postgres connection string. Local development uses PGlite when this is unset. |
| `MILELEDGER_XAI_API_KEY` | xAI API key for document scanning. `XAI_API_KEY` is used as a fallback. |
| `SESSION_SECRET` | Session signing secret. |
| `MILELEDGER_GOOGLE_CLIENT_ID` / `MILELEDGER_GOOGLE_CLIENT_SECRET` | Google sign-in. |
| `MILELEDGER_STRIPE_SECRET_KEY` | Stripe billing. `STRIPE_SECRET_KEY` is used as a fallback. |
| `MILELEDGER_PUBLIC_ORIGIN` | Optional public site origin override. On Vercel the Google callback is built from `x-forwarded-host` and `x-forwarded-proto`. |
| `MILELEDGER_ADMIN_USERNAME` | Hidden `/truck_extra` admin username. Required for admin login. |
| `MILELEDGER_ADMIN_PASSWORD` | Hidden `/truck_extra` admin password. Required for admin login. |
| `RESEND_API_KEY` | Optional Resend API key for 10-day and expiration-day reminder emails. |
| `MILELEDGER_FROM_EMAIL` | Optional From address for reminder emails. Defaults to `MileLedger <onboarding@resend.dev>`. |
| `CRON_SECRET` | Shared secret for `GET /api/cron/expiry-reminders`. The daily Vercel cron sends `Authorization: Bearer $CRON_SECRET`. |

## Deploy on Vercel with Neon Postgres

Use the free Vercel Hobby plan and a Neon Postgres database.

1. Create a Neon project and copy the pooled connection string. Keep `sslmode=require` on the URL.
2. Import this GitHub repository into Vercel. Framework Preset: Vite. Build Command: `npm run build`. Output Directory: `dist`. Install Command: `npm install`.
3. Add these environment variables for Production and Preview:

| Variable | Required |
| --- | --- |
| `DATABASE_URL` | Yes. Neon pooled URL, for example `postgresql://USER:PASSWORD@HOST/DB?sslmode=require`. |
| `MILELEDGER_GOOGLE_CLIENT_ID` | Yes, for Google sign-in. |
| `MILELEDGER_GOOGLE_CLIENT_SECRET` | Yes, for Google sign-in. |
| `MILELEDGER_XAI_API_KEY` | Yes, for document scanning. |
| `MILELEDGER_STRIPE_SECRET_KEY` | Optional. Needed only for paid checkout. |
| `MILELEDGER_ADMIN_USERNAME` | Optional. Required to open the hidden `/truck_extra` admin dashboard. |
| `MILELEDGER_ADMIN_PASSWORD` | Optional. Required to open the hidden `/truck_extra` admin dashboard. |
| `RESEND_API_KEY` | Optional. Sends renewal reminder emails through Resend. |
| `MILELEDGER_FROM_EMAIL` | Optional. From address for reminder emails. |
| `CRON_SECRET` | Optional. Required for the daily expiry-reminder cron. |

`SESSION_SECRET` is recommended so login cookies stay valid across serverless instances. If Neon also provides `DATABASE_URL_UNPOOLED`, add it as well; migrations prefer the unpooled URL.

4. In the Google Cloud OAuth client, add the authorized redirect URI `https://<your-vercel-host>/api/auth/google/callback`.
5. Deploy. The first API request applies any pending SQL files in `migrations/`.

Vercel serves every `/api/*` route through one Node.js serverless function at `api/index.js`. Other routes rewrite to the Vite SPA `index.html`. Static assets are left unchanged.
