# Optional AI wording help

The designer offers three two-line ideas from the visitor's description and selected occasion. Nothing changes until the visitor chooses an idea; the current typeface, garment, colors and symbol stay intact. Applied words become an unsaved design for review and editing.

Production requires `OPENAI_API_KEY`, `NOTAI_AI_WRITING_ENABLED=true` and `NOTAI_WRITING_MODEL=gpt-6-luna`. Set these server-side in Vercel and redeploy. The public GET `/api/suggest` reports availability without exposing credentials. POST requires a verified, non-anonymous session and an active profile. Existing database reservations limit each profile to 10 attempts per hour, including failed and unfinished generations. Image previews have their own allowance and do not count toward these ten attempts. Both still count toward the shared daily spending limit. Preview generation stays disabled unless explicitly enabled against an isolated database.

The API uses Responses structured output, `store:false`, a 700-token output limit and a 20-second provider timeout. GPT-6 Luna uses `reasoning.effort=none` for this short task. Only completed responses with three distinct printable suggestions are accepted. Repeating the same phrase with a different case, line break or punctuation, or echoing the shirt branding, fails the complete attempt. Every attempt reserves its estimated cost against the store's shared daily limit, including failures. There is no automatic retry. It validates three pairs of nonblank lines, each at most 32 characters, against the selected production typeface. Only the idea and occasion name are sent as model input; no account details or photos. Completed suggestions are recorded in the existing private AI-request table. Provider errors and secrets never enter the interface.

The UI reports progress and errors beside the controls, links to sign-in or profile completion when needed, and retains prior suggestions if another request fails. Tests cover auth, quota, preview isolation, malformed/refused/unprintable output, failed-reservation handling, explicit application, draft persistence and mobile layout.

## Separate hourly allowance

Use `supabase/migrations/20261226190608_separate_wording_allowance.sql` when setting up the database. This replaces only the private wording reservation function. Supabase recorded the migration on December 26, 2026 as `20261226190608`. If that version is present, no additional SQL is needed.

The December 26 application release at `32d9a6dcd5d02951642175a19f4751d5728ab68d` ran on Vercel deployment `dpl_CcgiGqKYcUE3KWQKgCk9PpHY2duJ`. All 143 local tests and the desktop and mobile wording checks passed. Both models passed both fictional examples. The production comparison switch was then turned off.

## Release checks

For a release check only, set `VERIFY_AI_ON_BUILD=gpt-6-luna` in production. The build uses two fictional prompts with two models, GPT-5.4 mini and Luna, for four billable requests. Both sets must be printable and distinct. The candidate must also pass the topic and occasion checks. Logs contain only check names, models, timing and outcomes. It creates no account or design records. Set the flag back to `off` after verification. The check is off by default and never runs on previews. Image previews use their own model setting.
