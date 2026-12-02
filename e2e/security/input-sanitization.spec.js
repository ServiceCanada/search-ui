import { test, expect, mockSearch, isSearchRequest } from '../support/fixtures.js';

// Description: upstream PR #74 replaced the `stripHtml()` implementation (innerHTML + textContent) with
// `DOMPurify.sanitize(html, { ALLOWED_TAGS: [], ALLOWED_ATTR: [] })`. DOMPurify returns serialized HTML, 
// so characters such as "<" come back HTML-escaped ("&lt;") where the old code returned plain text.
// These tests check that:
//   1. text containing special characters reaches the search request and the query summary unchanged; and
//   2. markup typed or passed in the URL never turns into live DOM or script execution.
//
// The search response is mocked so the query summary renders deterministically, whatever the live index holds. 
// Assertions are on what the app controls: `q` in the outgoing request payload, the search box value, and 
// the query summary text.
//
// Tests wrapped in `test.fail()` document known defects. They pass while the defect exists and will start
// failing once it is fixed, at which point the `test.fail()` wrapper should be removed.

const PAGE_URL = '/tests/srb-en.html';

// Fails the test if the page opens an alert/confirm/prompt dialog; returns a function that reports whether one opened.
function trackDialogs(page) {
  let opened = false;
  page.on('dialog', async dialog => { opened = true; await dialog.dismiss(); });
  return () => opened;
}

// Asserts that no injected script ran and no injected element made it into the results area.
async function expectNoInjection(page) {
  const injected = await page.evaluate(() => ({
    flag: window.__xss === true,
    nodes: document.querySelectorAll(
      '#query-summary :is(img, svg, script, iframe), #query-summary a[href^="javascript:"], ' +
      '#did-you-mean :is(img, svg, script, iframe), #pager :is(img, svg, script, iframe)'
    ).length,
  }));

  expect(injected.flag, 'injected script must not run').toBe(false);
  expect(injected.nodes, 'no injected elements in the results area').toBe(0);
}

