import { test, expect } from '../support/fixtures.js';

// The query suggestion and analytics endpoints are mocked for every test (see support/fixtures.js). The mock
// returns up to the number of suggestions that the page asks for, taken from `suggestionCatalog`.

// Waits for the query suggestion request that the page makes for `query`.
const suggestResponseFor = (page, query) => page.waitForResponse(res =>
  res.url().includes('/querySuggest') && res.request().postDataJSON()?.q === query
);

// Unlike suggestions/query-suggestions.spec.js (which uses src/connector.js and renders results in-page via a Coveo
// headless engine), these pages use src/suggestions.js against the WET-BOEW top-right search box
// (#wb-srch-q). Selecting a suggestion or submitting the form navigates the whole page to a real
// https://www.canada.ca/en/sr/srb.html URL, so requests to that host are stubbed below to keep
// tests hermetic and avoid hitting production.

const pages = [
  {
    name: 'default config (5 suggestions, 3 char minimum)',
    url: '/tests/qs-en-topright.html',
    numberOfSuggestions: 5,
    minimumCharsForSuggestions: 3,
  },
  {
    name: 'custom config (15 suggestions, 1 char minimum)',
    url: '/tests/qs-en-topright-custom.html',
    numberOfSuggestions: 15,
    minimumCharsForSuggestions: 1,
  },
];

