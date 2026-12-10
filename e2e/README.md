# Playwright end-to-end tests

This folder contains automated browser tests for the Canada.ca Search UI.

## File structure

Specs are grouped by what they test (the behavior), not by the page in `tests/` they load. The pages in `tests/` are demo pages that set configurations for `src/connector.js` and `src/suggestions.js`, and one behavior is often tested on several pages.

```text
e2e/
  search/              basic-search, result-templates, error-states
  suggestions/         query-suggestions, input-events, top-right, disabled
  advanced-search/     advanced-search
  contextual-search/   contextual-search
  analytics/           search-events
  security/            input-sanitization
  i18n/                french-pages
  support/             fixtures.js (shared test setup)
  fixtures/            test data (mocked search response)
```

Put a new spec in the folder for the feature it tests. Add a folder when a feature has none. Playwright will automatically pick them up.

### Which spec covers which test page

| Test page (`tests/`) | Spec |
|---|---|
| `srb-en` | `search/basic-search`, `search/result-templates`, `search/error-states`, `security/input-sanitization`, `suggestions/query-suggestions`, `suggestions/input-events` |
| `qs-en` | `suggestions/query-suggestions` |
| `no-qs-en` | `suggestions/disabled` |
| `qs-en-topright`, `qs-en-topright-custom` | `suggestions/top-right` |
| `sra-en` | `advanced-search/advanced-search` |
| `src-en` | `contextual-search/contextual-search` |
| `analytics` | `analytics/search-events` |
| `no-token`, `template` | `search/error-states` |
| `srb-fr`, `src-fr`, `sra-fr`, `qs-fr`, `no-qs-fr`, `qs-fr-topright`, `qs-fr-topright-custom` | `i18n/french-pages` |
| `budget`, `election`, `gazette`, `newsadv-en`, `newsadv-fr` | none yet (see [TODO.md](TODO.md)) |

Keep this table up to date when a spec starts using another page. It also shows which pages have no coverage.

If repeated setup starts to add a lot of noise, add it to `support/fixtures.js`, or add a small helper file under `e2e/support/`. 

### Shared setup: `support/fixtures.js`

Import `test` and `expect` from `support/fixtures.js` instead of `@playwright/test`. From a spec in a feature folder, the path is `../support/fixtures.js`:

```js
import { test, expect, mockSearch, json } from '../support/fixtures.js';
```

- `test` is Playwright's `test` with one change: the `page` comes with the Coveo analytics and query suggestion endpoints already mocked. A spec cannot reach those live services by accident, and a spec that needs a different answer mocks them itself. 
- `expect` is Playwright's.
- `searchFixture` is the mocked search response in `fixtures/result-template-results.json`. `cloneFixture()` returns a copy that a test can change.
- `mockSearch(page, handler)` answers search requests (the fixture by default). Search requests are **not** mocked unless a spec calls this, so call it in `beforeEach` for any test that submits a search. `json(body, status)` builds a handler, for example `json({ message: 'error' }, 500)`, and a handler can also choose the response from `route.request().postDataJSON()`.
- `mockQuerySuggest(page, source)` replaces the default suggestions. `source` is a response body, or a function that takes the request (`{ q, count }`) and returns one. The default, `suggestionsFor()`, answers from `suggestionCatalog` and returns at most the `count` that the page asks for, like the real service. A query that nothing in the catalog contains (such as `zzzzzz`) gets no suggestions.
- `mockAnalytics(page)` is only needed to register the analytics mock again after a spec's own routes.
- `isSearchRequest(request)` and `trackSearchRequests(page)` pick out the search requests that carry a query.

No test uses a live service. Search, query suggestion and analytics requests are all mocked, so the suite runs offline and does not depend on the live index or on a valid search token. Whether the search platform scopes results to a contextual search section is not covered, because that is decided by the platform and a mocked response cannot check it.

