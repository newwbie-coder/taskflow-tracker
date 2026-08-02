# AGENTS.md

## Cursor Cloud specific instructions

TaskFlow is a Vite + React + TypeScript (shadcn/ui) single-page app. It has no local
backend of its own — it talks directly to a hosted Supabase project for auth and all
data (tasks, templates, roles, profiles). Package manager is npm (`package-lock.json`).

### Run / test / lint
- Dev server: `npm run dev` — serves on `http://localhost:8080` (see `vite.config.ts`).
- Tests: `npm test` (vitest, jsdom).
- Lint: `npm run lint` (eslint). NOTE: the lint command works, but the existing codebase
  is not lint-clean (many pre-existing `@typescript-eslint/no-explicit-any` errors, etc.).
  Treat those as pre-existing code issues, not an environment problem.
- Playwright is present (`@playwright/test` via `playwright.config.ts`) but browsers are
  not installed and there are no e2e specs.

### Supabase backend dependency (important)
Supabase credentials live in the committed `.env` (`VITE_SUPABASE_URL`,
`VITE_SUPABASE_PUBLISHABLE_KEY`, `VITE_SUPABASE_PROJECT_ID`). The publishable/anon key is a
public, RLS-protected frontend key, so it is intentionally committed. The frontend cannot
log in, sign up, or read/write any data unless that Supabase project is reachable.

The repo only contains `supabase/config.toml` (no migrations), so the schema cannot be
reproduced with a local Supabase instance — a live/hosted project is required for
end-to-end flows. If auth/data calls fail, first confirm the project host in
`VITE_SUPABASE_URL` actually resolves (e.g. `getent hosts <host>`); a paused/deleted
Supabase project returns NXDOMAIN and every data call will fail while the UI still renders.

Auth gotchas observed on the live project:
- Email confirmation is ENABLED, so a brand-new sign-up returns no session and cannot log
  in until the emailed confirmation link is clicked (`signInWithPassword` returns
  `email_not_confirmed`). To run the full logged-in flow autonomously you need either a
  pre-confirmed account or email confirmation disabled in the Supabase Auth settings.
- The built-in email service is rate-limited (a few sends/hour); repeated sign-ups return
  `email rate limit exceeded`.
- New users are not owners/managers by default, so creating/assigning tasks (the
  `/assign` page) requires an account with the `owner` or `manager` role in `user_roles`.
