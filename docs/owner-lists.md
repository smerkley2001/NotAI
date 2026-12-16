# Owner list behavior

Products, orders, fulfillment, occasions, financial orders, cost entries, and owner access use the same 25-result pages with Previous, Page, Go and Next controls. Counts describe the displayed range; page controls are hidden when one page is enough.

Dropdowns and committed date changes apply immediately. Text searches wait 250 ms after typing. Filters reset the affected lists to page one, without moving focus from the active input. Reset filters restores the page's normal starting view: all catalog items/occasions, current owners, the last 30 reporting days, or the fulfillment desk's paid/open queue.

Invalid date ranges show an inline explanation. Pending or failed reads make the old result controls unavailable; failed reads have a Retry button. Sequence checks prevent slower earlier requests from replacing newer results. Pagination moves focus to the result count; filtering does not scroll or steal focus.

Catalog, order, occasion and finance list state survives refresh through the page URL. Owner-access search terms are intentionally kept out of the URL. Financial order and entry pages are independent; changing the reporting period resets both. Financial totals remain totals for the entire reporting period, not just the current page.

The finance and owner-directory APIs retain the legacy 20-row/cursor read behavior for older clients. New clients request the 25-row functions; owner authorization is checked by both the API and database. No calculation, payment, fulfillment or access-mutation rules change.

Validation is in tests/owner-list-pagination.test.mjs and tests/owner-filters-browser.mjs, plus the existing owner, finance, access, occasion and garment browser suites. The GitHub Actions Owner list checks workflow runs the unit/database checks, build and mocked browser regressions without production credentials.

## Finding a purchase

Orders and Fulfillment accept a number such as `1234`, `#1234` or `Order #1234`. An exact lookup temporarily sets aside the queue filters and searches all authorized orders. Clear search or press Escape to return to the prior filters. Reset filters restores the page defaults. Today, Yesterday, Last 7 days and Last 30 days use Central calendar dates. Both endpoints are inclusive, with today counted in the 7- and 30-day ranges.

Open paid and partially refunded orders show elapsed time from the earliest confirmed payment. The display refreshes each minute. A check-status reminder appears after 24 hours awaiting production or 7 days since payment while in production or partially shipped. These are visual reminders only. Missing payment times have no age indicator.

Choosing a date shortcut keeps the range relative to the current Central day, including when a bookmark is reopened. Editing either date switches to a fixed range. The list checks for a new day every minute and when the tab becomes active. While looking up a single order, clearing the lookup restores the current range. Open fulfillment reviews and in-progress shipment entries defer the automatic refresh. Valid filters, order numbers and fulfillment links survive sign-in.
