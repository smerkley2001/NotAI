# Working on NotAI

Customers use NotAI to design and buy personalized shirts. Judge a change by how it helps someone create a design, review a purchase, manage an order, or approve the right artwork for printing. Favor improvements that remove repeated entry or make the next action clear within the screen where the work already happens.

## Honor the scope of the request

- Solve the exact problem requested with the smallest clear, maintainable change and the minimum necessary files, code, and abstractions. Do not build speculative frameworks, plugin systems, or generic wrappers for a single use case.
- For a review or proposal, inspect the current implementation and report what you find. Wait for approval when the user asks to review a plan first. When the user selects numbered items, implement only those items and their necessary dependencies.
- Before proposing a feature, check what visitors, customers, and store owners can already do. For example, check the customer’s order page before adding a manual follow-up step for the owner.
- Keep unrelated refactors, unrequested cleanup, and speculative backward-compatibility layers out of the change.
- When resuming interrupted work, check the working tree, relevant PRs, and test results. When evaluating an older PR, compare its behavior with current main and carry forward only what is still useful. Verify any replacement before retiring the older PR when requested.

## Extend the closest existing pattern

- Before adding a component, hook, dialog, or helper, search for an existing one that already solves the problem or can be extended with a small, clean option. Reuse existing UI primitives, domain helpers, and validation before introducing new ones.
- Find a comparable workflow and trace it from the screen through persistence. Reuse its controls, validation, permissions, and feedback where they fit. Prefer an existing screen or tab for a closely related action.
- When changing a field or action used in several workflows, trace it through the relevant places where users enter, edit, view, copy, or send it. Verify one complete round trip, such as saving a design and reopening it in the editor with the same text, colors, and artwork.
- Extract shared logic when multiple callers genuinely need the same behavior, typically three or more. Preserve each caller’s business rules and compatibility with existing records.
- Keep UI rendering, state and fetching, and domain and persistence logic clearly separated, flat, and readable. Define shared constants, status enums, and validation schemas in one place so callers use a single source of truth.
- Create a new file only when its responsibility is genuinely distinct and cannot live cleanly in an existing module.
- For growing lists such as orders, products, and occasions, reuse the owner list controls described in `docs/owner-lists.md`. Apply search and filters to the full authorized result set before pagination. Verify that a user can find a record that was initially on a later page.

## Make the same action feel familiar

- Follow the screen’s established save model, including explicit Save for named designs. Acknowledge success after persistence. On failure, keep the user’s input, explain what happened, and allow a retry without creating a duplicate.
- Protect unfinished work across Cancel, Esc, tab changes, record switches, and closing the screen. Reuse existing draft and confirmation behavior where applicable. Keep each draft with its design and account. Verify that personalization survives sign-in without exposing it to another user.
- Before building or updating a screen, modal, drawer, table, or form, inspect the nearest equivalent screen and match its title, layout, spacing, primary action, button order, loading, empty and error states, and focus behavior.
- Use existing theme tokens, shared UI primitives, and dialog shells. Do not introduce one-off colors, arbitrary spacing, or custom modal wrappers.
- In pickers, check arrow keys, Page Up and Page Down, Enter, Esc, and Tab. Esc should dismiss an open picker before closing its parent. Keep primary actions reachable on mobile.
- Explain what a customer or store owner needs to do next in plain language. Place guidance beside the action it explains. Keep routine screens compact.

## Preserve NotAI business rules

- Preserve existing orders, purchased artwork, and design revisions when catalog settings change. Keep retired choices readable on historical records while excluding them from new selections. Distinguish a new preview from the approved print files.
- Check which actions belong to a visitor, a signed-in customer, or an authorized store owner. Enforce these boundaries where data is read or written. Check `docs/owner-access.md` before changing owner permissions.
- Scope reads and writes to the authorized account and record. Apply that rule to search results, pickers, background jobs, and API actions as well as screens. When accounts change, clear the previous account’s results and verify that a late response cannot restore them.
- Preserve visibility and notification preferences. Check what a QR scan, shared design, gift link, or email reveals. Keep personal and purchase details private. Use test recipients when verifying email.
- Use the store’s name, contact details, and branding consistently in the storefront, account pages, emails, and fallback text.
- Keep each shirt’s design, print files, and unique QR code together. Preserve existing printed links and referral history. Check `docs/qr-human-network.md` when changing sharing, credits, or refund behavior.
- Avoid floating-point drift in prices, discounts, credits, refunds, and order totals. Reuse existing money-handling helpers and preserve the intended precision and rounding.
- Keep customer data, prices, and payment state authoritative on the server. Verify Stripe events and handle retries without duplicating charges, credits, emails, or orders. A checkout redirect alone cannot establish payment.
- Use existing order and fulfillment workflows. Preserve owner approval before sending orders to Printful, including the approved artwork and cost limit. Reconcile an uncertain result before retrying.
- Store timestamps consistently and preserve the intended time zone for occasion dates and reporting filters.

