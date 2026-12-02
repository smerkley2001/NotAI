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

## Owner-approved Printful orders

The storefront maps Black Bella+Canvas 3001 sizes XS through 2XL to catalog product 71. When the paid order's artwork is ready, the Fulfillment desk shows **Awaiting your approval**. **Review for Printful** displays each physical shirt's actual PNG proofs, its delivery address, the customer's payment and an itemized USD estimate. The estimate expires after 15 minutes. Closing the review leaves the order on hold.

**Approve and send to Printful** verifies the owner, the order and Stripe payment. It retrieves or creates one unconfirmed draft using the order UUID without hyphens as its unique external ID. Each physical shirt has quantity one and its own pair of files. The server checks the draft, then confirms it only within the approved cost. If Printful needs time to import a file, the approval stays with that draft for up to 48 hours. A status notification or refresh can finish the same draft after rechecking the artwork, payment, owner access, and spending limit. A higher price requires a new owner approval. Owners can also find the order in Printful using the displayed order number. The production-only provider client is unavailable to previews.

Set a random production-only sensitive `CRON_SECRET` (at least 24 characters). The Vercel tracking job registers the store callback and reconciles outstanding orders daily. Shipment and status notifications trigger an authenticated lookup at Printful. The callback and scheduled job can synchronize status and resume an existing, individually approved draft. Only the owner approval endpoint can create a draft. If another application owns the store callback, the job preserves it and continues scheduled reconciliation. **Refresh Printful status** retrieves current tracking on demand. Split shipments appear separately in the customer's order.

## Archived order print files

After a verified Stripe payment, the payment transaction queues an `order_print_jobs` row. The webhook waits for front/back generation before acknowledging the event. A rendering or storage failure returns 5xx so Stripe can retry; payment processing remains idempotent. If retries are exhausted, an owner can use **Fulfillment desk → Download saved print files** to resume preparation. A two-minute database lease excludes duplicate workers and permits recovery after an interrupted function.

Each ordered item uses its immutable personalization snapshot, not the customer's latest saved revision. Every physical shirt keeps its original QR token and receives a unique back. The private `order-print-files` Storage bucket holds transparent 3000 × 3600 PNGs with 300 DPI and sRGB metadata, plus outlined SVG masters. The 10 × 12 inch canvas includes transparent margins. Submission retrieves the garment’s current front and back print areas, keeps the physical size and centers each canvas horizontally at the top of its print area. The QR is black on an opaque white panel with four modules of quiet zone.

Previews and print files share outlined lettering: Modern/Arimo, Classic/Tinos, Tech mono/Cousine, Friendly/Lato, Clean/Open Sans. Font packages are pinned and their licenses are copied to `/assets/font-licenses/`. `scripts/prepare-print-fonts.mjs` generates the shared font data during build/test. Unsupported characters or controls are rejected before checkout, rather than being silently omitted from a paid shirt. Saved designs can still retain those characters for editing.

`order_print_files` is an immutable manifest: shirt ID, side, format, content-addressed storage path, checksum, bytes, resolution and renderer version. The complete manifest and ready state are committed together. Retries accept only byte-identical existing objects and never overwrite archived files. Downloads verify the stored checksums. Customers and anonymous users cannot access the tables, bucket, or owner endpoint. Refunds/cancellation stop generation and fulfillment access; archived files are retained as order records. Incomplete uploads remain private and are reused by retries.

Deployment requires migration `20261202043950_order_print_files.sql` and the production-only `SUPABASE_SERVICE_ROLE_KEY` already required by checkout. Stripe still needs its own webhook secret and payment setup before live orders. The payment webhook only prepares the print files. The owner releases each mapped order in the Fulfillment desk. Previews retain the existing isolated-test-database/payment-key restrictions.

Validation: `npm test`, `npm run test:print-db` (isolated PostgreSQL/PGlite; never hosted data), `npm run build`, and the customer/editor browser checks. Keep the original renderer available for unfinished jobs when introducing a new renderer version. Already-ready jobs are downloaded from storage without regeneration. Roll back application code by reverting the release commit; retain the additive schema, queued jobs, archived assets, and original payment history.
