import { test, expect, searchFixture, mockSearch, json } from '../support/fixtures.js';

// Description: when search cannot run, the connector shows the `sr-error` template in the query summary
// area and moves focus to its H2. This happens when:
//   - the page has no access token (nothing is initialized and no request is sent); or
//   - the search API call fails (the Headless engine reports an error state).
// A page can replace the default message with its own `sr-error` and `sr-nores` templates.
//
// The search API is mocked throughout, so failures are reproducible and nothing depends on the live index.
// Tests wrapped in `test.fail()` document known defects: they pass while the defect exists and will start
// failing once it is fixed, at which point the `test.fail()` wrapper should be removed.

const ERROR_HEADING = 'The Canada.ca Search is currently experiencing issues';
const ERROR_TEXT = 'A resolution for the restoration is presently being worked';

// Route handlers for `mockSearch()`: an error response with the given status, or a successful response.
const respondWithStatus = (status, body = { message: 'error' }) => json(body, status);
const respondWithResults = (results = searchFixture) => json(results);

test.describe('Error states', () => {
  test.describe('No access token (no-token.html)', () => {

    // Collects the requests the page sends to the search platform.
    function trackCoveoRequests(page) {
      const requests = [];
      page.on('request', req => {
        if (/coveo\.com|\/rest\/(search|v15)/.test(req.url())) requests.push(req.url());
      });
      return requests;
    }

    test('the page shows the error message and moves focus to its heading', async ({ page }) => {
      await page.goto('/tests/no-token.html');

      const heading = page.locator('#wb-land #query-summary h2');
      await expect(heading).toHaveText(ERROR_HEADING);
      await expect(heading).toBeFocused();
      await expect(page.locator('#query-summary')).toContainText(ERROR_TEXT);
      await expect(page.locator('#query-summary .alert-warning')).toBeVisible();
    });

    test('no results or pager are shown', async ({ page }) => {
      await page.goto('/tests/no-token.html');
      await expect(page.locator('#query-summary h2')).toBeVisible();

      await expect(page.locator('#result-list section')).toHaveCount(0);
      await expect(page.locator('#pager li')).toHaveCount(0);
    });

    test('no request is sent to the search platform on load', async ({ page }) => {
      const requests = trackCoveoRequests(page);

      await page.goto('/tests/no-token.html');
      await expect(page.locator('#query-summary h2')).toBeVisible();
      await page.waitForLoadState('networkidle');

      expect(requests).toEqual([]);
    });

    test('a query in the URL hash still shows the error and sends no request', async ({ page }) => {
      const requests = trackCoveoRequests(page);

      await page.goto('/tests/no-token.html#q=canada');
      await expect(page.locator('#query-summary h2')).toHaveText(ERROR_HEADING);
      await page.waitForLoadState('networkidle');

      expect(requests).toEqual([]);
    });

    test('typing in the search box does not request suggestions', async ({ page }) => {
      const requests = trackCoveoRequests(page);

      await page.goto('/tests/no-token.html');
      await page.locator('#sch-inp-ac').focus();
      await page.keyboard.type('canada');
      await page.waitForLoadState('networkidle');

      expect(requests).toEqual([]);
    });

    test('submitting the form reloads the page with the query and still shows the error', async ({ page }) => {
      // Without a token the connector does not take over the form, so the browser submits it normally (GET).
      await page.goto('/tests/no-token.html');
      await page.locator('#sch-inp-ac').fill('canada');

      await Promise.all([
        page.waitForURL(/\/tests\/no-token\.html\?q=canada/),
        page.keyboard.press('Enter'),
      ]);

      await expect(page.locator('#query-summary h2')).toHaveText(ERROR_HEADING);
      await expect(page.locator('#result-list section')).toHaveCount(0);
    });
  });

  test.describe('Search API failures (srb-en.html)', () => {

    // Failures the connector reports with its error message.
    const failures = [
      { name: 'an unauthorized response (401)', handler: respondWithStatus(401, { message: 'Invalid token', errorCode: 'INVALID_TOKEN' }) },
      { name: 'a server error (500)', handler: respondWithStatus(500, { message: 'boom' }) },
      { name: 'a service unavailable response (503) with a JSON body', handler: respondWithStatus(503, { message: 'unavailable' }) },
      { name: 'a network failure', handler: route => route.abort('failed') },
    ];

    for (const { name, handler } of failures) {

      test(`${name} on load shows the error message and moves focus to its heading`, async ({ page }) => {
        await mockSearch(page, handler);
        await page.goto('/tests/srb-en.html#q=canada');

        const heading = page.locator('#wb-land #query-summary h2');
        await expect(heading).toHaveText(ERROR_HEADING);
        await expect(heading).toBeFocused();
        await expect(page.locator('#result-list section')).toHaveCount(0);
      });
    }

    test('a failed search submitted from the search box shows the error message', async ({ page }) => {
      await mockSearch(page, respondWithStatus(500));
      await page.goto('/tests/srb-en.html');

      await page.locator('#sch-inp-ac').focus();
      await page.keyboard.type('canada');
      await page.keyboard.press('Enter');

      const heading = page.locator('#query-summary h2');
      await expect(heading).toHaveText(ERROR_HEADING);
      await expect(heading).toBeFocused();
    });

    test('a search that works after a failed one replaces the error with results', async ({ page }) => {
      let shouldFail = true;
      await mockSearch(page, route => shouldFail ? respondWithStatus(500)(route) : respondWithResults()(route));

      await page.goto('/tests/srb-en.html#q=canada');
      await expect(page.locator('#query-summary h2')).toHaveText(ERROR_HEADING);

      // The service recovers; the next search shows results and no error.
      shouldFail = false;
      await page.locator('#sch-inp-ac').fill('benefits');
      await page.keyboard.press('Enter');

      const summary = page.locator('#query-summary h2');
      await expect(summary).toContainText('search results for');
      await expect(summary).toContainText('benefits');
      await expect(summary).toBeFocused();
      await expect(page.locator('#result-list section')).toHaveCount(searchFixture.results.length);
      await expect(page.locator('#query-summary')).not.toContainText(ERROR_TEXT);
    });

    test('a failed search after successful results replaces the summary and clears the result list', async ({ page }) => {
      let shouldFail = false;
      await mockSearch(page, route => shouldFail ? respondWithStatus(500)(route) : respondWithResults()(route));

      await page.goto('/tests/srb-en.html#q=canada');
      await expect(page.locator('#result-list section')).toHaveCount(searchFixture.results.length);

      shouldFail = true;
      await page.locator('#sch-inp-ac').fill('passport');
      await page.keyboard.press('Enter');

      await expect(page.locator('#query-summary h2')).toHaveText(ERROR_HEADING);
      await expect(page.locator('#result-list section')).toHaveCount(0);
    });

    test.describe('Known defects', () => {

      // The pager is only cleared when a search reports zero pages. An error leaves the previous query's pager on
      // screen, with buttons that no longer match anything.
      test('a failed search after successful results removes the old pager', async ({ page }) => {
        test.fail(true, 'the pager from the previous successful search stays visible after an error');

        let shouldFail = false;
        await mockSearch(page, route => shouldFail ? respondWithStatus(500)(route) : respondWithResults()(route));

        await page.goto('/tests/srb-en.html#q=canada');
        await expect(page.locator('#pager button.page-button:not(.paginate-prev):not(.paginate-next)').first()).toBeVisible();

        shouldFail = true;
        await page.locator('#sch-inp-ac').fill('passport');
        await page.keyboard.press('Enter');
        await expect(page.locator('#query-summary h2')).toHaveText(ERROR_HEADING);

        await expect(page.locator('#pager button')).toHaveCount(0);
      });

      // The connector only recognizes error responses that the search library can parse as a JSON error body. 
      // Responses that come from a gateway or proxy (HTML or plain text) or a 200 with a broken body leave 
      // the page blank: no message, no results section and no focus move.
      const unreadable = [
        { name: 'a plain text 503', handler: route => route.fulfill({ status: 503, contentType: 'text/plain', body: 'Service Unavailable' }) },
        { name: 'an HTML 502 from a gateway', handler: route => route.fulfill({ status: 502, contentType: 'text/html', body: '<html><body>Bad gateway</body></html>' }) },
        { name: 'a 200 response with an invalid JSON body', handler: route => route.fulfill({ status: 200, contentType: 'application/json', body: '{not json' }) },
      ];

      for (const { name, handler } of unreadable) {
        test(`${name} shows the error message`, async ({ page }) => {
          test.fail(true, 'no error message is shown when the response body is not a JSON error');

          await mockSearch(page, handler);
          await page.goto('/tests/srb-en.html#q=canada');

          await expect(page.locator('#query-summary h2')).toHaveText(ERROR_HEADING);
        });
      }
    });
  });

  test.describe('Custom templates (template.html)', () => {

    // template.html replaces `sr-error` and `sr-nores`, and uses the search box #othersrch (searchBoxQuery).
    const CUSTOM_ERROR_HEADING = 'The Search encountered an error';
    const CUSTOM_NO_RESULTS_HEADING = 'No results found';

    test('a failed search shows the page\'s own sr-error template', async ({ page }) => {
      await mockSearch(page, respondWithStatus(500));
      await page.goto('/tests/template.html#q=canada');

      const heading = page.locator('#wb-land #query-summary h2');
      await expect(heading).toHaveText(CUSTOM_ERROR_HEADING);
      await expect(heading).toBeFocused();
      await expect(page.locator('#query-summary .alert-danger')).toBeVisible();

      // Nothing from the default template is shown.
      await expect(page.locator('#query-summary')).not.toContainText(ERROR_HEADING);
    });

    test('a search without results shows the page\'s own sr-nores template', async ({ page }) => {
      await mockSearch(page, respondWithResults({
        ...searchFixture,
        results: [],
        totalCount: 0,
        totalCountFiltered: 0,
      }));
      await page.goto('/tests/template.html#q=canada');

      const heading = page.locator('#wb-land #query-summary h2');
      await expect(heading).toHaveText(CUSTOM_NO_RESULTS_HEADING);
      await expect(heading).toBeFocused();

      // Nothing from the default template is shown.
      await expect(page.locator('#query-summary')).not.toContainText('No pages were found');
    });

    test('the configured search box (searchBoxQuery) submits a search', async ({ page }) => {
      await mockSearch(page, respondWithResults());
      await page.goto('/tests/template.html');

      const [searchRequest] = await Promise.all([
        page.waitForRequest(req => req.url().includes('/rest/search') && req.method() === 'POST' &&
          req.postData()?.includes('numberOfResults')),
        page.locator('#othersrch').fill('benefits').then(() => page.keyboard.press('Enter')),
      ]);

      expect(JSON.parse(searchRequest.postData()).q).toBe('benefits');
      await expect(page.locator('#result-list section')).toHaveCount(searchFixture.results.length);
    });
  });
});
