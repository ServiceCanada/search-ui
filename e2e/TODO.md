# Playwright e2e: remaining work

Tracks test coverage still needed, tooling improvements, and known issues the tests have uncovered. See [README.md](README.md) for how to write and run tests, and for which spec covers which test page.

Page names refer to files in `tests/`. Source references are to `src/connector.js` unless noted.

## Coverage gaps

Identified test coverage gaps, with no test yet. Each one was checked on 2026-11-25 against the Search API (non-production 1) and the test pages. "Real API" and "Real data" notes say what the check found. "UI only" means the behavior does not depend on API data.

### Search features

- [ ] Did you mean in English. Real API: ordinary typos return corrections (`canda` → `canada`, `pasport` → `passport`), and the page shows "Did you mean canada ?" in English and French. Mock the real response shape, `queryCorrection: { corrections: [{ correctedQuery, wordCorrections }] }`. The French test in `i18n/french-pages.spec.js` mocks a simplified shape that also works, so switch it to the real one.
- [ ] `automaticallyCorrectQuery: true`. Real API: with `automaticallyCorrect: "whenNoResults"`, `passsport` goes from 0 to 12,608 results, and the response carries `originalQuery`, `correctedQuery` and `correctedQueryTrigger`. No test page sets the option, so the test has to set it, for example by rewriting `data-gc-search` as the French no-token test does for the token.
- [ ] `?sort=ascending` and `?sort=descending` register a date sort criterion. Real API: `budget.html` links to `?allq=Taxes&sort=descending`, which sends `sortCriteria: "date descending"` and returns normal dates. On a broad query such as `canada`, the sorted lists start with placeholder dates: 874 pages dated 1969-12-31 or 1970-01-02, and 72 dated 9998-12-31. The page shows them as "Dec 31, 1969" and "Dec 31, 9998".
- [ ] URL filter parameters (parametrize). `fqupdate`, `dmn` and `fqocct` are covered for one value each in `advanced-search/advanced-search.spec.js`. Still to cover: `filetype`, `year` (valid, out of range), `site`, `startdate`, `enddate`, `declaredtype`, `dprtmnt`, `elctn_cat`, and the other `fqupdate` values. Real API: every expression the connector builds is accepted and returns results, for example all 13 `elctn_cat` categories and 97,961 `declaredtype` news releases. `filetype` values `ps`, `rtf` and `xls` match nothing in the index, and no test page has a `site` control (real values include `can_gaz_part_1_`, 5,254 pages). The tests check the `aq` sent, as the advanced search spec does, so index contents do not matter.

### Paging

- [ ] `hidden-xs/sm/md` pager classes at different viewport widths. UI only.
- [ ] Pager prev/next `disabled` on the first and last page. Real API: result sets that fit one page are common (`pasport` returns 1 result and `benifits` returns 8). The pager still shows `Previous`, `1` and `Next`, with both buttons disabled. The last page of a multi-page result set also needs a test.
- [ ] Pager clears and returns after an empty submit (`pagerManuallyCleared`). UI only.

### Browser history state

- [ ] Browser back and forward restores the search box and results (`hashchange`). UI only.
- [ ] `enableHistoryPush: false` leaves the URL unchanged. `sra-en`, `sra-fr`, `newsadv-en`, `newsadv-fr` and `template` set it.
- [ ] Advanced search pager (page numbers, Previous and Next) updates `firstResult` through `replaceState` (`updatePagerUrlParam`). UI only.

### Query suggestions

- [ ] Escape closes the list. Tab is already covered in `suggestions/query-suggestions.spec.js` and `suggestions/top-right.spec.js`. UI only.
- [ ] Mouse hover sets `aria-selected`. UI only.
- [ ] `minimumCharsForSuggestions` of 2 on the in-page `qs-en.html`. The top-right pages (1 and 3 characters) and the default in-page (3) are covered. `searchBoxQuery` is covered in `search/error-states.spec.js`.

### Result rendering

- [ ] Several authors render one `<li>` each. Real data: `author` is an array in all 3,510 results sampled, with 2 to 4 values in 5 of them (for example a COVID-19 publication with four departments). The connector joins the values with `;` and splits them again. One-value arrays, the normal case, are covered by the fixture. No real value contains a `;`, so a string author with a `;` does not need its own test.
- [ ] Empty date renders no `<time>` value. Real data: 872 pages carry a placeholder date of 1970-01-02T00:00Z (`86400000`), not `0`. In a Canadian time zone `isEmptyDate()` reads it as Jan 1 1970 and the page shows no date. In UTC the same page shows "Jan 2, 1970". Use `date: 86400000` and a Canadian time zone in the test.
- [ ] `description` and `disp_declared_type` template variables. Real data: `description` is on 82% of results and `disp_declared_type` on 60%, so the missing case is common. `newsadv-en` and `newsadv-fr` use both.
- [ ] Encoded characters in result links (`%2F` and `%2C`). Real data: 107 of 1,555 Elections Canada results (about 7%) have `%2F` in the URL (for example `dir=ar%2Frep16`), and 22,312 pages in the index have `%2C`. The connector encodes them twice (`%252F`) and then undoes it. Checked with mocked results: the link keeps `%2F` and the visible URL shows `/`.
- [ ] Template overrides: `sr-did-you-mean` and `sr-pager-*`. `template.html` overrides them.

