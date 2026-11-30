# Hosting the Dose–Response Analyzer

This app is a static website: plain HTML, CSS and JavaScript. It needs no server, no database and no API key, and nothing a visitor types leaves their browser (saved analyses stay in that browser's storage). Any static host works.

## 1. Set your address

    ./set-domain.sh https://your-real-domain.com

This replaces the placeholder in the canonical links, social tags, structured data, robots.txt and sitemap.xml. Do it before uploading.

## 2. Upload

- **Netlify or Cloudflare Pages (recommended):** drag the project folder into the dashboard. No build command; publish directory is the root. The `_headers` file adds security headers automatically and `404.html` is used for wrong addresses.
- **GitHub Pages:** push the folder to a repository and enable Pages. It works, but `_headers` is ignored, so the extra security headers are not applied.
- **Your own server (nginx, Apache):** copy the files to the web root, serve `404.html` for missing pages, and copy the headers from `_headers` into your server configuration.

## 3. After it is live

- Open the home page, click "Try an example", and check the chart and the download buttons.
- Submit your sitemap (`/sitemap.xml`) in Google Search Console.
- Paste a page address into a social preview checker to confirm the share image appears.

## Notes

- The security policy allows inline styles (the chart uses them) but not inline scripts or outside scripts. Do not add third-party scripts or analytics without updating it.
- If you add analytics or ads later, update the privacy wording on the page, which currently says nothing is uploaded.
- Tests: `./run_tests.sh` (needs Node, Python with scipy, and Chrome via Playwright).
