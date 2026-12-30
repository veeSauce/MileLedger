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
```

The Vite dev server runs at `http://127.0.0.1:43123`. `npm run build` typechecks the app, builds the frontend, and applies database migrations when `DATABASE_URL` is set.

## Environment

Secrets are loaded from the environment. Do not commit `.env` files or API keys.

| Variable | Purpose |
| --- | --- |
| `DATABASE_URL` | Postgres connection string. Local development uses PGlite when this is unset. |
| `MILELEDGER_XAI_API_KEY` | xAI API key for document scanning. `XAI_API_KEY` is used as a fallback. |
| `SESSION_SECRET` | Session signing secret. |
| `MILELEDGER_GOOGLE_CLIENT_ID` / `MILELEDGER_GOOGLE_CLIENT_SECRET` | Google sign-in. |
| `MILELEDGER_APPLE_CLIENT_ID` / `MILELEDGER_APPLE_TEAM_ID` / `MILELEDGER_APPLE_KEY_ID` / `MILELEDGER_APPLE_PRIVATE_KEY` | Apple sign-in. |
| `MILELEDGER_STRIPE_SECRET_KEY` | Stripe billing. `STRIPE_SECRET_KEY` is used as a fallback. |
| `MILELEDGER_PUBLIC_ORIGIN` | Public site origin used for OAuth redirects. |