for (const { name, url, numberOfSuggestions, minimumCharsForSuggestions } of pages) {
  test.describe(`QS EN top-right search box — ${name}`, () => {
    test.beforeEach(async ({ page }) => {
      // Stub navigation to the real canada.ca search results page so selecting/submitting a
      // suggestion doesn't leave localhost or hit production.
      await page.route('https://www.canada.ca/**', route =>
        route.fulfill({ status: 200, contentType: 'text/html', body: '<html><body>stubbed</body></html>' })
      );

      await page.goto(url);
    });

    test('query suggestion UI is initialized', async ({ page }) => {
      const searchBox = page.locator('#wb-srch-q');
      await expect(searchBox).toHaveAttribute('type', 'text');
      await expect(searchBox).toHaveAttribute('role', 'combobox');
      await expect(searchBox).toHaveAttribute('aria-expanded', 'false');
      await expect(searchBox).toHaveAttribute('aria-autocomplete', 'list');
      await expect(searchBox).toHaveAttribute('aria-controls', 'suggestions');

      const suggestionsList = page.locator('ul#suggestions');
      await expect(suggestionsList).toHaveAttribute('role', 'listbox');
      await expect(suggestionsList).toHaveClass(/query-suggestions/);
      await expect(suggestionsList).toHaveAttribute('aria-describedby', 'sr-qs-hint');

      const hint = page.locator('p#sr-qs-hint');
      await expect(hint).toHaveClass(/hidden/);
    });

    test(`suggestions appear once the ${minimumCharsForSuggestions}-character minimum is reached and disappear below it`, async ({ page }) => {
      const searchBox = page.locator('#wb-srch-q');
      const suggestionsList = page.locator('#suggestions');
      const suggestionItems = suggestionsList.locator('li.suggestion-item');

      await searchBox.focus();

      // Below the configured minimum, the box closes synchronously on input, so only wait for a
      // suggestions response once we're at or above the threshold.
      const word = 'canada';
      for (const [i, char] of [...word].entries()) {
        const typedSoFar = word.slice(0, i + 1);

        if (typedSoFar.length < minimumCharsForSuggestions) {
          await page.keyboard.type(char);
          await expect(searchBox).toHaveAttribute('aria-expanded', 'false');
          await expect(suggestionsList).toHaveAttribute('hidden');
        } else {
          const response = suggestResponseFor(page, typedSoFar);
          await page.keyboard.type(char);
          await response;

          await expect(searchBox).toHaveAttribute('aria-expanded', 'true');
          await expect(suggestionsList).not.toHaveAttribute('hidden');
          await expect(suggestionItems, `suggestions for "${typedSoFar}"`).toHaveCount(numberOfSuggestions);
        }
      }

      // Backspace back down; suggestions should stay visible until below the configured minimum.
      for (let remaining = word.length - 1; remaining >= 0; remaining--) {
        if (remaining >= minimumCharsForSuggestions) {
          const response = suggestResponseFor(page, word.slice(0, remaining));
          await page.keyboard.press('Backspace');
          await response;

          await expect(searchBox).toHaveAttribute('aria-expanded', 'true');
          await expect(suggestionsList).not.toHaveAttribute('hidden');
        } else {
          await page.keyboard.press('Backspace');
          await expect(searchBox).toHaveAttribute('aria-expanded', 'false');
          await expect(suggestionsList).toHaveAttribute('hidden');
        }
      }
    });

    test('exactly the configured number of suggestions are shown', async ({ page }) => {
      const searchBox = page.locator('#wb-srch-q');
      const suggestionItems = page.locator('#suggestions li.suggestion-item');

      // The page asks for `numberOfSuggestions` suggestions, and the mock has more than that to give.
      await searchBox.focus();
      const response = suggestResponseFor(page, 'canada');
      await searchBox.fill('canada');
      await response;

      await expect(searchBox).toHaveAttribute('aria-expanded', 'true');
      await expect(suggestionItems).toHaveCount(numberOfSuggestions);
    });

    test('clicking a query suggestion navigates to the search results page for that suggestion', async ({ page }) => {
      const searchBox = page.locator('#wb-srch-q');
      const suggestionsList = page.locator('#suggestions');
      const suggestionItems = suggestionsList.locator('li.suggestion-item');

      await searchBox.focus();
      const response = suggestResponseFor(page, 'canada');
      await searchBox.fill('canada');
      await response;
      await expect(suggestionItems).toHaveCount(numberOfSuggestions);

      const secondSuggestion = suggestionItems.nth(1);
      const suggestionText = await secondSuggestion.innerText();

      await Promise.all([
        page.waitForURL(/canada\.ca\/en\/sr\/srb\.html\?/, { timeout: 5000 }),
        secondSuggestion.click(),
      ]);

      const requestUrl = new URL(page.url());
      expect(requestUrl.searchParams.get('q')).toBe(suggestionText);
      expect(requestUrl.searchParams.get('actionCause')).toBe('omniboxFromLink');
    });

    test('query suggestions can be navigated by keyboard and selected with Enter', async ({ page }) => {
      const searchBox = page.locator('#wb-srch-q');
      const suggestionsList = page.locator('#suggestions');
      const suggestionItems = suggestionsList.locator('li.suggestion-item');

      await searchBox.focus();
      const response = suggestResponseFor(page, 'canada');
      await searchBox.fill('canada');
      await response;
      await expect(suggestionItems).toHaveCount(numberOfSuggestions);

      // Tab out closes the suggestions; shift+tab back in reopens them.
      await page.keyboard.press('Tab');
      await expect(suggestionsList).toHaveAttribute('hidden');
      await page.keyboard.press('Shift+Tab');
      await expect(suggestionsList).not.toHaveAttribute('hidden');

      const count = await suggestionItems.count();
      const originalValue = await searchBox.inputValue();

      // Down through the whole list lands on the last item; one more wraps to the first.
      for (let i = 0; i < count; i++) {
        await page.keyboard.press('ArrowDown');
      }
      await expect(suggestionItems.last()).toHaveClass(/selected-suggestion/);
      await page.keyboard.press('ArrowDown');
      await expect(suggestionItems.first()).toHaveClass(/selected-suggestion/);
      await expect(searchBox).toHaveValue(originalValue);
      await expect(searchBox).toBeFocused();

      // Up from the first item wraps to the last.
      await page.keyboard.press('ArrowUp');
      await expect(suggestionItems.last()).toHaveClass(/selected-suggestion/);

      // Select a suggestion other than the current query text (the second item) via Enter.
      await page.keyboard.press('ArrowDown');
      await page.keyboard.press('ArrowDown');
      const activeText = await suggestionItems.nth(1).innerText();

      await Promise.all([
        page.waitForURL(/canada\.ca\/en\/sr\/srb\.html\?/, { timeout: 5000 }),
        page.keyboard.press('Enter'),
      ]);

      const requestUrl = new URL(page.url());
      expect(requestUrl.searchParams.get('q')).toBe(activeText);
    });

    test.describe('when there are no suggestions', () => {

      // No suggestion in the mock contains this text, so the suggestion service answers with an empty list.
      const NO_MATCH = 'zzzzzz';

      test('the suggestions box stays closed', async ({ page }) => {
        const searchBox = page.locator('#wb-srch-q');

        await searchBox.focus();
        const response = suggestResponseFor(page, NO_MATCH);
        await searchBox.fill(NO_MATCH);
        await response;

        await expect(searchBox).toHaveAttribute('aria-expanded', 'false');
        await expect(page.locator('#suggestions')).toHaveAttribute('hidden');
        await expect(page.locator('#suggestions li.suggestion-item')).toHaveCount(0);
      });

      test('the suggestions box closes when the query no longer has suggestions, and reopens when it does', async ({ page }) => {
        const searchBox = page.locator('#wb-srch-q');
        const suggestionsList = page.locator('#suggestions');
        const suggestionItems = suggestionsList.locator('li.suggestion-item');

        await searchBox.focus();
        let response = suggestResponseFor(page, 'canada');
        await searchBox.fill('canada');
        await response;
        await expect(suggestionItems).toHaveCount(numberOfSuggestions);

        // Change the query to one without suggestions: the list closes and is emptied.
        response = suggestResponseFor(page, 'canada' + NO_MATCH);
        await searchBox.fill('canada' + NO_MATCH);
        await response;
        await expect(searchBox).toHaveAttribute('aria-expanded', 'false');
        await expect(suggestionsList).toHaveAttribute('hidden');
        await expect(suggestionItems).toHaveCount(0);

        // Go back to a query with suggestions: the list opens again.
        response = suggestResponseFor(page, 'canada');
        await searchBox.fill('canada');
        await response;
        await expect(searchBox).toHaveAttribute('aria-expanded', 'true');
        await expect(suggestionItems).toHaveCount(numberOfSuggestions);
      });

      test('pressing Enter still goes to the search results page for the typed text', async ({ page }) => {
        const searchBox = page.locator('#wb-srch-q');

        await searchBox.focus();
        const response = suggestResponseFor(page, NO_MATCH);
        await searchBox.fill(NO_MATCH);
        await response;

        await Promise.all([
          page.waitForURL(/canada\.ca\/en\/sr\/srb\.html\?/, { timeout: 5000 }),
          page.keyboard.press('Enter'),
        ]);

        const requestUrl = new URL(page.url());
        expect(requestUrl.searchParams.get('q')).toBe(NO_MATCH);
        expect(requestUrl.searchParams.get('actionCause')).toBe('searchFromLink');
      });
    });
  });
}

