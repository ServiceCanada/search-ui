import { test, expect, mockSearch, isSearchRequest } from '../support/fixtures.js';

// Description: upstream PR #73 changed query suggestions (QS) from `keyup` listeners to the `input` event,
// so text changes that don't come from a key press (paste, cut, IME or Android keyboards, autofill) now
// trigger suggestions. It also made the Enter key flag the next input change so suggestions don't reopen
// after a search is submitted.
//
// Real key presses are still used for navigation (Enter, ArrowDown, Home, End), because those listeners
// remain on keydown. For text changes, these tests use `fill()`, `keyboard.insertText()` and the clipboard,
// which fire `input` events without keydown or keyup events.
//
// The search response and the query suggestions are mocked (see support/fixtures.js), so submitting a query and
// getting suggestions are quick and deterministic.

const PAGE_URL = '/tests/srb-en.html';
const MINIMUM_CHARS = 3; // default minimumCharsForSuggestions

const isQuerySuggest = res => res.url().includes('/querySuggest');

test.describe('QS EN page — input events', () => {
  let searchBox;
  let suggestionsList;
  let suggestionItems;

  // Counts the querySuggest requests made since the page loaded.
  let querySuggestRequests;

  test.beforeEach(async ({ page }) => {
    // Return the fixture for search requests. Query suggestions are mocked for every test.
    await mockSearch(page);

    querySuggestRequests = 0;
    page.on('request', req => {
      if (req.url().includes('/querySuggest')) querySuggestRequests++;
    });

    await page.goto(PAGE_URL);

    searchBox = page.locator('#sch-inp-ac');
    suggestionsList = page.locator('#suggestions');
    suggestionItems = suggestionsList.locator('li.suggestion-item');
  });

  // Asserts that the suggestions box is open and has at least one suggestion.
  async function expectSuggestionsOpen() {
    await expect(searchBox).toHaveAttribute('aria-expanded', 'true');
    await expect(suggestionsList).not.toHaveAttribute('hidden');
    await expect(suggestionItems.first()).toBeVisible();
  }

  // Asserts that the suggestions box is closed.
  async function expectSuggestionsClosed() {
    await expect(searchBox).toHaveAttribute('aria-expanded', 'false');
    await expect(suggestionsList).toHaveAttribute('hidden');
  }

  test.describe('Text changes without key events', () => {

    test('fill() shows suggestions once the minimum number of characters is reached', async ({ page }) => {
      await searchBox.focus();

      const response = page.waitForResponse(isQuerySuggest);
      await searchBox.fill('canada');
      await response;

      await expectSuggestionsOpen();
    });

    test('fill() with fewer than the minimum number of characters does not show suggestions', async ({ page }) => {
      await searchBox.focus();
      await searchBox.fill('ca'.slice(0, MINIMUM_CHARS - 1));

      // The connector still asks the API for suggestions below the minimum (the minimum only controls
      // whether the list is shown), so assert on the UI rather than on the request count.
      await page.waitForLoadState('networkidle');
      await expectSuggestionsClosed();
    });

    test('fill() with a shorter value closes the suggestions', async ({ page }) => {
      await searchBox.focus();

      const response = page.waitForResponse(isQuerySuggest);
      await searchBox.fill('canada');
      await response;
      await expectSuggestionsOpen();

      await searchBox.fill('ca');
      await expectSuggestionsClosed();
    });

    test('inserting text without key events (IME or mobile keyboard) shows suggestions', async ({ page }) => {
      await searchBox.focus();

      const response = page.waitForResponse(isQuerySuggest);
      await page.keyboard.insertText('canada');
      await response;

      await expectSuggestionsOpen();
      await expect(searchBox).toHaveValue('canada');
    });

    test('pasting text shows suggestions', async ({ page, context }) => {
      await context.grantPermissions(['clipboard-read', 'clipboard-write']);
      await page.evaluate(() => navigator.clipboard.writeText('canada'));
      await searchBox.focus();

      const response = page.waitForResponse(isQuerySuggest);
      await page.keyboard.press('ControlOrMeta+V');
      await response;

      await expectSuggestionsOpen();
      await expect(searchBox).toHaveValue('canada');
    });

    test('cutting all of the text closes the suggestions', async ({ page }) => {
      await searchBox.focus();

      const response = page.waitForResponse(isQuerySuggest);
      await searchBox.fill('canada');
      await response;
      await expectSuggestionsOpen();

      await page.keyboard.press('ControlOrMeta+A');
      await page.keyboard.press('ControlOrMeta+X');

      await expect(searchBox).toHaveValue('');
      await expectSuggestionsClosed();
    });

    test('keys that do not change the text do not request new suggestions', async ({ page }) => {
      await searchBox.focus();

      const firstResponse = page.waitForResponse(isQuerySuggest);
      await searchBox.fill('canad');
      await firstResponse;
      await expectSuggestionsOpen();
      const requestsAfterFill = querySuggestRequests;

      // None of these keys change the value, so none should fire an input event.
      for (const key of ['Home', 'End', 'ArrowLeft', 'ArrowRight', 'Shift']) {
        await page.keyboard.press(key);
      }

      // A real edit still works afterwards, and is the only new request.
      const secondResponse = page.waitForResponse(isQuerySuggest);
      await page.keyboard.type('a');
      await secondResponse;

      expect(querySuggestRequests).toBe(requestsAfterFill + 1);
    });
  });

  test.describe('Submitting a search with Enter', () => {

    test('Enter without a selected suggestion submits the search and leaves the suggestions closed', async ({ page }) => {
      await searchBox.focus();

      const response = page.waitForResponse(isQuerySuggest);
      await searchBox.fill('canada');
      await response;
      await expectSuggestionsOpen();
      const requestsBeforeEnter = querySuggestRequests;

      const [searchRequest] = await Promise.all([
        page.waitForRequest(isSearchRequest),
        page.keyboard.press('Enter'),
      ]);
      await page.waitForLoadState('networkidle');

      // The search is for what was typed, and the results render.
      expect(JSON.parse(searchRequest.postData()).q).toBe('canada');
      await expect(page.locator('#query-summary .sr-query')).toHaveText('canada');

      // The suggestions stay closed and no further suggestion request was made.
      await expectSuggestionsClosed();
      expect(querySuggestRequests).toBe(requestsBeforeEnter);
    });

    test('Enter on a selected suggestion searches for that suggestion and leaves the suggestions closed', async ({ page }) => {
      await searchBox.focus();

      const response = page.waitForResponse(isQuerySuggest);
      await searchBox.fill('canada');
      await response;
      await expectSuggestionsOpen();

      // Select a suggestion whose text differs from the typed query. When the highlighted suggestion is
      // identical to the box value, the connector skips the search and also blocks the form submit.
      const texts = (await suggestionItems.allInnerTexts()).map(t => t.trim());
      const index = texts.findIndex(t => t !== 'canada');
      expect(index, 'expected at least one suggestion that differs from the typed query').toBeGreaterThanOrEqual(0);

      for (let i = 0; i <= index; i++) {
        await page.keyboard.press('ArrowDown');
      }
      const selected = suggestionItems.nth(index);
      await expect(selected).toHaveAttribute('aria-selected', 'true');
      const suggestionText = texts[index];
      const requestsBeforeEnter = querySuggestRequests;

      const [searchRequest] = await Promise.all([
        page.waitForRequest(isSearchRequest),
        page.keyboard.press('Enter'),
      ]);
      await page.waitForLoadState('networkidle');

      expect(JSON.parse(searchRequest.postData()).q).toBe(suggestionText);
      await expect(searchBox).toHaveValue(suggestionText);
      await expect(page.locator('#query-summary .sr-query')).toHaveText(suggestionText);

      await expectSuggestionsClosed();
      expect(querySuggestRequests).toBe(requestsBeforeEnter);
    });

    test('submitting with the search button leaves the suggestions closed', async ({ page }) => {
      await searchBox.focus();

      const response = page.waitForResponse(isQuerySuggest);
      await searchBox.fill('canada');
      await response;
      await expectSuggestionsOpen();

      await Promise.all([
        page.waitForRequest(isSearchRequest),
        page.getByRole('button', { name: 'Search' }).click(),
      ]);
      await page.waitForLoadState('networkidle');

      await expect(page.locator('#query-summary .sr-query')).toHaveText('canada');
      await expectSuggestionsClosed();
    });
  });

  test.describe('Typing after a search was submitted', () => {

    test('editing the query after Enter shows suggestions again', async ({ page }) => {
      await searchBox.focus();

      const firstResponse = page.waitForResponse(isQuerySuggest);
      await searchBox.fill('canada');
      await firstResponse;

      await Promise.all([
        page.waitForRequest(isSearchRequest),
        page.keyboard.press('Enter'),
      ]);
      await page.waitForLoadState('networkidle');
      await expectSuggestionsClosed();

      // Return to the search box and edit the query. This is a normal edit, so suggestions must work again.
      await searchBox.focus();
      await page.keyboard.press('End');
      const secondResponse = page.waitForResponse(isQuerySuggest);
      await page.keyboard.type(' post');
      await secondResponse;

      await expectSuggestionsOpen();
      await expect(searchBox).toHaveValue('canada post');
    });

    test('replacing the query with fill() after Enter shows suggestions for the new text', async ({ page }) => {
      await searchBox.focus();

      const firstResponse = page.waitForResponse(isQuerySuggest);
      await searchBox.fill('canada');
      await firstResponse;

      await Promise.all([
        page.waitForRequest(isSearchRequest),
        page.keyboard.press('Enter'),
      ]);
      await page.waitForLoadState('networkidle');
      await expectSuggestionsClosed();

      // Replace the whole value without any key events.
      await searchBox.focus();
      const secondResponse = page.waitForResponse(isQuerySuggest);
      await searchBox.fill('passport');
      await secondResponse;

      await expectSuggestionsOpen();
      await expect(searchBox).toHaveValue('passport');
    });
  });
});
