# PocketTrack — Expense Tracker

PocketTrack is a responsive personal expense tracker built with HTML, CSS and vanilla JavaScript ES modules. Supabase provides account authentication and cloud storage for signed-in users.

## Features

- Create an account, sign in and sign out with Supabase Auth.
- Add, view, edit and delete expenses.
- Sync signed-in users' expenses with the Supabase `expenses` table.
- Save signed-in users' monthly budgets in the Supabase `monthly_budgets` table.
- Keep guest expenses and guest monthly budgets in browser Local Storage.
- Dashboard totals, daily average, top category and category breakdown.
- Search and filter expenses; export the selected month's results as CSV.
- Light, dark, purple and ocean themes saved in the browser.
- Responsive layout for desktop, tablet and mobile.

## Data storage

### Signed-in users

- Expenses are loaded from and synced to Supabase, scoped to the authenticated user's ID.
- Monthly budgets are loaded from and saved to Supabase, scoped to the authenticated user's ID and month.
- The browser keeps a local working copy of expenses for the current account.

### Guest users

- Expenses and monthly budgets are stored in that browser's Local Storage.
- Guest data does not automatically sync between browsers or devices.

Cloud access depends on Supabase Authentication, table grants and Row Level Security (RLS). Keep RLS enabled and ensure policies restrict each user's rows to their own authenticated user ID.

## Supabase configuration

The browser app uses the project's public Supabase URL and publishable key from `supabase.js`. A publishable key is intended for client-side use; it is not a substitute for database security. Never put a Supabase `service_role` or secret key in frontend code, GitHub, or browser storage.

The app expects these public-schema tables:

- `expenses`: expense records with a `user_id` column.
- `monthly_budgets`: `id`, `user_id`, `month` (first day of the month), and `amount`.

Both tables should have RLS enabled with authenticated-user policies that check `auth.uid() = user_id`. Authenticated users need the appropriate SELECT/INSERT/UPDATE grants for the features they use. Do not grant anonymous access to private expense or budget rows.

## Run locally

JavaScript modules need to be served over HTTP; opening `index.html` directly with `file://` may block module loading.

1. Clone or download this repository.
2. Open a terminal in the project folder.
3. Run `python -m http.server 5500` or use the VS Code Live Server extension.
4. Visit `http://localhost:5500`.

Configure the Supabase project URL, publishable key, authentication redirect URLs and email settings for your own deployment before publishing a fork.

## Deployment

This repository is configured for GitHub Pages. In GitHub, open **Settings → Pages**, select **Deploy from a branch**, choose `main` and `/ (root)`, then save. Wait for the Pages deployment to complete.

## Privacy and safety

Do not enter bank passwords, card PINs, OTPs or other highly sensitive credentials in expense names or notes. Keep account sign-in details private. PocketTrack is an expense-tracking tool, not a bank or financial institution.