test.describe('Fixes, patches, and improvements', () => {
  test.beforeEach(async ({ page }) => {
    // Stub navigation to the real canada.ca search results page so selecting/submitting a
    // suggestion doesn't leave localhost or hit production.
    await page.route('https://www.canada.ca/**', route =>
      route.fulfill({ status: 200, contentType: 'text/html', body: '<html><body>stubbed</body></html>' })
    );

    await page.goto('/tests/qs-en-topright.html');
  });

  // SR-625 Top-Right QS: Small Updates
  test('SR-625 TR-01: suggestions list switches to position: static at the 767px mobile breakpoint', async ({ page }) => {
    const searchBox = page.locator('#wb-srch-q');
    const suggestionsList = page.locator('#suggestions');

    await searchBox.focus();
    const response = suggestResponseFor(page, 'canada');
    await searchBox.fill('canada');
    await response;
    await expect(suggestionsList).not.toHaveAttribute('hidden');

    // Just above the breakpoint — still absolutely positioned.
    await page.setViewportSize({ width: 768, height: 800 });
    await expect(suggestionsList).toHaveCSS('position', 'absolute');

    // At/below the 767px breakpoint — static.
    await page.setViewportSize({ width: 767, height: 800 });
    await expect(suggestionsList).toHaveCSS('position', 'static');
  });

  test('SR-625 TR-02: the "list" attribute is removed from the header search box input', async ({ page }) => {
    const searchBox = page.locator('#wb-srch-q');
    await expect(searchBox).not.toHaveAttribute('list');
  });

  // PR 63 - adjust actionCause
  test('PR #63: submitting via Enter (without selecting a suggestion) forwards with actionCause=searchFromLink', async ({ page }) => {
    const searchBox = page.locator('#wb-srch-q');

    await searchBox.focus();
    await page.keyboard.type('canada');

    await Promise.all([
      page.waitForURL(/canada\.ca\/en\/sr\/srb\.html\?/, { timeout: 5000 }),
      page.keyboard.press('Enter'),
    ]);

    const requestUrl = new URL(page.url());
    expect(requestUrl.searchParams.get('actionCause')).toBe('searchFromLink');
  });

  test('PR #63: submitting via the search button forwards with actionCause=searchFromLink', async ({ page }) => {
    const searchBox = page.locator('#wb-srch-q');

    await searchBox.focus();
    await page.keyboard.type('canada');

    await Promise.all([
      page.waitForURL(/canada\.ca\/en\/sr\/srb\.html\?/, { timeout: 5000 }),
      page.locator('#wb-srch-sub').click(),
    ]);

    const requestUrl = new URL(page.url());
    expect(requestUrl.searchParams.get('actionCause')).toBe('searchFromLink');
  });
});
