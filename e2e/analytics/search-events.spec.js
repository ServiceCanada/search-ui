import {
  test, expect, searchFixture, cloneFixture, mockSearch, mockQuerySuggest,
} from '../support/fixtures.js';

// Description: connector.js dispatches a `searchEvent` CustomEvent on the `[data-gc-search]` element each
// time an analytics request is about to be sent (from `preprocessRequest`, for the `analyticsFetch` and
// `analyticsBeacon` clients). `event.detail` is the analytics payload, so analytics tools such as Adobe
// Analytics can hook onto it. See "Analytics tracking" in the root README.
//
// These tests use tests/analytics.html and check:
//   - which event each user action produces and the fields in its payload;
//   - that the payload matches the analytics request that is actually sent;
//   - the overrides applied by the connector (`originLevel3`, `actionCause`, `documentAuthor` length).
//
// Search and analytics responses are mocked, so no test data reaches the real Coveo analytics service and
// results do not depend on the live index. `querySuggest` is mocked too, to get a known suggestion list.

const PAGE_URL = '/tests/analytics.html';

// Fields listed for each payload type in the "Analytics tracking" section of the root README.
const COMMON_FIELDS = [
  'language', 'userAgent', 'originContext', 'originLevel1', 'originLevel2', 'originLevel3',
  'splitTestRunName', 'splitTestRunVersion', 'customData', 'facetState', 'anonymous', 'clientId',
];
const SEARCH_FIELDS = [
  ...COMMON_FIELDS, 'queryText', 'responseTime', 'results', 'numberOfResults', 'queryPipeline',
  'actionCause', 'searchQueryUid',
];
const DOCUMENT_OPEN_FIELDS = [
  ...SEARCH_FIELDS.filter(f => !['queryText', 'responseTime', 'results', 'numberOfResults'].includes(f)),
  'collectionName', 'documentAuthor', 'documentPosition', 'documentTitle', 'documentUri',
  'documentUriHash', 'documentUrl', 'sourceName',
];
const GET_MORE_RESULTS_FIELDS = [...COMMON_FIELDS, 'eventType', 'eventValue', 'lastSearchQueryUid'];

const SUGGESTIONS = {
  completions: [
    { expression: 'canada benefits', score: 1, highlighted: '[canada] [benefits]', executableConfidence: 1 },
    { expression: 'canada post', score: 1, highlighted: '[canada] [post]', executableConfidence: 1 },
  ],
  responseId: 'suggest-response-1',
};

// Mocks the search API and the query suggestions. (Analytics is mocked for every test.)
async function mockApis(page, { results = searchFixture } = {}) {
  await mockSearch(page, route => route.fulfill({
    status: 200,
    contentType: 'application/json',
    body: JSON.stringify(results),
  }));
  await mockQuerySuggest(page, SUGGESTIONS);
}

// Returns the `searchEvent` payloads collected so far that contain all of the given key/value pairs.
async function eventsMatching(page, match) {
  const events = await page.evaluate(() => window.__searchEvents);
  return events.filter(e => Object.entries(match).every(([key, value]) => e[key] === value));
}

// Waits until exactly `count` events match, and returns them.
async function waitForEvents(page, match, count = 1) {
  await expect.poll(async () => (await eventsMatching(page, match)).length, {
    message: `expected ${count} searchEvent(s) matching ${JSON.stringify(match)}`,
  }).toBe(count);
  return eventsMatching(page, match);
}

// Asserts that the payload has every one of the given fields.
function expectFields(payload, fields) {
  for (const field of fields) {
    expect(payload, `payload should have "${field}"`).toHaveProperty(field);
  }
}

// Returns the JSON of an analytics request. Most endpoints take a JSON body, but the click endpoint (sent 
// with a beacon) takes a form-encoded body with the JSON in the `clickEvent` field.
function analyticsPayload(request, formField) {
  const body = request.postData();
  return formField ? JSON.parse(new URLSearchParams(body).get(formField)) : JSON.parse(body);
}

const pagerButtons = page => page.locator('#pager button.page-button:not(.paginate-prev):not(.paginate-next)');

