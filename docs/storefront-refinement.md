# Storefront refinement
## Customer experience
- Retains the released static garment photography and all exact front/back artwork rendering. Adds shared display-only front/back mockups to the expanded mobile editor, review dialog, proof and checkout.
- Mobile editor has a compact sticky live preview, expandable with native dialog and front/back controls. Changes do not alter the design or scroll the user away from the editor. Three-stage navigation separates personal artwork, garment fit, and review. Save and sharing remain explicit, and the existing proof route remains authoritative.
- Uses actual production font outline samples with native radio controls. Colors and symbols have named accessible selections and larger touch targets. Unavailable shirt colors remain disabled; saved/custom occasion symbols remain supported.
- Groups optional AI imagery/try-on controls, provides a visible Human Network explanation, and retains the existing sample scan, consent and AI safeguards.
- Published collections are curated from existing occasion settings; featured ordering is date-aware; Everyday Originals stays accessible. No new collection is automatically published.
- Checkout displays chosen garment mockups, separately available exact print proofs, style/size/quantity, item cost, configured shipping and subtotal before tax/credit. The server remains authoritative and Stripe finalizes tax/credits. Gift, replacement, stock failures, referral binding, proof confirmation and idempotent checkout payload are retained. No card payment is made by regression tests.
- Shopping guidance displays the existing configured fulfillment note and customer-facing support reply address when valid. No invented return or delivery promises; a formal return policy and garment-specific verified photos require merchant content.
- Consistent customer-facing surfaces, buttons, headings, card spacing, responsive layouts, status and empty states. Owner workflows and permissions stay intact.

## Verification
Run npm test and npm run build separately, and the workflow browser tests including storefront, wording, editor, garments, occasions, onboarding, customer and owner. Browser checks use mocked accounts/catalog/payment endpoints. Verify Android/iOS manually before broad advertising. No database migration or new dependencies; only a backwards-compatible optional support_email field on the existing read-only shop-status response. Roll back by reverting the PR.
