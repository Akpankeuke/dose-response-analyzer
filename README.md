# Dose–Response Analyzer

A single-page tool for quantal dose-response data (mortality, germination, drug response, anything counted as "responded out of exposed"). It fits probit or logit models and reports LC50 / LD50 / EC50 / ED50 with confidence limits, goodness of fit, a chart and a ready-to-paste Methods paragraph. It runs entirely in the browser; nothing is uploaded.

Open `index.html`. No server, build step or internet connection needed.

## What it does

- Maximum-likelihood probit and logit regression (IRLS), linear or log10 concentration.
- Confidence limits by Fieller's theorem (default, as in Finney, SAS and SPSS) or the delta method. If the slope is not significant the limits are reported as unbounded rather than invented.
- Abbott's correction for control mortality (automatic above 5%).
- Pearson and deviance goodness of fit; Finney's heterogeneity factor widens the limits when the fit is poor.
- Compares all four models (probit/logit × linear/log10) by AIC.
- Suggests log10 when your concentrations step up by a constant ratio.
- Saved analyses: name and keep several analyses, load, rename, delete (with Undo), update a saved one, and export or import them as a JSON file. Stored in this browser only; nothing is uploaded.
- Paste three columns straight from Excel; results update as you type; the session is remembered in this browser.
- Export: SVG and PNG chart, CSV, formatted table for Word, Methods text, print layout.
- A full web page: sticky navigation, hero, how-it-works, use cases, method, FAQ and footer, with subtle animations that respect the reduced-motion setting.

## Publishing and SEO

The page has a keyword title and description, canonical link, Open Graph and Twitter tags, JSON-LD (WebApplication and FAQPage, the latter generated from the visible FAQ), a social preview image, `robots.txt` and `sitemap.xml`. Before you publish, set your real address once:

    ./set-domain.sh https://your-domain.com

This replaces the placeholder in the canonical link, Open Graph tags, structured data, robots.txt and sitemap. Host the folder on any static host (Netlify, Cloudflare Pages, GitHub Pages). See `HOSTING.md` for the steps.

## Validation

Run `./run_tests.sh` (Node, Python with scipy, and Chrome via Playwright are needed for the last two stages).

| Suite | Checks |
|---|---|
| engine | 34 unit tests |
| published | 16 comparisons with published results: Bliss/Dobson probit and logit, the budworm data (Venables & Ripley), and the SAS PROC PROBIT documentation example |
| helpers, chart, export, compare, history | 24, 15, 19, 6, 23 |
| crosscheck | 400 random datasets against an independent scipy fit, both interval methods (agreement ~1e-9) |
| seo | 85 static checks of the page markup |
| browser | 130 checks of the interface |

Known, documented differences from other software:

- SAS computes probit standard errors from the observed information matrix; this tool and Finney use the expected information. Coefficients and LD50 agree exactly. Standard errors and limits differ in the third or fourth significant figure (logit is identical).
- Some older published standard errors come from the weights one iteration before convergence and differ by 0.03–0.3%.

## Limits

- Quantal (counted) responses only; continuous responses are not supported.
- Variation between replicates is not modelled beyond the heterogeneity factor.
- Verify results against your own method before publication.

## Files

| File | Purpose |
|---|---|
| `index.html`, `style.css`, `app.js` | Interface |
| `src/engine.js` | Fitting, intervals, Abbott |
| `src/helpers.js` | Input parsing, validation, scale suggestion |
| `src/chart.js` | SVG chart |
| `src/export.js` | Tables, CSV, HTML, Methods text |
| `src/compare.js` | Model comparison |
| `src/history.js` | Saved analyses store, export and import |
| `og-image.png`, `robots.txt`, `sitemap.xml`, `set-domain.sh` | Search and sharing files |
| `test/` | Test suites, including `published.test.js` and `crosscheck.py` |

## Code style

Four-space indentation, braces on every `if`/`for`, one declaration per line. `.editorconfig` and `.prettierrc` are included, so VS Code (with the Prettier extension) keeps the files formatted when you save.

## Pages

`index.html` (calculator and saved analyses), `how-it-works.html`, `use-cases.html`, `method.html`, `faq.html`. The menu and footer are repeated in each page, so change a link in every file. `site.js` holds the behaviour shared by all pages (menu, scroll animations, back to top); `app.js` runs only on the home page.
