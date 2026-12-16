import { test, expect, searchFixture, mockSearch, json, trackSearchRequests } from '../support/fixtures.js';

// The search API is mocked (see support/fixtures.js), so these tests do not depend on the live index. The
// response depends on the query: a normal query gets the fixture, `NO_RESULTS_QUERY` gets no results, and
// "sign-in" gets a query pipeline notification trigger like the one configured in the real organization.
const NO_RESULTS_QUERY = 'sdfsafasdfsdfsdfsdfsdfsdf';

const noResults = { ...searchFixture, results: [], totalCount: 0, totalCountFiltered: 0 };

const withTrigger = {
  ...searchFixture,
  triggers: [{
    type: 'notify',
    content: '<h2>You may want to narrow down your search</h2><p>Try a more specific search term.</p>',
  }],
};

function searchResponseFor(route) {
  const { q } = route.request().postDataJSON();
  if (q === NO_RESULTS_QUERY) return json(noResults)(route);
  if (q === 'sign-in') return json(withTrigger)(route);
  return json(searchFixture)(route);
}

test.describe('SRB EN page', () => {
  test.beforeEach(async ({ page }) => {
    await mockSearch(page, searchResponseFor);
    await page.goto('/tests/srb-en.html');
  });

  test.describe('Startup and init', () => {

    test('search library initializes successfully', async ({ page, context }) => {
      // A query in the URL hash is required to trigger Coveo's first API call,
      // which is what sets the tracking cookie and localStorage item.
      await page.goto('/tests/srb-en.html#q=canada');

      // Give the connector library a chance to set coveo_visitorId cookie
      await page.waitForFunction(
        () => document.cookie.includes('coveo_visitorId') || window.__coveoInitialized,
        { timeout: 5000 }
      ).catch(() => {});

      // Fetch cookies via the browser context rather than JS so HttpOnly cookies are included.
      const cookies = await context.cookies(page.url());
      const visitorCookie = cookies.find(c => c.name === 'coveo_visitorId');
      expect(visitorCookie, 'coveo_visitorId cookie should exist').toBeTruthy();

      await page.waitForFunction(() => localStorage.getItem('visitorId') !== null, { timeout: 5000 });
      const visitorId = await page.evaluate(() => localStorage.getItem('visitorId'));
      expect(visitorId, 'visitorId localStorage item should exist').toBeTruthy();
    });

    test('search box and config are present', async ({ page }) => {
      await expect(page.locator('#sch-inp-ac')).toBeVisible();

      // connector.js reads the data-gc-search attribute to configure the Coveo search engine.
      // Look for it on the page and assert that it has a non-empty value.
      const configEl = page.locator('[data-gc-search]');
      await expect(configEl).toBeAttached();
      const attrValue = await configEl.getAttribute('data-gc-search');
      expect(attrValue).toBeTruthy();
    });

  })

  test.describe('Search and search box', () => {

    test('basic keyword search via keyboard submit', async ({ page }) => {

      // Focus the search box, type a query, and submit via Enter key.
      await page.locator('#sch-inp-ac').focus();
      await page.keyboard.type('Canada');
      await page.keyboard.press('Enter');

      // The search results summary should be visible, have the focus, and contain the query text.
      const summary = page.locator('#wb-land h2');
      await expect(summary).toBeFocused();
      await expect(summary).toBeVisible();
      await expect(summary).toContainText('Canada');

      // After keyboard interaction, the browser shows a visible focus ring (:focus-visible is true).
      const hasFocusRing = await summary.evaluate(el => el.matches(':focus-visible'));
      expect(hasFocusRing, 'focus ring should be visible after keyboard submit').toBe(true);

      await expect(page.locator('#sch-inp-ac')).toHaveValue('Canada');
    });

    test('basic keyword search via mouse submit', async ({ page }) => {

      // Focus the search box, type a query, and submit via mouse click on the submit button.
      await page.locator('#sch-inp-ac').click();
      await page.keyboard.type('Canada');
      await page.locator('form[role="search"] button[type="submit"]').click();

      // Same as above. The search results summary should be visible, have the focus, and contain the query text.
      const summary = page.locator('#wb-land h2');
      await expect(summary).toBeFocused();
      await expect(summary).toBeVisible();
      await expect(summary).toContainText('Canada');

      // After mouse interaction, the browser suppresses the focus ring (:focus-visible is false).
      const hasFocusRing = await summary.evaluate(el => el.matches(':focus-visible'));
      expect(hasFocusRing, 'focus ring should not be visible after mouse submit').toBe(false);

      await expect(page.locator('#sch-inp-ac')).toHaveValue('Canada');
    });

    test('no results message is shown for an unmatched query', async ({ page }) => {

      // Perform a search for a query that returns no results
      await page.locator('#sch-inp-ac').focus();
      await page.keyboard.type(NO_RESULTS_QUERY);
      await page.keyboard.press('Enter');

      // The search results summary should be visible, have the focus, and contain the "No results" message.
      const summary = page.locator('#wb-land h2');
      await expect(summary).toBeFocused();
      await expect(summary).toBeVisible();
      await expect(summary).toContainText('No results');

      // After keyboard interaction, the browser shows a visible focus ring (:focus-visible is true).
      const hasFocusRing = await summary.evaluate(el => el.matches(':focus-visible'));
      expect(hasFocusRing, 'focus ring should be visible after keyboard submit').toBe(true);
    });

    test('no results message is shown for an empty query', async ({ page }) => {

      // First perform a successful search so the search box has a value to clear.
      await page.locator('#sch-inp-ac').focus();
      await page.keyboard.type('benefits');
      await page.keyboard.press('Enter');
      await expect(page.locator('#wb-land h2')).toBeVisible();
      await expect(page.locator('#wb-land h2')).toContainText('benefits');

      // Return to the search box and clear the query one character at a time.
      await page.locator('#sch-inp-ac').focus();
      await page.keyboard.press('End');
      for (let i = 0; i < 'benefits'.length; i++) {
        await page.keyboard.press('Backspace');
      }
      await page.keyboard.press('Enter');

      // The search results summary should be visible, have the focus, and contain the "No results" message.
      const summary = page.locator('#wb-land h2');
      await expect(summary).toBeFocused();
      await expect(summary).toBeVisible();
      await expect(summary).toContainText('No results');
    });

    // The results section is only added to the page once a search has run, so there is nowhere to show the
    // "No results" message yet. Submitting an empty search box on a fresh page does nothing. This is intended.
    test('submitting an empty search box on a fresh page does nothing', async ({ page }) => {
      const requests = trackSearchRequests(page);
      const searchBox = page.locator('#sch-inp-ac');

      // Submit with the Enter key, then with the Search button.
      await searchBox.focus();
      await page.keyboard.press('Enter');
      await expect(searchBox).toBeFocused();
      await page.getByRole('button', { name: 'Search', exact: true }).click();

      // The connector handled the submit (the page did not reload with "?q="), and nothing was searched or shown.
      await expect(page).toHaveURL('/tests/srb-en.html');
      await expect(page.locator('#wb-land')).toHaveCount(0);
      await expect(page.locator('#query-summary')).toHaveCount(0);
      await page.waitForLoadState('networkidle');
      expect(requests).toHaveLength(0);

      // The page still works: the next real search shows its results.
      await searchBox.fill('benefits');
      await page.keyboard.press('Enter');
      await expect(page.locator('#wb-land #query-summary h2')).toContainText('benefits');
      await expect(page.locator('#result-list section').first()).toBeVisible();
    });

    test('search from URL / deep-link populates the search box and results automatically', async ({ page }) => {

      // Load a query via the URL to trigger a search on page load. 
      await page.goto('/tests/srb-en.html?q=benefits');

      // The search box should be populated with the query and the results summary should contain the query text.
      const summary = page.locator('#wb-land h2');
      await expect(page.locator('#sch-inp-ac')).toHaveValue('benefits');
      await expect(summary).toBeVisible();
      await expect(summary).toContainText('benefits');
    });

  })


  test.describe('Paging', () => {
    
    // Helper: Perform a search that returns enough results to page through, then scroll to the pager.
    async function performSearchAndScrollToPager( page ) {
      await page.locator( '#sch-inp-ac' ).focus();
      await page.keyboard.type( 'Canada' );
      await page.keyboard.press( 'Enter' );
      await page.waitForLoadState( 'networkidle' );

      const pager = page.locator( '#pager' );
      await pager.scrollIntoViewIfNeeded();
      return pager;
    }

    // Helper: Locate the numbered page buttons, excluding the "Previous"/"Next" buttons.
    function pageButton( pager, pageNumber ) {
      return pager.locator( 'button.page-button:not(.paginate-prev):not(.paginate-next)' ).nth( pageNumber - 1 );
    }

    // Helper: Assert that the pager's active page button has the expected page number and is marked as current.
    async function expectActivePage( pager, pageNumber ) {
      const activeButton = pager.locator( 'li.active button' );
      await expect( activeButton ).toHaveAttribute( 'aria-current', 'page' );
      await expect( activeButton ).toContainText( `${pageNumber}:` );
    }

    test( 'next/prev buttons via mouse', async ( { page } ) => {

      // Perform a search, then scroll to the pager.
      const pager = await performSearchAndScrollToPager( page );
      const nextButton = pager.locator( 'button.paginate-next' );
      const prevButton = pager.locator( 'button.paginate-prev' );
      const summary = page.locator( '#wb-land h2' );

      // Previous button is not shown while on page 1.
      await expect( prevButton ).not.toBeVisible();

      // Click the "Next" button to go to page 2. 
      // Check that we now have a "Previous" button, the correct page link is active, 
      // and that the results summary has focus.
      await nextButton.click();
      await expectActivePage( pager, 2 );
      await expect( prevButton ).toBeVisible();
      await expect( summary ).toBeFocused();

      // Click the "Next" button to go to page 3. 
      // Check that the correct page link is active, and that the results summary has focus.
      await nextButton.click();
      await expectActivePage( pager, 3 );
      await expect( summary ).toBeFocused();

      // Click the "Previous" button to go back to page 2. 
      // Check that the correct page link is active, and that the results summary has focus.
      await prevButton.click();
      await expectActivePage( pager, 2 );
      await expect( summary ).toBeFocused();

      // Click the "Previous" button to go back to page 1. 
      // Check that the correct page link is active, the "Previous" has disappeared, 
      // and that the results summary has focus.
      await prevButton.click();
      await expectActivePage( pager, 1 );
      await expect( prevButton ).not.toBeVisible();
      await expect( summary ).toBeFocused();
    } );

    test( 'next/prev buttons via keyboard', async ( { page } ) => {

      // Perform a search, then scroll to the pager.
      const pager = await performSearchAndScrollToPager( page );
      const nextButton = pager.locator( 'button.paginate-next' );
      const prevButton = pager.locator( 'button.paginate-prev' );
      const summary = page.locator( '#wb-land h2' );

      // Previous button is not shown while on page 1.
      await expect( prevButton ).not.toBeVisible();

      // Move the focus to the "Next" button and press Enter to go to page 2. 
      // Check that we now have a "Previous" button and that the results summary has focus.
      await nextButton.focus();
      await page.keyboard.press( 'Enter' );
      await expectActivePage( pager, 2 );
      await expect( prevButton ).toBeVisible();
      await expect( summary ).toBeFocused();

      // Move the focus to the "Next" button and press Enter to go to page 3. 
      // Check that the correct page link is active, and that the results summary has focus.
      await nextButton.focus();
      await page.keyboard.press( 'Enter' );
      await expectActivePage( pager, 3 );
      await expect( summary ).toBeFocused();

      // Move the focus to the "Previous" button and press Enter to return to page 2. 
      // Check that the correct page link is active, and that the results summary has focus.
      await prevButton.focus();
      await page.keyboard.press( 'Enter' );
      await expectActivePage( pager, 2 );
      await expect( summary ).toBeFocused();

      // Move the focus to the "Previous" button and press Enter to return to page 1. 
      // Check that the correct page link is active, the "Previous" has disappeared, 
      // and that the results summary has focus.
      await prevButton.focus();
      await page.keyboard.press( 'Enter' );
      await expectActivePage( pager, 1 );
      await expect( prevButton ).not.toBeVisible();
      await expect( summary ).toBeFocused();
    } );

    test( 'direct selection via mouse', async ( { page } ) => {

      // Perform a search, then scroll to the pager.
      const pager = await performSearchAndScrollToPager( page );
      const prevButton = pager.locator( 'button.paginate-prev' );
      const summary = page.locator( '#wb-land h2' );

      // Click on the page 3 button with the mouse.
      // Check that the correct page link is active, we now have a "Previous" button, and that 
      // the results summary has focus.
      await pageButton( pager, 3 ).click();
      await expectActivePage( pager, 3 );
      await expect( prevButton ).toBeVisible();
      await expect( summary ).toBeFocused();

      // Click on the page 1 button with the mouse.
      // Check that the correct page link is active, the "Previous" button is gone, and that 
      // the results summary has focus.
      await pageButton( pager, 1 ).click();
      await expectActivePage( pager, 1 );
      await expect( prevButton ).not.toBeVisible();
      await expect( summary ).toBeFocused();
    } );

    test( 'direct selection via keyboard', async ( { page } ) => {

      // Perform a search, then scroll to the pager.
      const pager = await performSearchAndScrollToPager( page );
      const prevButton = pager.locator( 'button.paginate-prev' );
      const summary = page.locator( '#wb-land h2' );

      // Move the focus to the "page 3" button and press Enter. 
      // Check that the correct page link is active, we now have a "Previous" button, and that 
      // the results summary has focus.
      await pageButton( pager, 3 ).focus();
      await page.keyboard.press( 'Enter' );
      await expectActivePage( pager, 3 );
      await expect( prevButton ).toBeVisible();
      await expect( summary ).toBeFocused();

      // Move the focus to the "page 1" button and press Enter. 
      // Check that the correct page link is active, the "Previous" button is gone, and that 
      // the results summary has focus.
      await pageButton( pager, 1 ).focus();
      await page.keyboard.press( 'Enter' );
      await expectActivePage( pager, 1 );
      await expect( prevButton ).not.toBeVisible();
      await expect( summary ).toBeFocused();
    } );

    test( 'deep linking selection', async ( { page } ) => {

      // Perform a search, scroll to the pager, and click on the page 3 button to go to page 3.
      const pager = await performSearchAndScrollToPager( page );
      await pageButton( pager, 3 ).click();
      await page.waitForLoadState( 'networkidle' );

      // Check that the URL has the correct paging offset
      expect( page.url() ).toContain( 'firstResult=20' );

      // Navigate to page 2 by modifying the paging offset in the URL.
      const pageTwoUrl = page.url().replace( /firstResult=\d+/, 'firstResult=10' );
      await page.goto( pageTwoUrl );
      await page.waitForLoadState( 'networkidle' );

      // Check that the correct page link is active and that there's a "Previous" button.
      const reloadedPager = page.locator( '#pager' );
      await reloadedPager.scrollIntoViewIfNeeded();
      await expectActivePage( reloadedPager, 2 );
      await expect( reloadedPager.locator( 'button.paginate-prev' ) ).toBeVisible();
    } );
  } );

  test.describe( 'Trigger', () => {

    // The mocked response for "sign-in" has a query pipeline notification trigger.
    test( 'query pipeline trigger is shown above the results and takes focus', async ( { page } ) => {

      // Perform a search that triggers the query pipeline notification trigger.
      await page.locator( '#sch-inp-ac' ).focus();
      await page.keyboard.type( 'sign-in' );
      await page.keyboard.press( 'Enter' );
      await page.waitForLoadState( 'networkidle' );
      const trigger = page.locator( '#notification-trigger' );
      const triggerHeading = trigger.locator( 'h2' );
      const summary = page.locator( '#query-summary h2' );

      // The trigger box should be visible and contain "You may want to narrow down your search"
      await expect( trigger ).toBeVisible();
      await expect( trigger ).toContainText( 'You may want to narrow down your search' );

      // The trigger box should be above the search summary in the DOM.
      const position = await page.evaluate( () => {
        const notification = document.querySelector( '#notification-trigger' );
        const querySummary = document.querySelector( '#query-summary' );
        return notification.compareDocumentPosition( querySummary ) & Node.DOCUMENT_POSITION_FOLLOWING ? 'before' : 'after';
      } );
      expect( position ).toBe( 'before' );

      // Focus goes to the trigger box, not the search summary.
      await expect( triggerHeading ).toBeFocused();
      await expect( summary ).not.toBeFocused();
    } );
  } );

});
