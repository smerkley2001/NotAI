# Not AI, Just I.

Website for **Not AI, Just I.**

Hosted on Vercel. The public brand domain will be `notaijusti.com`.

Current version includes the interactive shirt customizer.

## Printful connection

Store the private `PRINTFUL_TOKEN` as a Vercel Secret for Production only, and set
`PRINTFUL_STORE_ID` to the intended Not AI store. Use a single-store token with
Orders and Webhooks permissions. Keep the credential out of source files,
browser bundles, previews, and build output. Renew it before its expiration.

Run `npm run verify:printful` in the configured server environment to verify
authentication and the intended store. The check only reads store metadata; it
does not submit or confirm orders and never prints the credential. It is an
explicit setup check, separate from the normal build.

For a one-time verification in Vercel, set `PRINTFUL_VERIFY_ON_BUILD=true` for
Production and redeploy. Check the build log for the verified store, then remove
that flag so ordinary deployments do not depend on Printful's availability.

The connection alone does not open sales or send shirts to production. Completing
Printful fulfillment still requires the garment variant/placement mapping and
the paid-order/draft-order/tracking workflow. Archived print files are described below.
## Archived order print files

After a verified Stripe payment, the payment transaction queues an `order_print_jobs` row. The webhook waits for front/back generation before acknowledging the event. A rendering or storage failure returns 5xx so Stripe can retry; payment processing remains idempotent. If retries are exhausted, an owner can use **Fulfillment desk → Download saved print files** to resume preparation. A two-minute database lease excludes duplicate workers and permits recovery after an interrupted function.

Each ordered item uses its immutable personalization snapshot, not the customer's latest saved revision. Every physical shirt keeps its original QR token and receives a unique back. The private `order-print-files` Storage bucket holds transparent 3000 × 3600 PNGs with 300 DPI and sRGB metadata, plus outlined SVG masters. The 10 × 12 inch canvas includes transparent margins; it is not a complete Printful placement configuration. Verify the selected variant's print area, positioning and physical sample before production. The QR is black on an opaque white panel with four modules of quiet zone.

Previews and print files share outlined lettering: Modern/Arimo, Classic/Tinos, Tech mono/Cousine, Friendly/Lato, Clean/Open Sans. Font packages are pinned and their licenses are copied to `/assets/font-licenses/`. `scripts/prepare-print-fonts.mjs` generates the shared font data during build/test. Unsupported characters or controls are rejected before checkout, rather than being silently omitted from a paid shirt. Saved designs can still retain those characters for editing.

`order_print_files` is an immutable manifest: shirt ID, side, format, content-addressed storage path, checksum, bytes, resolution and renderer version. The complete manifest and ready state are committed together. Retries accept only byte-identical existing objects and never overwrite archived files. Downloads verify the stored checksums. Customers and anonymous users cannot access the tables, bucket, or owner endpoint. Refunds/cancellation stop generation and fulfillment access; archived files are retained as order records. Incomplete uploads remain private and are reused by retries.

Deployment requires migration `20261202043950_order_print_files.sql` and the production-only `SUPABASE_SERVICE_ROLE_KEY` already required by checkout. Stripe still needs its own webhook secret and payment setup before live orders. No Printful order is created or confirmed by this feature. Previews retain the existing isolated-test-database/payment-key restrictions.

Validation: `npm test`, `npm run test:print-db` (isolated PostgreSQL/PGlite; never hosted data), `npm run build`, and the customer/editor browser checks. Keep the original renderer available for unfinished jobs when introducing a new renderer version. Already-ready jobs are downloaded from storage without regeneration. Roll back application code by reverting the release commit; retain the additive schema, queued jobs, archived assets, and original payment history.