test.describe('SRB EN page — input sanitization', () => {
  test.beforeEach(async ({ page }) => {
    // Return the fixture for search requests only; query suggestion requests (also under /rest/search) go through.
    await mockSearch(page);
  });

  // Types the query into the search box, submits with Enter and returns the `q` sent to the search API.
  async function typeAndSubmit(page, query) {
    await page.goto(PAGE_URL);
    await page.locator('#sch-inp-ac').focus();
    await page.keyboard.type(query);

    const [searchRequest] = await Promise.all([
      page.waitForRequest(isSearchRequest),
      page.keyboard.press('Enter'),
    ]);
    return JSON.parse(searchRequest.postData()).q;
  }

  test.describe('Special characters are preserved (stripHtml via DOMPurify)', () => {

    const queries = [
      { name: 'an ampersand without spaces', query: 'R&D' },
      { name: 'an ampersand with spaces', query: 'fish & chips' },
      { name: 'a greater-than sign', query: 'a > b' },
      { name: 'double quotes', query: '"employment insurance"' },
      { name: 'an apostrophe', query: "O'Brien" },
      { name: 'an accented character', query: 'café' },
      { name: 'a percent sign', query: '100%' },
    ];

    for (const { name, query } of queries) {

      test(`typing a query with ${name} ("${query}") sends it to the search API unchanged`, async ({ page }) => {
        const sentQuery = await typeAndSubmit(page, query);

        // The request should carry exactly what the user typed, with no HTML entities.
        expect(sentQuery).toBe(query);

        // The search box and the query summary should still show what the user typed.
        await expect(page.locator('#sch-inp-ac')).toHaveValue(query);
        await expect(page.locator('#query-summary .sr-query')).toHaveText(query);
      });
    }

    // Deep links: only characters that survive the app's URL parsing. "&" and "%" in a deep link are known
    // defects, covered separately below.
    const deepLinkQueries = queries.filter(({ query }) => !/[&%]/.test(query));

    for (const { name, query } of deepLinkQueries) {

      test(`a "q" query string parameter with ${name} ("${query}") populates the search box and request unchanged`, async ({ page }) => {
        const [searchRequest] = await Promise.all([
          page.waitForRequest(isSearchRequest),
          page.goto(`${PAGE_URL}?q=${encodeURIComponent(query)}`),
        ]);

        expect(JSON.parse(searchRequest.postData()).q).toBe(query);
        await expect(page.locator('#sch-inp-ac')).toHaveValue(query);
        await expect(page.locator('#query-summary .sr-query')).toHaveText(query);
      });

      test(`a "q" hash parameter with ${name} ("${query}") populates the search box and request unchanged`, async ({ page }) => {
        const [searchRequest] = await Promise.all([
          page.waitForRequest(isSearchRequest),
          page.goto(`${PAGE_URL}#q=${encodeURIComponent(query)}`),
        ]);

        expect(JSON.parse(searchRequest.postData()).q).toBe(query);
        await expect(page.locator('#sch-inp-ac')).toHaveValue(query);
        await expect(page.locator('#query-summary .sr-query')).toHaveText(query);
      });
    }
  });

  test.describe('Known defects with special characters', () => {

    // Introduced by PR #74. Before it, `sanitizeQuery()` dropped everything from "<" onward ("5 < 6" was sent 
    // as "5 "). Now `stripHtml()` escapes "<" first, so the HTML entity is sent to the search API and 
    // displayed in the query summary.
    for (const query of ['5 < 6', 'x<3 and y>2']) {
      test(`typing "${query}" sends it to the search API without HTML entities`, async ({ page }) => {
        test.fail(true, 'stripHtml() HTML-escapes "<" and ">" (PR #74), so "&lt;" is sent and displayed');

        const sentQuery = await typeAndSubmit(page, query);

        expect(sentQuery).toBe(query);
        await expect(page.locator('#query-summary .sr-query')).toHaveText(query);
      });
    }

    // Existed before PR #74. `buildCleanQueryString()` rebuilds the URL fragment without re-encoding values.
    //   - "q=R%26D" becomes "q=R&D", which is then parsed as q="R" plus a separate "D" parameter.
    //   - "q=100%25" becomes "q=100%", and the next decodeURIComponent() throws "URI malformed", so the
    //     page never sends a search.
    const deepLinkDefects = [
      { query: 'R&D', reason: 'buildCleanQueryString() does not re-encode "&", so the query is truncated at the ampersand' },
      { query: 'fish & chips', reason: 'buildCleanQueryString() does not re-encode "&", so the query is truncated at the ampersand' },
      { query: '100%', reason: 'buildCleanQueryString() does not re-encode "%", so decodeURIComponent() throws "URI malformed"' },
    ];

    for (const { query, reason } of deepLinkDefects) {
      test(`a "q" query string parameter containing a reserved character ("${query}") sends the full query`, async ({ page }) => {
        test.fail(true, reason);

        const [searchRequest] = await Promise.all([
          page.waitForRequest(isSearchRequest, { timeout: 5000 }),
          page.goto(`${PAGE_URL}?q=${encodeURIComponent(query)}`),
        ]);

        expect(JSON.parse(searchRequest.postData()).q).toBe(query);
      });

      test(`a "q" hash parameter containing a reserved character ("${query}") sends the full query`, async ({ page }) => {
        test.fail(true, reason);

        const [searchRequest] = await Promise.all([
          page.waitForRequest(isSearchRequest, { timeout: 5000 }),
          page.goto(`${PAGE_URL}#q=${encodeURIComponent(query)}`),
        ]);

        expect(JSON.parse(searchRequest.postData()).q).toBe(query);
      });
    }
  });

  test.describe('Markup is never executed or rendered', () => {

    // Each payload would run script or inject an element if it reached the DOM unescaped.
    const payloads = [
      { name: 'an img onerror handler', value: '<img src=x onerror="window.__xss=true">' },
      { name: 'a script tag', value: '<script>window.__xss=true</script>' },
      { name: 'an svg onload handler', value: '<svg onload="window.__xss=true">' },
      { name: 'an anchor with a javascript: URL', value: '<a href="javascript:window.__xss=true">click</a>' },
    ];

    for (const { name, value } of payloads) {

      test(`typing ${name} in the search box does not execute or inject markup`, async ({ page }) => {
        const dialogOpened = trackDialogs(page);

        const sentQuery = await typeAndSubmit(page, value);
        await page.waitForLoadState('networkidle');

        // The tags must have been removed before the query reached the search API.
        expect(sentQuery).not.toMatch(/<\s*\/?\s*(img|script|svg|a)\b/i);
        expect(dialogOpened()).toBe(false);
        await expectNoInjection(page);
      });

      test(`${name} in the "q" query string parameter does not execute or inject markup`, async ({ page }) => {
        const dialogOpened = trackDialogs(page);

        await page.goto(`${PAGE_URL}?q=${encodeURIComponent(value)}`);
        await page.waitForLoadState('networkidle');

        expect(dialogOpened()).toBe(false);
        await expectNoInjection(page);
      });

      test(`${name} in the "q" hash parameter does not execute or inject markup`, async ({ page }) => {
        const dialogOpened = trackDialogs(page);

        await page.goto(`${PAGE_URL}#q=${encodeURIComponent(value)}`);
        await page.waitForLoadState('networkidle');

        expect(dialogOpened()).toBe(false);
        await expectNoInjection(page);
      });
    }

    for (const param of ['originLevel3', 'actionCause']) {
      test(`markup in the "${param}" query string parameter does not execute or inject markup`, async ({ page }) => {
        const dialogOpened = trackDialogs(page);

        const payload = '<img src=x onerror="window.__xss=true">';
        await page.goto(`${PAGE_URL}?q=canada&${param}=${encodeURIComponent(payload)}`);
        await page.waitForLoadState('networkidle');

        expect(dialogOpened()).toBe(false);
        await expectNoInjection(page);
      });
    }
  });
});
