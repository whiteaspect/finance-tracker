# Ledgerly — Personal Finance Tracker

A mobile-friendly manual finance tracker built with React, TypeScript, Vite and Supabase. It is designed for GitHub Pages hosting and cross-device cloud sync.

## Features in this starter

- Email/password sign-in through Supabase Auth.
- Cloud-synchronised accounts, cash wallets, transactions, transfers, debts and recurring payment schedules.
- Multiple currencies per account and payment.
- Manual income and expense entry.
- Transfers between accounts are kept separate from income/expenses.
- Recurring schedules: daily, weekly, fortnightly, every 3 weeks, monthly, every 2 months, quarterly, six-monthly and yearly.
- Finite term counts; completed schedules stop appearing after their final term.
- Automatic or manual final instalment. Example: A$1,150 total, 6 terms, A$200 regular payment => A$150 final payment.
- Calendar view with scheduled recurring entries and a daily projected balance.
- JSON backup export.

## Important limitations in this starter

1. Currency conversion is not yet applied. Different currencies are kept separate; do not interpret a mixed-currency sum as a converted net worth. The dashboard base-currency summary is a simple display total and should only be relied on when the account currencies match the selected base currency. A later enhancement should add dated FX rates and per-currency subtotals.
2. Scheduled events are forecasts, not bank transactions. They do not reduce actual balances until you record the actual transaction.
3. Forecast calculations currently use the schedule's assigned account and its currency. The calendar's base-currency total is a convenience view, not a fully FX-normalised financial statement.
4. Debt records are tracked separately. Adding a debt does not automatically create a payment schedule; add its instalments under Recurring Payments if you want them on the calendar.
5. Editing and deleting are provided for deletion and adding; editing existing records can be added in the next iteration.
6. A scheduled payment is considered complete by increasing its `completed_terms` field in Supabase. The UI currently displays this field when creating a schedule; a dedicated “mark paid” workflow is a recommended next enhancement.

## 1. Create Supabase project

1. Create a project at https://supabase.com.
2. In the Supabase dashboard, open **SQL Editor**.
3. Run the complete contents of `supabase/schema.sql`.
4. Open **Project Settings → API** and copy the Project URL and anon/public key.
5. In **Authentication → URL Configuration**, add your GitHub Pages URL to Site URL / Redirect URLs, e.g. `https://YOUR-USERNAME.github.io/finance-tracker/`.

The database tables have Row Level Security enabled. Each signed-in user can access only rows with their own `user_id`.

## 2. Configure GitHub

1. Create a new GitHub repository named `finance-tracker`.
2. Upload/push all files in this project to the repository's `main` branch.
3. Open **Settings → Secrets and variables → Actions → New repository secret**.
4. Add:
   - `VITE_SUPABASE_URL` = your Supabase Project URL
   - `VITE_SUPABASE_ANON_KEY` = your Supabase anon/public key
5. Open **Settings → Pages** and set **Build and deployment → Source** to **GitHub Actions**.
6. The included workflow builds and deploys the app whenever you push to `main`.

The Vite `base` path is set to `/finance-tracker/` for GitHub Actions. If your repository has a different name, change `base` in `vite.config.ts` to `'/YOUR-REPOSITORY-NAME/'`.

## 3. Local development

```bash
npm install
cp .env.example .env
# Fill in VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY
npm run dev
```

## Security notes

- Never put a Supabase `service_role` key in this app or in GitHub secrets used by the frontend.
- The Supabase anon/public key is designed for browser use when Row Level Security is correctly configured.
- Use a strong unique password and enable email confirmation if appropriate.
- Export regular JSON backups. GitHub Pages is static hosting; Supabase is the data store.
- Do not use this as a substitute for bank records or tax accounting without checking the results.

## Suggested next improvements

- Proper foreign-exchange conversion with rate date/source and per-currency subtotals.
- Mark scheduled instalment paid / skipped / rescheduled, automatically updating actual transactions and remaining terms.
- Edit existing accounts, transactions, recurring schedules and debt records.
- Daily calendar drill-down with transfers and actual transactions alongside forecast items.
- Debt repayment schedule linked to recurring payments.
- CSV export and import.