See [Fixtures](https://playwright.dev/docs/test-fixtures) in the Playwright docs.

### Mock response data: `fixtures/`

Not to be confused with the Playwright fixtures above, `fixtures/` holds the JSON that mocked requests return. Today it has one file, `result-template-results.json`, a copy of a real search response (10 results, `totalCount` 193654). It is exported from `support/fixtures.js` as `searchFixture`, and `mockSearch()` returns it by default.

The fixture is frozen on purpose. Do not update it because the live index changed, since that is the drift mocking avoids. Several specs also depend on its contents:

- `search/result-templates` reads `results[0]`, `[1]`, `[2]` and `[4]`, which have breadcrumbs (`displaynavlabel`) with one segment, two segments, more than two, and none.
- `analytics/search-events` reads `results[0]` to `results[2]` and `totalCountFiltered`.
- `i18n/french-pages` expects the summary "193 653 résultats de recherche" and a first result dated 2026-06-12.
- Several specs expect enough results to page through.

#### When to update an existing fixture

Update `result-template-results.json` when the shape of a real response changes in a way the code reads, for example:

- a field that `src/connector.js` or a result template uses is added, renamed or removed;
- a template starts to read a field that the fixture does not have.

Then run the whole suite (`npm test`), because any spec that reads the fixture can break. Keep the order of the results, and update the values that specs hard-code, such as the count and the date in `i18n/french-pages`.

Do not edit the fixture for one test that needs different data. Change a copy inside the test instead:

```js
const fixture = cloneFixture();
fixture.results[0].raw.author = 'A very long author name';
await mockSearch(page, json(fixture));
```

For small variations such as no results, use a spread like `{ ...searchFixture, results: [], totalCount: 0, totalCountFiltered: 0 }`.

#### When to add a new fixture file

Add a file to `fixtures/` when a response differs from the existing one in a way that is too large to change inline, and more than one test needs it. Examples are a response with facets, a smart snippet answer (`questionAnswer`), or query corrections. A response that one spec needs can stay in that spec.

To add one:

1. In the browser, open a test page, run a search, and copy the response body of the `POST .../rest/search/v2` request from the Network tab. Copy only the response. The request headers contain your access token.
2. Save it in `fixtures/` with a name that says what it contains, such as `facets-results.json`. Remove anything you do not need, and check that the file has no tokens or personal information.
3. Import it in `support/fixtures.js` the way `searchFixture` is, and export it, so that specs import it from one place:

   ```js
   import facetsFixture from '../fixtures/facets-results.json' assert { type: 'json' };
   export { facetsFixture };
   ```

4. Add a line to this section about which specs use it.

Query suggestions do not use a JSON file. They come from `suggestionCatalog` in `support/fixtures.js`. Add words there when a test needs more suggestions, or pass your own list to `mockQuerySuggest()`.

## Writing tests

Add `.spec.js` files to the folder for the feature (see [File structure](#file-structure)). Playwright finds them automatically.

```js
import { test, expect } from '../support/fixtures.js';

test('shows the search form', async ({ page }) => {
	await page.goto('/tests/qs-en.html');

	await expect(page.getByLabel('Search Government of Canada websites')).toBeVisible();
	await expect(page.getByRole('button', { name: 'Search' })).toBeVisible();
});
```

Tips:

- Testing approach:
  - Avoid broad tests that cover many behaviours at once. Limit each test to one user behaviour. 
  - Label tests to describe the expected behaviour
  - Avoid tests that rely on knowledge of `src/connector.js` internals, like private functions. 
- Test setup
  - Avoid tests that depend on another test running first
  - It's okay to repeat small setup in each test, if it makes the test clearer
  - Use `test.beforeEach` to reset the page state between tests.
- Selecting and testing page elements:
  - Use the `getByRole`, `getByLabel`, `getByText`, and `getByPlaceholder` "locators" when possible, rather than fragile or lengthy CSS selectors. 
  - Use web-first assertions such as `await expect(locator).toBeVisible()`.
- Network requests
  - Use mocked responses when possible. This ensures tests run quickly, consistently, and makes it easier to test edge cases.


## Getting started

### Install dependencies:

```bash
npm install
npx playwright install chromium
```

### Start environment

The README at the repo root explains how to start the Docker-based local environment, using a valid search token.

The Playwright config expects:

```text
http://localhost:4000
```

## Running tests

Most tests can be run via `npm`:

Run all tests, silently:

```bash
npm test
```

Run the interactive Playwright UI:

```bash
npm run test:ui
```

Open the last HTML report:

```bash
npm run test:report
```

Run one file:

```bash
npx playwright test e2e/search/basic-search.spec.js
```

Run one folder:

```bash
npx playwright test e2e/suggestions
```

Run one test by title:

```bash
npx playwright test -g "renders the search form"
```

## Configuration

The Playwright config lives at `playwright.config.js`.

Current defaults:

- tests are read from `e2e/`
- the base URL is `http://localhost:4000`
- tests are run in Chromium/Playwright UI
- generated artifacts such as `playwright-report/` have been excluded from version control and the Jekyll build process

Optional configuration improvements:

- add Firefox and WebKit projects once the Chromium suite is stable;

## Debugging test failures

Use the Playwright UI while writing, debugging, or to review actual browser results:

```bash
npm run test:ui
```

Use trace mode when a failure needs a step-by-step replay:

```bash
npx playwright test --trace on
npm run test:report
```

The trace viewer is useful for failures because it shows the DOM, console, network requests, actions, and assertions around the failure.

## References

- [Playwright best practices](https://playwright.dev/docs/best-practices)
- [Playwright configuration](https://playwright.dev/docs/test-configuration)
- [Playwright continuous integration](https://playwright.dev/docs/ci)
