// Shared test setup for the e2e specs.
//
// Import `test` and `expect` from this file instead of '@playwright/test':
//
//   import { test, expect, mockSearch, json } from '../support/fixtures.js';
//
// `test` is Playwright's `test` with one change: the `page` fixture comes with the Coveo analytics and query
// suggestion endpoints already mocked, so a spec cannot reach the live services by accident. A spec that needs a
// different answer calls `mockQuerySuggest()` or `mockAnalytics()` itself, and its routes take priority.
// Add other shared setup with `test.extend()` here. See https://playwright.dev/docs/test-fixtures
//
// This file also exports small helpers to mock the search platform. Mocking the responses keeps a test from
// depending on the live index, and keeps test traffic away from the real Coveo analytics service.

import { test as base, expect } from '@playwright/test';
import searchFixture from '../fixtures/result-template-results.json' assert { type: 'json' };

export const test = base.extend({
  page: async ({ page }, use) => {
    await mockAnalytics(page);
    await mockQuerySuggest(page);
    await use(page);
  },
});

export { expect, searchFixture };

// Returns a deep copy of the search response fixture, so a test can change it without affecting other tests.
export function cloneFixture() {
  return JSON.parse(JSON.stringify(searchFixture));
}

// Returns a route handler that answers with the given JSON body. Pass a status to simulate an error.
export const json = (body, status = 200) => route => route.fulfill({
  status,
  contentType: 'application/json',
  body: JSON.stringify(body),
});

// True for the search API requests that carry a query. This leaves out query suggestions and analytics.
export function isSearchRequest(request) {
  if (!request.url().includes('/rest/search') || request.method() !== 'POST') return false;
  try {
    return JSON.parse(request.postData()).numberOfResults !== undefined;
  } catch {
    return false;
  }
}

// Records the bodies of the search requests that the page makes. Returns the array that is filled in.
export function trackSearchRequests(page) {
  const bodies = [];
  page.on('request', request => {
    if (isSearchRequest(request)) bodies.push(JSON.parse(request.postData()));
  });
  return bodies;
}

// Answers every search request with `handler`, a Playwright route handler. By default it returns the fixture.
// Query suggestion requests are passed on: use `mockQuerySuggest()` to mock them, or let them reach the
// live API.
export async function mockSearch(page, handler = json(searchFixture)) {
  await page.route('**/rest/search**', route => {
    if (route.request().url().includes('/querySuggest')) {
      return route.fallback();
    }
    return handler(route);
  });
}

// Query suggestions that the mock can offer. Like the real service, a suggestion is returned for any query that
// it contains, and the typed text itself comes first when it is in the list. More than 15 contain "canada", so
// pages that ask for 5, 10 or 15 suggestions all get a full list.
export const suggestionCatalog = [
  'canada',
  'canada revenue agency',
  'canada child benefit',
  'canada pension plan',
  'canada post',
  'canada learning bond',
  'canada disability benefit',
  'canada dental care plan',
  'canada student loans',
  'canada travel advisories',
  'canada business number',
  'canada workers benefit',
  'canada summer jobs',
  'canada carbon rebate',
  'canada pharmacare',
  'canada border services agency',
  'passport canada',
  'vaccines canada - how to get vaccinated',
  'treasury board of canada secretariat',
  'passport renewal',
  'passport application',
  'employment insurance',
  'benefits finder',
];

// Builds a response like the one the real service sends: words that match the query are in braces and the others
// are in brackets (the connector shows the bracketed words in bold).
function toCompletion(expression, query) {
  const terms = query.toLowerCase().split(/\s+/).filter(Boolean);
  const highlighted = expression
    .split(' ')
    .map(word => terms.some(term => word.toLowerCase().startsWith(term)) ? `{${word}}` : `[${word}]`)
    .join(' ');
  return { expression, score: 1, highlighted, executableConfidence: 1 };
}

// Returns a function that answers a query suggestion request body ({ q, count, ... }) from `catalog`. It returns at
// most `count` suggestions, and none for a query that nothing in the catalog contains.
export function suggestionsFor(catalog = suggestionCatalog) {
  return ({ q = '', count = 5 } = {}) => {
    const query = q.trim().toLowerCase();
    const rank = expression => expression === query ? 0 : expression.startsWith(query) ? 1 : 2;
    const completions = query === '' ? [] : catalog
      .filter(expression => expression.includes(query))
      .sort((a, b) => rank(a) - rank(b))
      .slice(0, count)
      .map(expression => toCompletion(expression, query));
    return { completions, responseId: 'test-suggest-response' };
  };
}

// Answers query suggestion requests. `source` is a response body ({ completions: [...], responseId }) or a function
// that takes the request body ({ q, count, ... }) and returns one. The default answers from `suggestionCatalog`.
export async function mockQuerySuggest(page, source = suggestionsFor()) {
  await page.route('**/rest/search/**/querySuggest*', route => {
    const body = typeof source === 'function' ? source(route.request().postDataJSON() ?? {}) : source;
    return json(body)(route);
  });
}

// Accepts every Coveo analytics request, so no test event reaches the real analytics service.
export async function mockAnalytics(page) {
  await page.route('**/rest/v15/analytics/**', json({ visitId: 'test-visit', visitorId: 'test-visitor' }));
}
