import { test, expect, mockSearch } from '../support/fixtures.js';

// The query suggestion and analytics endpoints are mocked for every test (see support/fixtures.js). The mock
// returns up to the number of suggestions that the page asks for, taken from `suggestionCatalog`. The search
// responses are mocked in `beforeEach`, so no test depends on the live service.

// Waits for the query suggestion request that the page makes for `query`.
const suggestResponseFor = (page, query) => page.waitForResponse(res =>
  res.url().includes('/querySuggest') && res.request().postDataJSON()?.q === query
);

// srb-en.html uses the default configuration: up to 5 suggestions, shown from 3 characters.
const DEFAULT_SUGGESTIONS = 5;
const DEFAULT_MINIMUM_CHARS = 3;

test.describe('QS EN page', () => {
  test.beforeEach(async ({ page }) => {
    await mockSearch(page);
    await page.goto('/tests/srb-en.html');
  });

  test('query suggestion UI is initialized', async ({ page }) => {

    // Check that the search box is present and has the expected attributes and ARIA attributes/roles for query suggestions.
    const searchBox = page.locator('#sch-inp-ac');
    await expect(searchBox).toHaveAttribute('type', 'text');
    await expect(searchBox).toHaveAttribute('role', 'combobox');
    await expect(searchBox).toHaveAttribute('aria-expanded', 'false');
    await expect(searchBox).toHaveAttribute('aria-autocomplete', 'list');
    await expect(searchBox).toHaveAttribute('aria-controls', 'suggestions');

    const suggestionsList = page.locator('form[role="search"] ul#suggestions');
    await expect(suggestionsList).toHaveAttribute('role', 'listbox');
    await expect(suggestionsList).toHaveClass(/query-suggestions/);
    await expect(suggestionsList).toHaveAttribute('aria-describedby', 'sr-qs-hint');

    const hint = page.locator('form[role="search"] p#sr-qs-hint');
    await expect(hint).toHaveClass(/hidden/);
  });

  test('query suggestions appear and update while typing, then disappear when input is too short', async ({ page }) => {
    const searchBox = page.locator('#sch-inp-ac');
    const suggestionsList = page.locator('#suggestions');
    const suggestionItems = suggestionsList.locator('li.suggestion-item');

    // Move the focus to the search box so that typing will trigger query suggestions.
    await searchBox.focus();

    // Type "canada" one character at a time, asserting suggestions only appear at 3+ characters.
    for (const [i, char] of [...'canada'].entries()) {
      const typedSoFar = 'canada'.slice(0, i + 1);

      if (typedSoFar.length < DEFAULT_MINIMUM_CHARS) {

        // If fewer than 3 characters, suggestions should not be shown.
        await page.keyboard.type(char);
        await expect(searchBox).toHaveAttribute('aria-expanded', 'false');
        await expect(suggestionsList).toHaveAttribute('hidden');

      } else {

        // 3 or more characters: wait for the suggestions for what was typed, then check the list.
        const response = suggestResponseFor(page, typedSoFar);
        await page.keyboard.type(char);
        await response;
        await expect(searchBox).toHaveAttribute('aria-expanded', 'true');
        await expect(suggestionsList).not.toHaveAttribute('hidden');
        await expect(suggestionItems, `suggestions for "${typedSoFar}"`).toHaveCount(DEFAULT_SUGGESTIONS);

      }
    }

    // Backspace one character at a time. Suggestions should stay visible until input drops below 3 characters.
    for (let remaining = 'canada'.length - 1; remaining >= 0; remaining--) {
      const typedSoFar = 'canada'.slice(0, remaining);

      if (remaining >= DEFAULT_MINIMUM_CHARS) {

        // At 3 or more characters, suggestions should be shown for what is left.
        const response = suggestResponseFor(page, typedSoFar);
        await page.keyboard.press('Backspace');
        await response;
        await expect(searchBox).toHaveAttribute('aria-expanded', 'true');
        await expect(suggestionsList).not.toHaveAttribute('hidden');
        await expect(suggestionItems, `suggestions for "${typedSoFar}"`).toHaveCount(DEFAULT_SUGGESTIONS);

      } else {

        // For 0–2 characters, suggestions should be hidden.
        await page.keyboard.press('Backspace');
        await expect(searchBox).toHaveAttribute('aria-expanded', 'false');
        await expect(suggestionsList).toHaveAttribute('hidden');

      }
    }
  });

  test('clicking a query suggestion submits a search for that suggestion', async ({ page }) => {
    const searchBox = page.locator('#sch-inp-ac');
    const suggestionsList = page.locator('#suggestions');
    const suggestionItems = suggestionsList.locator('li.suggestion-item');

    // Move the focus to the search box so that typing will trigger query suggestions.
    await searchBox.focus();

    // Fill the search box in one step, so there is one request, and wait for its suggestions.
    const response = suggestResponseFor(page, 'canada');
    await searchBox.fill('canada');
    await response;
    await expect(suggestionItems).toHaveCount(DEFAULT_SUGGESTIONS);

    // Save the text from the second suggestion in the list, then click it
    const secondSuggestion = suggestionItems.nth(1);
    const suggestionText = await secondSuggestion.innerText();
    await secondSuggestion.click();

    // The suggestions box should close after clicking.
    await expect(suggestionsList).toHaveAttribute('hidden');
    await expect(searchBox).toHaveAttribute('aria-expanded', 'false');

    // The search field should show the clicked suggestion's text.
    await expect(searchBox).toHaveValue(suggestionText);

    // Results should be returned for the selected suggestion.
    const summary = page.locator('#wb-land h2');
    await expect(summary).toBeVisible();
    await expect(summary).toContainText(suggestionText);
  });

  test('query suggestions reappear when focus returns to the search box after a search', async ({ page }) => {
    const searchBox = page.locator('#sch-inp-ac');
    const suggestionsList = page.locator('#suggestions');

    // Perform a search for "canada" and load the results.
    await searchBox.focus();
    await searchBox.fill('canada');
    await searchBox.press('Enter');
    await expect(page.locator('#wb-land h2')).toContainText('canada');

    // The suggestions box should not be visible right after navigation/search.
    await expect(suggestionsList).toHaveAttribute('hidden');

    // Return focus to the search box by clicking into it, which asks for suggestions again.
    const response = suggestResponseFor(page, 'canada');
    await searchBox.click();
    await response;

    // Query suggestions should reappear
    await expect(searchBox).toHaveAttribute('aria-expanded', 'true');
    await expect(suggestionsList).not.toHaveAttribute('hidden');
  });

  test('query suggestions can be navigated and selected by keyboard', async ({ page }) => {
    const searchBox = page.locator('#sch-inp-ac');
    const suggestionsList = page.locator('#suggestions');
    const suggestionItems = suggestionsList.locator('li.suggestion-item');

    // Move the focus to the search box and clear it
    await searchBox.focus();
    await searchBox.fill('');

    // Type "canada" and wait for its suggestions; they appear once 3 characters are typed (default minimum).
    const response = suggestResponseFor(page, 'canada');
    await page.keyboard.type('canada');
    await response;
    await expect(searchBox).toHaveAttribute('aria-expanded', 'true');
    await expect(suggestionItems).toHaveCount(DEFAULT_SUGGESTIONS);

    // Tab out to the search icon — suggestions should disappear.
    await page.keyboard.press('Tab');
    await expect(suggestionsList).toHaveAttribute('hidden');

    // Shift+tab back into the search input — suggestions should reappear.
    await page.keyboard.press('Shift+Tab');
    await expect(suggestionsList).not.toHaveAttribute('hidden');
    await expect(suggestionItems.first()).toBeVisible();

    const count = await suggestionItems.count();
    const originalValue = await searchBox.inputValue();

    // Arrow down through the whole list. This lands on the last item.
    for (let i = 0; i < count; i++) {
      await page.keyboard.press('ArrowDown');
    }

    // Check that the last item is selected and has the expected ARIA attributes.
    await expect(suggestionItems.last()).toHaveClass(/selected-suggestion/);
    await expect(suggestionItems.last()).toHaveAttribute('aria-selected', 'true');

    // One more down press should wrap around back to the first item.
    await page.keyboard.press('ArrowDown');

    // Check that the first item is selected and has the expected ARIA attributes.
    await expect(suggestionItems.first()).toHaveClass(/selected-suggestion/);
    await expect(suggestionItems.first()).toHaveAttribute('aria-selected', 'true');

    // The input value should not have changed while navigating.
    await expect(searchBox).toHaveValue(originalValue);

    // The input should retain focus while navigating the list.
    await expect(searchBox).toBeFocused();

    // Arrow up from the first item should wrap backwards to the last item.
    await page.keyboard.press('ArrowUp');

    // Check that the last item is selected, has the expected ARIA attributes, and the search box still has the original value and focus.
    await expect(suggestionItems.last()).toHaveClass(/selected-suggestion/);
    await expect(suggestionItems.last()).toHaveAttribute('aria-selected', 'true');
    await expect(searchBox).toHaveValue(originalValue);
    await expect(searchBox).toBeFocused();

    // Typing while an item is highlighted should update the query. (A space keeps the same suggestions.)
    const typeResponse = suggestResponseFor(page, originalValue + ' ');
    await page.keyboard.type(' ');
    await expect(searchBox).toHaveValue(originalValue + ' ');
    await typeResponse;

    // Backspacing should update the query and trigger a new /querySuggest request.
    const backspaceResponse = suggestResponseFor(page, originalValue);
    await page.keyboard.press('Backspace');
    await expect(searchBox).toHaveValue(originalValue);
    await backspaceResponse;

    // Move to a suggestion to the second item
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('ArrowDown');

    // Check that the second item is selected and has the expected ARIA attributes.
    await expect(suggestionsList).not.toHaveAttribute('hidden');
    const activeItem = suggestionItems.nth(1);
    await expect(activeItem).toHaveClass(/selected-suggestion/);
    const activeText = await activeItem.innerText();

    // Press Enter to submit a search for the selected suggestion.
    await page.keyboard.press('Enter');

    // The suggestions box should close immediately after submitting the search.
    await expect(suggestionsList).toHaveAttribute('hidden');
    await expect(searchBox).toHaveValue(activeText);

    // The search summary should have the focus and contain the text of the suggestion we clicked on
    const summary = page.locator('#wb-land h2');
    await expect(summary).toBeVisible();
    await expect(summary).toContainText(activeText);
  });

  test.describe('when there are no suggestions', () => {

    // No suggestion in the mock contains this text, so the suggestion service answers with an empty list.
    const NO_MATCH = 'zzzzzz';

    test('the suggestions box stays closed', async ({ page }) => {
      const searchBox = page.locator('#sch-inp-ac');
      const suggestionItems = page.locator('#suggestions li.suggestion-item');

      await searchBox.focus();
      const response = suggestResponseFor(page, NO_MATCH);
      await searchBox.fill(NO_MATCH);
      await response;

      await expect(searchBox).toHaveAttribute('aria-expanded', 'false');
      await expect(page.locator('#suggestions')).toHaveAttribute('hidden');
      await expect(suggestionItems).toHaveCount(0);
    });

    test('the suggestions box closes when the query no longer has suggestions, and reopens when it does', async ({ page }) => {
      const searchBox = page.locator('#sch-inp-ac');
      const suggestionsList = page.locator('#suggestions');
      const suggestionItems = suggestionsList.locator('li.suggestion-item');

      // Open the list with a query that has suggestions.
      await searchBox.focus();
      let response = suggestResponseFor(page, 'canada');
      await searchBox.fill('canada');
      await response;
      await expect(suggestionItems).toHaveCount(DEFAULT_SUGGESTIONS);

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
      await expect(suggestionItems).toHaveCount(DEFAULT_SUGGESTIONS);
    });

    test('pressing Enter still searches for the typed text', async ({ page }) => {
      const searchBox = page.locator('#sch-inp-ac');

      await searchBox.focus();
      const response = suggestResponseFor(page, NO_MATCH);
      await searchBox.fill(NO_MATCH);
      await response;
      await searchBox.press('Enter');

      await expect(page.locator('#wb-land h2')).toContainText(NO_MATCH);
      await expect(searchBox).toHaveValue(NO_MATCH);
      await expect(page.locator('#suggestions')).toHaveAttribute('hidden');
    });
  });
});

test.describe('QS EN page — configuration options', () => {
  test.beforeEach(async ({ page }) => {
    await mockSearch(page);
    await page.goto('/tests/qs-en.html');
  });

  test('up to 10 suggestions are shown when numberOfSuggestions is set to 10', async ({ page }) => {
    const searchBox = page.locator('#sch-inp-ac');
    const suggestionItems = page.locator('#suggestions li.suggestion-item');

    // Move the focus to the search box so that typing will trigger query suggestions.
    await searchBox.focus();
    const response = suggestResponseFor(page, 'canada');
    await searchBox.fill('canada');
    await response;

    // The page asks for 10 suggestions, and the list has all 10.
    await expect(searchBox).toHaveAttribute('aria-expanded', 'true');
    await expect(suggestionItems).toHaveCount(10);
  });

});
