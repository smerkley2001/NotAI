# Optional AI wording help

The designer offers three two-line ideas from the visitor's description and selected occasion. Nothing changes until the visitor chooses an idea; the current typeface, garment, colors and symbol stay intact. Applied words become an unsaved design for review and editing.

Production requires `OPENAI_API_KEY`, `NOTAI_AI_WRITING_ENABLED=true` and `NOTAI_WRITING_MODEL=gpt-4.1-mini`. Set these server-side in Vercel and redeploy. The public GET `/api/suggest` reports availability without exposing credentials. POST requires a verified, non-anonymous session and an active profile. Existing database reservations limit each profile to 10 attempts per hour, including failed generations. Preview generation stays disabled unless explicitly enabled against an isolated database.

The API uses Responses structured output, `store:false`, bounded input/output and a 20-second provider timeout. It validates three pairs of nonblank lines, each at most 32 characters, against the selected production typeface. Only the idea and occasion name are sent as model input; no account details or photos. Completed suggestions are recorded in the existing private AI-request table. Provider errors and secrets never enter the interface.

The UI reports progress and errors beside the controls, links to sign-in or profile completion when needed, and retains prior suggestions if another request fails. Tests cover auth, quota, preview isolation, malformed/refused/unprintable output, failed-reservation handling, explicit application, draft persistence and mobile layout. No database migration is required.
