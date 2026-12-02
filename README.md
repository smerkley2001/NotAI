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
Printful fulfillment still requires the garment variant mapping, final front and
per-shirt QR back print files, and the paid-order/draft-order/tracking workflow.
