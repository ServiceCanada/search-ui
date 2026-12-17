import {
  test, expect, searchFixture, mockSearch, mockQuerySuggest, json, trackSearchRequests,
} from '../support/fixtures.js';

// Description: French pages (`<html lang="fr">`) must use the French default templates, send the French
// locale to the search API, and format dates and numbers for French. These tests cover the French test
// pages: srb-fr (basic), src-fr (contextual), qs-fr and no-qs-fr (query suggestions on and off), sra-fr
// (advanced), and the top-right search box pages (qs-fr-topright, qs-fr-topright-custom).
//
// The search API, query suggestions and analytics are mocked, so results do not depend on the live index.
// Tests wrapped in `test.fail()` document known defects: they pass while the defect exists and will start
// failing once it is fixed, at which point the `test.fail()` wrapper should be removed.

const BASE_URL = '/tests';

// Default French texts from the connector's templates (src/connector.js, `initTpl()`).
const FR = {
  summary: /^193\s653 résultats de recherche pour "canada"$/,    // the thousands separator is a (narrow) no-break space
  noResultsHeading: 'Aucun résultat',
  errorHeading: 'Nous éprouvons actuellement des problèmes avec la fonction de recherche sur le site Web Canada.ca',
  pagerHeading: 'Pagination des résultats de recherche',
  hint: /^Appuyez sur les touches de direction orientées vers le haut et vers le bas/,
};

const SUGGESTIONS = {
  completions: [
    { expression: 'assurance emploi', score: 1, highlighted: '[assurance] [emploi]', executableConfidence: 1 },
    { expression: 'assurance maladie', score: 1, highlighted: '[assurance] [maladie]', executableConfidence: 1 },
  ],
  responseId: 'suggest-response-fr',
};

// Mocks the search API and the query suggestions. `search` returns the body for a search request.
// (Analytics is mocked for every test.)
async function mockApis(page, { search = () => searchFixture } = {}) {
  await mockSearch(page, route => {
    const body = JSON.parse(route.request().postData() ?? '{}');
    return json(search(body))(route);
  });
  await mockQuerySuggest(page, SUGGESTIONS);
}

const pagerButtons = page => page.locator('#pager button.page-button:not(.paginate-prev):not(.paginate-next)');

