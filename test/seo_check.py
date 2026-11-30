"""Static checks on the SEO markup of every page. Usage: python3 test/seo_check.py"""

import json
import re
import sys
from html.parser import HTMLParser
from pathlib import Path

root = Path(__file__).resolve().parent.parent
# Words the home page title and description must contain (the main search keyword)
KEYWORD = "LC50"

fails = []
count = 0


def check(condition, message):
    global count
    count += 1
    print(("  ok   " if condition else "  FAIL ") + message)
    if not condition:
        fails.append(message)


class PageParser(HTMLParser):
    """Collects the parts of a page the checks need."""

    def __init__(self):
        super().__init__()
        self.lang = None
        self.meta = {}
        self.links = {}
        self.title = ""
        self.headings = []
        self.ids = []
        self.hrefs = []
        self.scripts = []
        self.ld = []
        self.faq_questions = []
        self.current_nav = []
        self.body_id = None
        self._in_title = False
        self._in_ld = False
        self._in_faq = False
        self._target = None

    def handle_starttag(self, tag, attrs):
        a = dict(attrs)
        if tag == "html":
            self.lang = a.get("lang")
        elif tag == "body":
            self.body_id = a.get("id")
        elif tag == "meta":
            self.meta[a.get("name") or a.get("property")] = a.get("content")
        elif tag == "link":
            self.links[a.get("rel")] = a.get("href")
        elif tag == "title":
            self._in_title = True
        elif tag == "script":
            if a.get("type") == "application/ld+json":
                self._in_ld = True
                self.ld.append("")
            elif a.get("src"):
                self.scripts.append(a["src"])
        if re.fullmatch(r"h[1-6]", tag):
            self.headings.append([tag, ""])
            self._target = self.headings[-1]
        if "id" in a:
            self.ids.append(a["id"])
        if tag == "a" and a.get("href"):
            self.hrefs.append(a["href"])
            if a.get("aria-current") == "page":
                self.current_nav.append(a["href"])
        if tag == "details" and "faq-item" in a.get("class", ""):
            self._in_faq = True
        if tag == "summary" and self._in_faq:
            self._target = "question"
            self.faq_questions.append("")

    def handle_endtag(self, tag):
        if tag == "title":
            self._in_title = False
        elif tag == "script":
            self._in_ld = False
        elif tag == "summary":
            self._in_faq = False
        if re.fullmatch(r"h[1-6]", tag) or tag == "summary":
            self._target = None

    def handle_data(self, data):
        if self._in_title:
            self.title += data
        if self._in_ld:
            self.ld[-1] += data
        if isinstance(self._target, list):
            self._target[1] += data
        elif self._target == "question":
            self.faq_questions[-1] += data


pages = {}
for path in sorted(root.glob("*.html")):
    if path.name == "404.html":
        continue  # checked separately below: it must not be indexed
    parser = PageParser()
    parser.feed(path.read_text(encoding="utf-8"))
    pages[path.name] = (path.read_text(encoding="utf-8"), parser)

check("index.html" in pages and len(pages) >= 4, f"site has {len(pages)} pages: {', '.join(pages)}")

for name, (source, p) in pages.items():
    print(f"\n[{name}]")
    description = p.meta.get("description", "")
    check(p.lang == "en", "html lang is set")
    check(30 <= len(p.title.strip()) <= 65, f"title length {len(p.title.strip())} is within 30-65")
    check(70 <= len(description) <= 160, f"meta description length {len(description)} is within 70-160")
    check(sum(1 for h in p.headings if h[0] == "h1") == 1, "exactly one h1")
    levels = [int(h[0][1]) for h in p.headings]
    check(all(b - a <= 1 for a, b in zip(levels, levels[1:])), "heading levels never skip downward")
    expected = "/" if name == "index.html" else "/" + name
    check(p.links.get("canonical", "").endswith(expected), f"canonical link ends with {expected}")
    needed = ["og:title", "og:description", "og:image", "og:url", "twitter:card", "viewport", "theme-color"]
    check(all(p.meta.get(k) for k in needed), "Open Graph, Twitter and viewport tags present")
    check(len(set(p.ids)) == len(p.ids), "no duplicate ids")
    local = [h[1:] for h in p.hrefs if h.startswith("#") and len(h) > 1]
    check(all(h in p.ids for h in local), "every in-page link has a target")
    check("site.js" in p.scripts, "site.js is loaded")
    check(p.body_id == "top" and "#top" in p.hrefs, "back-to-top link has a target at the very top")
    check(len(p.current_nav) <= 1, "at most one navigation link marked as the current page")
    check("aggregateRating" not in source, "no invented ratings")