## Respect change boundaries

- Ask before adding third-party dependencies, modifying database schemas, running destructive migrations, changing shared billing or authentication contracts, or undertaking broad refactors outside the requested task.
- Never weaken validation, permissions, type definitions (for example, with `as any` or `@ts-ignore`), or test assertions just to make a build pass.
- Update the source and regenerate generated files. Do not edit generated files manually.
- This repository is public. Never commit `.env` files, API keys, credentials, customer data, or local environment files.

## Verify the workflow

- Exercise the change through its normal entry point. Choose cases that could actually regress, such as retrying a failed save, reopening a saved design, reviewing an older order, or checking which details are visible through a public QR link.
- For interface changes, check the affected desktop and mobile layouts and keyboard path. For shared output changes, check a representative print proof, QR code, or email alongside the screen.
- Run focused checks while iterating. Run `npm test` and `npm run build` separately before reporting code changes complete. Use the relevant browser checks in `package.json` and `.github/workflows/owner-lists.yml` for the affected flow. Repair failing tests against the intended behavior and retain meaningful assertions.
- Report the user-visible result, what was verified, and anything still unverified. State separately whether a change was implemented, merged, or deployed when that distinction matters.

## Required change workflow

- Check for existing AGENTS.md instructions before editing.
- Preserve version history in smerkley2001/NotAI. Make each logical change a focused commit on a feature/fix/docs branch and open a pull request with behavior, checks, and rollback notes.
- Do not force-push shared history or replace history with git reset. Revert deployed changes with new git revert commits so history remains intact.
- Review and verify changes before production deployment. A request to prepare changes does not itself require merging to main.
- Keep baseline/2026-10-02 at fda6c1d55d63aeeea6989e42d5f44587185e695c as the initial preserved checkpoint.
- At releases record the exact commit, Vercel deployment, validation, and any database migrations. Use release tags where supported.
- Keep Supabase migration SQL in `supabase/migrations`. Prefer additive, backward-compatible changes that preserve production data. Never reset the database to deploy a schema change.
- Application rollback does not undo database migrations, payments, or fulfilled orders. Coordinate compatibility before reverting code and back up before any destructive data migration.
- Use Vercel preview deployments for review. Use test-mode payment credentials and a separate test database for writes in previews. Do not let previews fulfill production orders.
- Check the active entry points before editing similarly named files such as `index.html`, `Index.html`, and `index-3.html`, or `api/generate-preview.js` and `Api/generate-preview.js`. Check links and dependencies before removing older variants. Treat `NotAI-vercel-starter.zip` as a historical archive.
- When changing AI previews, verify model support in the provider’s current documentation. Check access controls and cost limits. Make sure a design change clears stale previews. Verify print artwork independently of the browser preview.

## Rollback

For an application incident, restore a known-good Vercel production deployment if authorized and supported, then revert the offending merged commit(s) through a pull request. Vercel promotion alone leaves GitHub unchanged, so reconcile the code afterward. Retest the public page, API, and any affected order/webhook flows. Retain payment and order records and assess database compatibility separately.

## Historical baseline

The [October 2, 2026 project snapshot](https://github.com/smerkley2001/NotAI/blob/3fbdc4123c39c4cb8e0c6098eed7d133dc4c5ec2/AGENTS.md#code-map-inspected-2026-10-02) records the original code map, deployment, findings, proposed milestones, and checks. Verify present behavior against the current source and tests before acting on those observations.
