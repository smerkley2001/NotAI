# Owner list behavior

Products, orders, fulfillment, occasions, financial orders, cost entries, and owner access use the same 25-result pages with Previous, Page, Go and Next controls. Counts describe the displayed range; page controls are hidden when one page is enough.

Dropdowns and committed date changes apply immediately. Text searches wait 250 ms after typing. Filters reset the affected lists to page one, without moving focus from the active input. Reset filters restores the page's normal starting view: all catalog items/occasions, current owners, the last 30 reporting days, or the fulfillment desk's paid/open queue.

Invalid date ranges show an inline explanation. Pending or failed reads make the old result controls unavailable; failed reads have a Retry button. Sequence checks prevent slower earlier requests from replacing newer results. Pagination moves focus to the result count; filtering does not scroll or steal focus.

Catalog, order, occasion and finance list state survives refresh through the page URL. Owner-access search terms are intentionally kept out of the URL. Financial order and entry pages are independent; changing the reporting period resets both. Financial totals remain totals for the entire reporting period, not just the current page.

The finance and owner-directory APIs retain the legacy 20-row/cursor read behavior for older clients. New clients request the 25-row functions; owner authorization is checked by both the API and database. No calculation, payment, fulfillment or access-mutation rules change.

Validation is in tests/owner-list-pagination.test.mjs and tests/owner-filters-browser.mjs, plus the existing owner, finance, access, occasion and garment browser suites. The GitHub Actions Owner list checks workflow runs the unit/database checks, build and mocked browser regressions without production credentials.