print("\n[across the site]")
titles = [p.title.strip() for _, p in pages.values()]
descriptions = [p.meta.get("description") for _, p in pages.values()]
check(len(set(titles)) == len(titles), "every page has its own title")
check(len(set(descriptions)) == len(descriptions), "every page has its own description")

broken = []
for name, (_, p) in pages.items():
    for href in p.hrefs:
        if href.startswith(("http", "mailto:", "#")):
            continue
        target, _, fragment = href.partition("#")
        if target not in pages:
            broken.append(f"{name} -> {href}")
        elif fragment and fragment not in pages[target][1].ids:
            broken.append(f"{name} -> {href}")
check(not broken, "every link between pages leads somewhere" + (f" (broken: {broken})" if broken else ""))

home = pages["index.html"][1]
check(KEYWORD.lower() in home.title.lower() and KEYWORD.lower() in home.meta.get("description", "").lower(), "home title and description carry the main keyword")
check(home.links.get("canonical", "").endswith("/"), "home canonical is the site root")

sitemap = (root / "sitemap.xml").read_text()
listed = re.findall(r"<loc>(.*?)</loc>", sitemap)
want = {"/" if n == "index.html" else "/" + n for n in pages}
check({u.split("YOUR-DOMAIN.example")[-1] if "YOUR-DOMAIN" in u else "/" + u.split("/", 3)[-1] for u in listed} == want, "sitemap lists every page once")
check((root / "robots.txt").exists() and (root / "og-image.png").exists(), "robots.txt and og-image.png exist")

# Structured data
home_ld = json.loads(home.ld[0])
check([g["@type"] for g in home_ld["@graph"]] == ["WebApplication"], "home JSON-LD: WebApplication")
faq_page = pages["faq.html"][1]
faq_ld = json.loads(faq_page.ld[0])
check([g["@type"] for g in faq_ld["@graph"]] == ["FAQPage"], "faq JSON-LD: FAQPage")
asked = [g["name"] for g in faq_ld["@graph"][0]["mainEntity"]]
check(asked == [q.strip() for q in faq_page.faq_questions], "FAQ structured data matches the visible questions")
others = [n for n in pages if n not in ("index.html", "faq.html")]
check(all(not pages[n][1].ld for n in others), "other pages carry no structured data they do not need")

# Each page is the current page in the menu exactly once (the home page links to its own sections)
for name, (_, p) in pages.items():
    if name != "index.html":
        check(p.current_nav == [name], f"{name}: menu marks it as the current page")

print("\n[404.html]")
not_found = (root / "404.html").read_text(encoding="utf-8")
check('content="noindex"' in not_found and "canonical" not in not_found, "404 page asks search engines not to index it")
check('href="/style.css"' in not_found and 'src="/site.js"' in not_found, "404 page loads its files from the site root so it works at any address")
check("404.html" not in sitemap, "404 page is not in the sitemap")
check((root / "_headers").exists() and "Content-Security-Policy" in (root / "_headers").read_text(), "_headers file carries a Content-Security-Policy")

print(f"\n{count - len(fails)} of {count} SEO checks passed")
sys.exit(1 if fails else 0)