test.describe('French pages', () => {
  test.describe('Search results', () => {

    // Pages that show results in the page, with the origin they report to the search platform.
    const resultPages = [
      { name: 'srb-fr (basic)', file: 'srb-fr', originLevel3: '/fr/sr/srb.html' },
      { name: 'src-fr (contextual)', file: 'src-fr', originLevel3: '/fr/emploi-developpement-social/rechercher.html' },
      { name: 'qs-fr (query suggestions)', file: 'qs-fr', originLevel3: '/fr/sr/srb.html' },
      { name: 'no-qs-fr (no query suggestions)', file: 'no-qs-fr', originLevel3: '/fr/sr/srb.html' },
    ];

    for (const { name, file, originLevel3 } of resultPages) {
      test.describe(name, () => {
        test.beforeEach(async ({ page }) => {
          await mockApis(page);
        });

        test('the search request uses the French locale and the page\'s origin', async ({ page }) => {
          const requests = trackSearchRequests(page);

          await page.goto(`${BASE_URL}/${file}.html#q=canada`);
          await expect(page.locator('#result-list section').first()).toBeVisible();

          expect(requests).toHaveLength(1);
          expect(requests[0].locale).toBe('fr');
          expect(requests[0].q).toBe('canada');
          expect(requests[0].analytics.originLevel3).toBe(originLevel3);
          expect(requests[0].mlParameters.filters.c_context_searchpageurl).toBe(originLevel3);
        });

        test('the summary is in French, with a French-formatted result count, and takes focus', async ({ page }) => {
          await page.goto(`${BASE_URL}/${file}.html#q=canada`);

          const summary = page.locator('#wb-land #query-summary h2');
          await expect(summary).toHaveText(FR.summary);
          await expect(summary).toBeFocused();
        });

        test('the pager is labelled in French', async ({ page }) => {
          await page.goto(`${BASE_URL}/${file}.html#q=canada`);
          await expect(pagerButtons(page).first()).toBeVisible();

          // The visible text and the screen reader text are both French. The label of a button is its visible
          // text followed by its visually hidden text.
          const previous = page.locator('#pager button.paginate-prev');
          const next = page.locator('#pager button.paginate-next');
          await expect(page.locator('.wb-paginate-pager p.wb-inv')).toHaveText(FR.pagerHeading);
          await expect(next).toHaveText('Suivante: Page suivante des résultats de recherche');
          await expect(pagerButtons(page).nth(1)).toHaveText('2: Page 2 des résultats de recherche');
          await expect(pagerButtons(page).first()).toHaveText('1: Page 1 des résultats de recherche');
          await expect(pagerButtons(page).first()).toHaveAttribute('aria-current', 'page');

          // The Previous button is only offered once there is a page before the current one.
          await expect(previous).toBeHidden();
          await next.click();
          await expect(previous).toBeVisible();
          await expect(previous).toHaveText('Précédente: Page précédente des résultats de recherche');
        });
      });
    }

    test.describe('result template', () => {
      // The result date is converted to the browser's time zone, so pin it to get a stable day.
      test.use({ timezoneId: 'America/Toronto' });

      test('a result shows its title, link and French long date', async ({ page }) => {
        await mockApis(page);
        await page.goto(`${BASE_URL}/srb-fr.html#q=canada`);

        const first = page.locator('#result-list section').first();
        const data = searchFixture.results[0];

        await expect(first.locator('a.result-link')).toHaveText(data.title);
        await expect(first.locator('a.result-link')).toHaveAttribute('href', data.clickUri);

        // The fixture's first result is dated 2026-06-12 (UTC).
        await expect(first.locator('time')).toHaveText('12 juin 2026');
        await expect(first.locator('time')).toHaveAttribute('datetime', '2026-06-12');
      });
    });

    test('the analytics events are sent in French', async ({ page }) => {
      await mockApis(page);

      const [analyticsRequest] = await Promise.all([
        page.waitForRequest(req => req.url().includes('/rest/v15/analytics/search')),
        page.goto(`${BASE_URL}/srb-fr.html#q=canada`),
      ]);

      const payload = JSON.parse(analyticsRequest.postData());
      expect(payload.language).toBe('fr');
      expect(payload.originLevel3).toBe('/fr/sr/srb.html');
    });

    test('a search submitted from the search box returns French results', async ({ page }) => {
      await mockApis(page);
      const requests = trackSearchRequests(page);
      await page.goto(`${BASE_URL}/srb-fr.html`);

      await page.locator('#sch-inp-ac').fill('canada');
      await page.keyboard.press('Enter');

      await expect(page.locator('#query-summary h2')).toHaveText(FR.summary);
      expect(requests.at(-1).locale).toBe('fr');
    });
  });

  test.describe('No results, errors and corrections', () => {

    test('a search without results shows the French "no results" message with French links', async ({ page }) => {
      await mockApis(page, { search: () => ({ ...searchFixture, results: [], totalCount: 0, totalCountFiltered: 0 }) });
      await page.goto(`${BASE_URL}/srb-fr.html#q=canada`);

      const heading = page.locator('#wb-land #query-summary h2');
      await expect(heading).toHaveText(FR.noResultsHeading);
      await expect(heading).toBeFocused();
      await expect(page.locator('#query-summary')).toContainText('Aucun résultat ne correspond à vos critères de recherche.');
      await expect(page.locator('#query-summary').getByRole('link', { name: 'trucs de recherche' })).toHaveAttribute('href', '/fr/sr/tr.html');
      await expect(page.locator('#query-summary').getByRole('link', { name: 'recherche avancée' })).toHaveAttribute('href', '/fr/sr/srb/sra.html');
    });

    test('an empty search after a search shows the French "no results" message', async ({ page }) => {
      await mockApis(page);
      await page.goto(`${BASE_URL}/srb-fr.html#q=canada`);
      await expect(page.locator('#query-summary h2')).toHaveText(FR.summary);

      // Clear the search box and submit again.
      await page.locator('#sch-inp-ac').fill('');
      await page.keyboard.press('Enter');

      await expect(page.locator('#query-summary h2')).toHaveText(FR.noResultsHeading);
      await expect(page.locator('#query-summary h2')).toBeFocused();
    });

    // The results section is only added to the page once a search has run, so submitting an empty search box on
    // a fresh page shows nothing, in French as in English. This is intended.
    test('an empty search on a fresh page does nothing', async ({ page }) => {
      await mockApis(page);
      const requests = trackSearchRequests(page);
      await page.goto(`${BASE_URL}/srb-fr.html`);
      const searchBox = page.locator('#sch-inp-ac');

      await searchBox.focus();
      await page.keyboard.press('Enter');
      await expect(searchBox).toBeFocused();

      // The connector handled the submit (the page did not reload with "?q="), and nothing was searched or shown.
      await expect(page).toHaveURL(`${BASE_URL}/srb-fr.html`);
      await expect(page.locator('#wb-land')).toHaveCount(0);
      await expect(page.locator('#query-summary')).toHaveCount(0);
      await page.waitForLoadState('networkidle');
      expect(requests).toHaveLength(0);

      // The page still works: the next real search shows French results.
      await searchBox.fill('canada');
      await page.keyboard.press('Enter');
      await expect(page.locator('#query-summary h2')).toHaveText(FR.summary);
    });

    test('a failed search shows the French error message', async ({ page }) => {
      await page.route('**/rest/search**', route => route.fulfill({
        status: 500,
        contentType: 'application/json',
        body: JSON.stringify({ message: 'error' }),
      }));
      await page.goto(`${BASE_URL}/srb-fr.html#q=canada`);

      const heading = page.locator('#wb-land #query-summary h2');
      await expect(heading).toHaveText(FR.errorHeading);
      await expect(heading).toBeFocused();
      await expect(page.locator('#query-summary')).toContainText('L\'équipe chargée de rétablir les services touchés');
    });

    test('a French page without an access token shows the French error message', async ({ page }) => {
      // There is no French no-token test page, and none is needed: blank the token of srb-fr.html when it is served.
      await page.route('**/tests/srb-fr.html', async route => {
        const response = await route.fetch();
        const html = (await response.text()).replace(/"accessToken"\s*:\s*"[^"]*"/, '"accessToken": ""');
        await route.fulfill({ response, body: html });
      });
      const requests = [];
      page.on('request', req => { if (/coveo\.com|\/rest\/(search|v15)/.test(req.url())) requests.push(req.url()); });

      await page.goto(`${BASE_URL}/srb-fr.html`);

      await expect(page.locator('#wb-land #query-summary h2')).toHaveText(FR.errorHeading);
      expect(requests).toEqual([]);
    });

    test('a "did you mean" suggestion is shown in French and applies the correction when clicked', async ({ page }) => {
      const misspelled = {
        ...searchFixture,
        results: [],
        totalCount: 0,
        totalCountFiltered: 0,
        queryCorrection: {
          correctedQuery: 'canada',
          originalQuery: 'canda',
          wordCorrections: [{ offset: 0, length: 5, originalWord: 'canda', correctedWord: 'canada' }],
        },
      };
      await mockApis(page, { search: body => body.q === 'canda' ? misspelled : searchFixture });
      const requests = trackSearchRequests(page);

      await page.goto(`${BASE_URL}/srb-fr.html#q=canda`);

      const suggestion = page.locator('#did-you-mean');
      await expect(suggestion).toHaveText('Rechercher plutôt canada ?');

      await suggestion.getByRole('button', { name: 'canada' }).click();

      await expect(page.locator('#sch-inp-ac')).toHaveValue('canada');
      await expect(page.locator('#query-summary h2')).toHaveText(FR.summary);
      expect(requests.map(r => r.q)).toEqual(['canda', 'canada']);
      await expect(suggestion).toBeEmpty();
    });
  });

  test.describe('Query suggestions (qs-fr, no-qs-fr)', () => {

    test.beforeEach(async ({ page }) => {
      await mockApis(page);
    });

    test('suggestions are requested in French and the keyboard hint is in French', async ({ page }) => {
      let suggestRequest;
      page.on('request', req => { if (req.url().includes('/querySuggest')) suggestRequest = JSON.parse(req.postData()); });
      await page.goto(`${BASE_URL}/qs-fr.html`);

      await expect(page.locator('#sr-qs-hint')).toHaveText(FR.hint);
      await expect(page.locator('#suggestions')).toHaveAttribute('aria-describedby', 'sr-qs-hint');

      const searchBox = page.locator('#sch-inp-ac');
      await searchBox.focus();
      await searchBox.fill('assurance');

      await expect(searchBox).toHaveAttribute('aria-expanded', 'true');
      await expect(page.locator('#suggestions li.suggestion-item')).toHaveText(['assurance emploi', 'assurance maladie']);
      expect(suggestRequest.locale).toBe('fr');
      expect(suggestRequest.q).toBe('assurance');
    });

    test('clicking a suggestion searches for it and shows the results in French', async ({ page }) => {
      const requests = trackSearchRequests(page);
      await page.goto(`${BASE_URL}/qs-fr.html`);

      const searchBox = page.locator('#sch-inp-ac');
      await searchBox.focus();
      await searchBox.fill('assurance');
      await page.locator('#suggestions li.suggestion-item').nth(1).click();

      await expect(searchBox).toHaveValue('assurance maladie');
      await expect(page.locator('#query-summary h2')).toContainText('résultats de recherche pour "assurance maladie"');
      expect(requests.at(-1).locale).toBe('fr');
    });

    test('no-qs-fr has no query suggestion UI and requests no suggestions', async ({ page }) => {
      let suggestRequestSeen = false;
      page.on('request', req => { if (req.url().includes('/querySuggest')) suggestRequestSeen = true; });
      await page.goto(`${BASE_URL}/no-qs-fr.html`);

      const searchBox = page.locator('#sch-inp-ac');
      await expect(searchBox).not.toHaveAttribute('role', 'combobox');
      await expect(page.locator('#suggestions')).toHaveCount(0);
      await expect(page.locator('#sr-qs-hint')).toHaveCount(0);

      await searchBox.focus();
      await searchBox.fill('assurance');
      await page.waitForLoadState('networkidle');

      expect(suggestRequestSeen).toBe(false);
    });
  });

  test.describe('Query suggestions in the top-right search box', () => {

    // These pages use src/suggestions.js and send the visitor to the real canada.ca results page, so that
    // host is stubbed to keep the tests from leaving localhost.
    const topRightPages = [
      { name: 'default (3 character minimum)', file: 'qs-fr-topright', minimum: 3 },
      { name: 'custom (1 character minimum)', file: 'qs-fr-topright-custom', minimum: 1 },
    ];

    for (const { name, file, minimum } of topRightPages) {
      test.describe(name, () => {
        test.beforeEach(async ({ page }) => {
          await mockApis(page);
          await page.route('https://www.canada.ca/**', route => route.fulfill({
            status: 200,
            contentType: 'text/html',
            body: '<html><body>stubbed</body></html>',
          }));
        });

        test('suggestions are requested in French and the keyboard hint is in French', async ({ page }) => {
          let suggestRequest;
          page.on('request', req => { if (req.url().includes('/querySuggest')) suggestRequest = JSON.parse(req.postData()); });
          await page.goto(`${BASE_URL}/${file}.html`);

          await expect(page.locator('#sr-qs-hint')).toHaveText(FR.hint);

          const searchBox = page.locator('#wb-srch-q');
          await searchBox.focus();
          await searchBox.fill('assurance');

          await expect(searchBox).toHaveAttribute('aria-expanded', 'true');
          await expect(page.locator('#suggestions li.suggestion-item')).toHaveText(['assurance emploi', 'assurance maladie']);
          expect(suggestRequest.locale).toBe('fr');
        });

        test('selecting a suggestion goes to the French results page', async ({ page }) => {
          await page.goto(`${BASE_URL}/${file}.html`);

          const searchBox = page.locator('#wb-srch-q');
          await searchBox.focus();
          await searchBox.fill('assurance');
          await expect(page.locator('#suggestions li.suggestion-item').first()).toBeVisible();
          await page.keyboard.press('ArrowDown');

          await Promise.all([
            page.waitForURL(/canada\.ca\/fr\/sr\/srb\.html\?/),
            page.keyboard.press('Enter'),
          ]);

          const url = new URL(page.url());
          expect(url.pathname).toBe('/fr/sr/srb.html');
          expect(url.searchParams.get('q')).toBe('assurance emploi');
          expect(url.searchParams.get('actionCause')).toBe('omniboxFromLink');
        });

        test(`suggestions open once ${minimum} character${minimum > 1 ? 's are' : ' is'} typed, and not before`, async ({ page }) => {
          await page.goto(`${BASE_URL}/${file}.html`);

          const searchBox = page.locator('#wb-srch-q');
          await searchBox.focus();

          // One character short of the minimum (nothing to type for a 1 character minimum).
          if (minimum > 1) {
            await searchBox.fill('a'.repeat(minimum - 1));
            await page.waitForLoadState('networkidle');
            await expect(searchBox).toHaveAttribute('aria-expanded', 'false');
          }

          await searchBox.fill('a'.repeat(minimum));
          await expect(searchBox).toHaveAttribute('aria-expanded', 'true');
        });
      });
    }
  });

  test.describe('Advanced search (sra-fr)', () => {

    test.beforeEach(async ({ page }) => {
      await mockApis(page);
    });

    test('the form is in French', async ({ page }) => {
      await page.goto(`${BASE_URL}/sra-fr.html`);

      await expect(page.getByLabel('tous les mots suivants :')).toBeVisible();
      await expect(page.getByLabel('ce mot ou groupe de mots exact :')).toBeVisible();
      await expect(page.getByLabel('l\'un des mots suivants :')).toBeVisible();
      await expect(page.getByLabel('aucun des mots suivants :')).toBeVisible();
      await expect(page.getByLabel('dernière mise à jour :')).toBeVisible();
      await expect(page.getByLabel('site ou domaine :')).toBeVisible();
      await expect(page.getByLabel('termes paraissant :')).toBeVisible();
      await expect(page.getByRole('button', { name: 'Recherche', exact: true })).toBeVisible();
    });

    test('submitting the form sends a French search and shows French results', async ({ page }) => {
      const requests = trackSearchRequests(page);
      await page.goto(`${BASE_URL}/sra-fr.html`);

      await page.getByLabel('ce mot ou groupe de mots exact :').fill('assurance emploi');
      await Promise.all([
        page.waitForURL(/\/tests\/sra-fr\.html\?.*exctq=assurance\+emploi/),
        page.getByRole('button', { name: 'Recherche', exact: true }).click(),
      ]);
      await expect(page.locator('#result-list section').first()).toBeVisible();

      // The exact phrase is quoted, as on the English page, and the request uses the French locale.
      expect(requests).toHaveLength(1);
      expect(requests[0].locale).toBe('fr');
      expect(requests[0].q.trim()).toBe('("assurance emploi")');
      expect(requests[0].analytics.originLevel3).toBe('/fr/sr/srb/sra.html');

      // An advanced search has no query text, so the summary only shows the count.
      await expect(page.locator('#query-summary h2')).toHaveText(/^193\s653 résultats de recherche$/);
      await expect(page.locator('.wb-paginate-pager p.wb-inv')).toHaveText(FR.pagerHeading);
    });
  });

  test.describe('Language detection', () => {

    // Serves a French test page with a different `lang` on the <html> element.
    async function servePageWithLang(page, file, lang) {
      await page.route(`**/tests/${file}.html`, async route => {
        const response = await route.fetch();
        const html = (await response.text()).replace(/(<html[^>]*?\blang=")[^"]*(")/, `$1${lang}$2`);
        await route.fulfill({ response, body: html });
      });
    }

    test('lang="fr-CA" sends the French locale to the search API', async ({ page }) => {
      await mockApis(page);
      await servePageWithLang(page, 'srb-fr', 'fr-CA');
      const requests = trackSearchRequests(page);

      await page.goto(`${BASE_URL}/srb-fr.html#q=canada`);
      await expect(page.locator('#result-list section').first()).toBeVisible();

      expect(requests[0].locale).toBe('fr');
    });

    // The locale check uses `lang.startsWith('fr')`, but the default templates compare the attribute with
    // `lang === 'fr'`. A page with a regional French code gets French search results in English templates.
    test('lang="fr-CA" shows the French templates', async ({ page }) => {
      test.fail(true, 'the default templates only recognize lang="fr", so a regional code like "fr-CA" gets the English templates');

      await mockApis(page);
      await servePageWithLang(page, 'srb-fr', 'fr-CA');
      await page.goto(`${BASE_URL}/srb-fr.html#q=canada`);

      await expect(page.locator('#query-summary h2')).toHaveText(FR.summary);
      await expect(page.locator('#pager button.paginate-next')).toHaveText('Suivante: Page suivante des résultats de recherche');
    });
  });

  test.describe('Dates', () => {

    // The connector converts the result date, which Coveo reports in UTC, to the browser's time zone. It
    // shifts the date by the zone's offset to build the `datetime` attribute, but formats the visible date
    // with the same zone, so the two can differ by one day. This only shows in zones east of UTC.
    test.describe('in a time zone east of UTC (Pacific/Auckland)', () => {
      test.use({ timezoneId: 'Pacific/Auckland' });

      test('the datetime attribute matches the displayed French date', async ({ page }) => {
        test.fail(true, 'datetime is one day earlier than the displayed date in time zones east of UTC');

        await mockApis(page);
        await page.goto(`${BASE_URL}/srb-fr.html#q=canada`);

        const time = page.locator('#result-list section').first().locator('time');
        await expect(time).toHaveText('12 juin 2026');
        await expect(time).toHaveAttribute('datetime', '2026-06-12');
      });
    });
  });
});