test.describe('Analytics — searchEvent', () => {
  test.beforeEach(async ({ page }) => {
    await page.addInitScript(() => {
      // Collect every searchEvent payload. The listener is added once the DOM is ready, because the 
      // connector's host element must exist.
      window.__searchEvents = [];
      document.addEventListener('DOMContentLoaded', () => {
        document.querySelector('[data-gc-search]').addEventListener('searchEvent', event => {
          window.__searchEvents.push(event.detail);
        });
      });

      // Keep result and trigger links from navigating away, so the page (and the collected events) survive 
      // the click. This only cancels the browser's default action; the connector's own handlers still run.
      for (const type of ['click', 'auxclick']) {
        document.addEventListener(type, event => {
          if (event.target.closest?.('a.result-link, #notification-trigger a')) event.preventDefault();
        }, true);
      }
    });

    await mockApis(page);
  });

  // Loads the page with a query in the hash, and waits for the results.
  async function loadWithQuery(page, query = 'canada', { search = '' } = {}) {
    await page.goto(`${PAGE_URL}${search}#q=${encodeURIComponent(query)}`);
    await expect(page.locator('a.result-link').first()).toBeVisible();
  }

  test.describe('Search events', () => {

    test('interfaceLoad is sent once when the page loads with a query, with the documented fields', async ({ page }) => {
      await loadWithQuery(page, 'canada');

      const [event] = await waitForEvents(page, { actionCause: 'interfaceLoad' });

      expectFields(event, SEARCH_FIELDS);
      expect(event.queryText).toBe('canada');
      expect(event.language).toBe('en');
      expect(event.originLevel3).toBe('/en/sr/srb.html');
      expect(event.numberOfResults).toBe(searchFixture.totalCountFiltered);
      expect(event.results[0]).toEqual(expect.objectContaining({
        documentUri: searchFixture.results[0].uri,
        documentUriHash: expect.any(String),
      }));
      expect(event.customData).toEqual(expect.objectContaining({
        context_searchPageUrl: '/en/sr/srb.html',
        context_searchPageRelativeUrl: '/en/sr/srb.html',
        coveoHeadlessVersion: expect.any(String),
      }));

      // Loading the page does not also look like a submit.
      expect(await eventsMatching(page, { actionCause: 'searchboxSubmit' })).toHaveLength(0);
    });

    test('searchboxSubmit is sent when a search is submitted with Enter', async ({ page }) => {
      await loadWithQuery(page, 'canada');
      await waitForEvents(page, { actionCause: 'interfaceLoad' });

      await page.locator('#sch-inp-ac').fill('benefits');
      await page.keyboard.press('Enter');

      const [event] = await waitForEvents(page, { actionCause: 'searchboxSubmit' });
      expectFields(event, SEARCH_FIELDS);
      expect(event.queryText).toBe('benefits');
    });

    test('searchboxSubmit is sent when a search is submitted with the Search button', async ({ page }) => {
      await loadWithQuery(page, 'canada');
      await waitForEvents(page, { actionCause: 'interfaceLoad' });

      await page.locator('#sch-inp-ac').fill('passport');
      await page.getByRole('button', { name: 'Search', exact: true }).click();

      const [event] = await waitForEvents(page, { actionCause: 'searchboxSubmit' });
      expect(event.queryText).toBe('passport');
    });

    test('omniboxAnalytics is sent when a query suggestion is clicked', async ({ page }) => {
      await loadWithQuery(page, 'canada');
      await waitForEvents(page, { actionCause: 'interfaceLoad' });

      const searchBox = page.locator('#sch-inp-ac');
      await searchBox.focus();
      await searchBox.fill('canada');
      const suggestions = page.locator('#suggestions li.suggestion-item');
      await expect(suggestions).toHaveCount(SUGGESTIONS.completions.length);
      await suggestions.nth(1).click();

      const [event] = await waitForEvents(page, { actionCause: 'omniboxAnalytics' });
      expectFields(event, SEARCH_FIELDS);
      expect(event.queryText).toBe('canada post');
      expect(Object.keys(event.customData)).toEqual(expect.arrayContaining([
        'suggestionRanking', 'partialQuery', 'partialQueries', 'suggestions', 'querySuggestResponseId',
      ]));
    });
  });

  test.describe('Result clicks (documentOpen)', () => {

    test('clicking a result sends documentOpen with the clicked result\'s details, to the click endpoint', async ({ page }) => {
      await loadWithQuery(page, 'benefits');
      await waitForEvents(page, { actionCause: 'interfaceLoad' });

      const secondResult = searchFixture.results[1];
      const [clickRequest] = await Promise.all([
        page.waitForRequest(req => req.url().includes('/rest/v15/analytics/click')),
        page.locator('a.result-link').nth(1).click(),
      ]);

      // The click is reported once, even though the link listens to mousedown, mouseup and click.
      const [event] = await waitForEvents(page, { actionCause: 'documentOpen' });
      expectFields(event, DOCUMENT_OPEN_FIELDS);
      expect(event.documentPosition).toBe(2);
      expect(event.documentTitle).toBe(secondResult.title);
      expect(event.documentUrl).toBe(secondResult.clickUri);
      expect(event.documentUri).toBe(secondResult.uri);
      expect(event.sourceName).toBe(secondResult.raw.source);
      expect(event.collectionName).toBe(secondResult.raw.collection);
      expect(event.customData).toEqual(expect.objectContaining({
        contentIDKey: expect.any(String),
        contentIDValue: expect.any(String),
      }));

      // The payload that was dispatched is the one that was sent.
      const sent = analyticsPayload(clickRequest, 'clickEvent');
      expect(sent.actionCause).toBe('documentOpen');
      expect(sent.documentPosition).toBe(2);
      expect(sent.documentUrl).toBe(secondResult.clickUri);
    });

    for (const [name, button] of [['right', 'right'], ['middle', 'middle']]) {
      test(`${name}-clicking a result sends documentOpen`, async ({ page }) => {
        await loadWithQuery(page, 'benefits');
        await waitForEvents(page, { actionCause: 'interfaceLoad' });

        await page.locator('a.result-link').nth(2).click({ button });

        const [event] = await waitForEvents(page, { actionCause: 'documentOpen' });
        expect(event.documentPosition).toBe(3);
        expect(event.documentUrl).toBe(searchFixture.results[2].clickUri);
      });
    }

    test('documentAuthor is truncated to 128 characters', async ({ page }) => {
      const longAuthor = 'A'.repeat(200);
      const fixture = cloneFixture();
      fixture.results[0].raw.author = longAuthor;
      await mockApis(page, { results: fixture });

      await loadWithQuery(page, 'benefits');
      await page.locator('a.result-link').first().click();

      const [event] = await waitForEvents(page, { actionCause: 'documentOpen' });
      expect(event.documentAuthor).toBe(longAuthor.slice(0, 128));
    });
  });

  test.describe('Paging (getMoreResults)', () => {

    // The page buttons need enough results to page through, which the fixture provides.
    test('clicking a page number sends getMoreResults with eventValue pagerNumber', async ({ page }) => {
      await loadWithQuery(page, 'canada');
      await waitForEvents(page, { actionCause: 'interfaceLoad' });

      await pagerButtons(page).nth(2).click();

      const [event] = await waitForEvents(page, { eventType: 'getMoreResults', eventValue: 'pagerNumber' });
      expectFields(event, GET_MORE_RESULTS_FIELDS);
      expect(event.customData.pagerNumber).toBe(3);
    });

    test('the Next and Previous buttons send getMoreResults with pagerNext and pagerPrevious', async ({ page }) => {
      await loadWithQuery(page, 'canada');
      await waitForEvents(page, { actionCause: 'interfaceLoad' });

      await page.locator('#pager button.paginate-next').click();
      const [next] = await waitForEvents(page, { eventType: 'getMoreResults', eventValue: 'pagerNext' });
      expect(next.customData.pagerNumber).toBe(2);

      await page.locator('#pager button.paginate-prev').click();
      const [previous] = await waitForEvents(page, { eventType: 'getMoreResults', eventValue: 'pagerPrevious' });
      expect(previous.customData.pagerNumber).toBe(1);
    });
  });

  test.describe('Overrides applied by the connector', () => {

    test('originLevel3 from the URL replaces the configured value in the event and in the request', async ({ page }) => {
      const override = '/en/employment-social-development/search.html';

      const [analyticsRequest] = await Promise.all([
        page.waitForRequest(req => req.url().includes('/rest/v15/analytics/search')),
        loadWithQuery(page, 'canada', { search: `?originLevel3=${encodeURIComponent(override)}` }),
      ]);

      const [event] = await waitForEvents(page, { actionCause: 'interfaceLoad' });
      expect(event.originLevel3).toBe(override);
      expect(event.customData.context_searchPageUrl).toBe(override);
      expect(analyticsPayload(analyticsRequest).originLevel3).toBe(override);
    });

    test('actionCause from the URL replaces the first search event only, and is removed from the URL', async ({ page }) => {
      await page.goto(`${PAGE_URL}?actionCause=searchFromLink#q=canada`);
      await expect(page.locator('a.result-link').first()).toBeVisible();

      // The first event carries the custom action cause, and the parameter is gone from the address.
      const [first] = await waitForEvents(page, { actionCause: 'searchFromLink' });
      expect(first.queryText).toBe('canada');
      expect(await eventsMatching(page, { actionCause: 'interfaceLoad' })).toHaveLength(0);
      expect(new URL(page.url()).searchParams.has('actionCause')).toBe(false);

      // The next search is a normal one.
      await page.locator('#sch-inp-ac').fill('benefits');
      await page.keyboard.press('Enter');

      const [second] = await waitForEvents(page, { actionCause: 'searchboxSubmit' });
      expect(second.queryText).toBe('benefits');
      expect(await eventsMatching(page, { actionCause: 'searchFromLink' })).toHaveLength(1);
    });
  });

  test.describe('Notification trigger', () => {

    // A query pipeline trigger is added to the mocked response, so the test does not depend on the 
    // trigger being configured for a particular query in the live organization.
    const triggerUrl = 'https://www.canada.ca/en/services/benefits.html';

    async function loadWithTrigger(page) {
      const fixture = cloneFixture();
      fixture.triggers = [{
        type: 'notify',
        content: `<a href="${triggerUrl}">Benefits</a> may help you narrow down your search`,
      }];
      await mockApis(page, { results: fixture });
      await loadWithQuery(page, 'sign-in');
      await expect(page.locator('#notification-trigger a')).toBeVisible();
    }

    test('clicking a link in the trigger sends a queryPipelineNotificationTrigger event with the link URL', async ({ page }) => {
      await loadWithTrigger(page);

      const [customRequest] = await Promise.all([
        page.waitForRequest(req => req.url().includes('/rest/v15/analytics/custom') &&
          req.postData().includes('queryPipelineNotificationTrigger')),
        page.locator('#notification-trigger a').click(),
      ]);

      const [event] = await waitForEvents(page, { eventType: 'queryPipelineNotificationTrigger' });
      expectFields(event, GET_MORE_RESULTS_FIELDS);
      expect(event.eventValue).toBe('click');
      expect(event.customData.triggerLinkUrl).toBe(triggerUrl);

      // The payload that was dispatched is the one that was sent.
      const sent = analyticsPayload(customRequest);
      expect(sent.eventType).toBe('queryPipelineNotificationTrigger');
      expect(sent.customData.triggerLinkUrl).toBe(triggerUrl);
    });

    test('clicking elsewhere in the trigger does not send an event', async ({ page }) => {
      await loadWithTrigger(page);

      // Click the trigger's padding rather than the link, then click the link. Events are sent in order, so 
      // if the first click had sent one, there would be two by the time the link's event arrives.
      await page.locator('#notification-trigger').click({ position: { x: 2, y: 2 } });
      await page.locator('#notification-trigger a').click();

      const events = await waitForEvents(page, { eventType: 'queryPipelineNotificationTrigger' });
      expect(events).toHaveLength(1);
      expect(events[0].customData.triggerLinkUrl).toBe(triggerUrl);
    });
  });
});