### Analytics

- [ ] Touch events on a result link (`ontouchstart` starts a delayed select, `ontouchend` cancels it). UI only, and needs a touch-enabled browser context.
- [ ] Actions history older than 7 days is trimmed, not cleared. Checked on the real page: with entries 1, 10 and 30 days old in `localStorage`, the search request and `localStorage` kept only the recent entry and the new query. No test covers it (`search/basic-search.spec.js` only checks the visitor ID).

## Nice-to-haves

Lower priority cases that are unlikely in practice, or that only happen when someone deliberately tries to break the page.

### Search features

- [ ] Smoke tests for the other test pages: `budget`, `gazette`, `election`, `newsadv-en` and `newsadv-fr`. The URL filter item above covers their filters. These tests would only check that each page loads and returns results. All the filters they use return results from the real index.
- [ ] `numberOfPages` configuration. No test page sets it, and every pager test uses the default of 9.

### Result rendering

- [ ] `sr-qs-hint` template override. No test page overrides it.

### Security

- [ ] `javascript:` hrefs are stripped by `filterProtocol`. Every URL in the 3,510 results sampled starts with `http` or `https`, so this needs a malicious result in the index.

### Mobile and responsive

- [ ] Query suggestions on a mobile viewport, including tapping a suggestion. Only the top-right list has a mobile layout rule (`@media (max-width: 767px)` in `connector.css`), covered by `SR-625 TR-01` in `suggestions/top-right.spec.js`. The `input` event handling that mobile keyboards rely on is covered by `suggestions/input-events.spec.js`.

## Future additions

New, planned, or WIP features.

- [ ] Smart snippets - Tests for both for the primary (top) and secondary SS sections
- [ ] Facets - Tests for the different types of facets (regular and date), as well as facet settings
- [ ] CRGA

## Test tooling

Improvements to the testing setup, tooling, and/or helpers.

### Optional future improvements

- [ ] **Tags.** Label tests with `@fr` and `@defect` (the `test.fail()` tests), and `@live` for the one test that needs the live search API (`contextual-search`, "results are scoped"), for example `test('...', { tag: '@fr' }, ...)`. Then `npx playwright test --grep @fr` runs the French tests, `--grep @defect` lists the open defects, `--grep-invert @live` skips the live test, and the HTML report can filter by tag. Low cost, and it does not change the default run. See [Annotations](https://playwright.dev/docs/test-annotations).
- [ ] **Projects.** Named configurations in `playwright.config.js`. See [Projects](https://playwright.dev/docs/test-projects). Candidates:
  - A `live` project with its own retries, only if more tests that need the live API are added (today there is one);
  - Firefox and WebKit, once the Chromium suite is stable (the connector has Firefox-specific arrow-key code, `isFirefox` and `waitForkeyUp`, that Chromium does not run). Note that each extra browser needs to be installed and multiplies how long each test run takes.
  - A mobile viewport, for the pager's `hidden-xs/sm/md` classes and the 767px suggestion list breakpoint.
- [ ] Accessibility scans with `@axe-core/playwright` (results, QS open, no results, error).
- [ ] A `SearchPage` helper in `support/` for repeated locators such as the pager buttons and the query summary, only if the repetition grows.

## Issues found by the tests

Each is covered by a `test.fail()` test. When the defect is fixed, that test will fail. Remove the wrapper to enable the test.

### `security/input-sanitization.spec.js`

- [ ] `stripHtml()` HTML-escapes `<` and `>` (PR #74). `5 < 6` sends `5 &lt; 6` to the search API and shows `&lt;` in the query summary. Before #74, `sanitizeQuery()` dropped everything after the `<`.
- [ ] `buildCleanQueryString()` does not re-encode values. `?q=R%26D` and `#q=R%26D` send `q: "R"`. `?q=100%25` throws `URI malformed` and sends no search. This predates #74.

### `search/error-states.spec.js`

- [ ] An error response that is not a JSON error body leaves the page blank: no message, no results section, no focus move. Seen with a plain-text 503, an HTML 502 and a 200 with an invalid JSON body. JSON errors (401, 500, 503) and network failures work.
- [ ] After a successful search, a failed one leaves the old pager on screen. The pager is only cleared when a search reports zero pages.

### `i18n/french-pages.spec.js`

- [ ] `<html lang="fr-CA">` sends the French locale and uses French number formatting, but shows the English default templates. The locale check uses `startsWith("fr")`, and the templates compare `lang === "fr"`.
- [ ] In time zones east of UTC (tested with `Pacific/Auckland`), `<time datetime>` is one day earlier than the displayed date. The Canadian time zones are not affected.
