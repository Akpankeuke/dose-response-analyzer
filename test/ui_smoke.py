"""Browser test. Usage: python3 test/ui_smoke.py <output_dir>"""
import sys
from pathlib import Path
from playwright.sync_api import sync_playwright

root = Path(__file__).resolve().parent.parent
out = Path(sys.argv[1])
out.mkdir(parents=True, exist_ok=True)
url = (root / "index.html").as_uri()


def page_url(name):
    return (root / name).as_uri()


SITE_PAGES = [
    ("how-it-works.html", "How it works"),
    ("use-cases.html", "Built for any quantal response"),
    ("method.html", "A method you can cite"),
    ("faq.html", "Frequently asked questions"),
]

failures = []
count = 0


def check(cond, msg):
    global count
    count += 1
    print(("  ok   " if cond else "  FAIL ") + msg)
    if not cond:
        failures.append(msg)


def fill_rows(page, rows):
    """Type values into the data table, adding rows as needed."""
    for i, vals in enumerate(rows):
        while page.locator("#rows tr").count() <= i:
            page.click("#add-row")
        for j, v in enumerate(vals):
            page.locator("#rows tr").nth(i).locator("input").nth(j).fill(str(v))


def settle(page, ms=700):
    page.wait_for_timeout(ms)  # live updates are debounced


def text(page, sel):
    return page.inner_text(sel)


def paste(page, sel, content):
    page.evaluate(
        """([sel, content]) => {
            const el = document.querySelector(sel);
            el.focus();
            const dt = new DataTransfer();
            dt.setData('text/plain', content);
            el.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }));
        }""",
        [sel, content],
    )


def site_checks(page, page_url, pages, faq_file):
    """Menu, separate pages, FAQ arrows, back to top and animations."""
    print("Pages and menu")
    page.set_viewport_size({"width": 1280, "height": 900})
    page.goto(page_url("index.html"))
    page.wait_for_timeout(500)
    check(page.locator("header.nav a.brand").count() == 1, "navigation bar with a logo link")
    check(page.locator("nav[aria-label=Main] a").count() >= 5, "menu links to every page")
    check(page.locator("footer.site-foot").count() == 1 and page.locator("footer nav").count() == 2, "site footer with link groups")
    for filename, heading in pages:
        link = f"nav[aria-label=Main] a[href='{filename}']"
        page.click(link)
        page.wait_for_load_state()
        page.wait_for_timeout(300)
        check(page.url.split("#")[0].endswith(filename), f"menu opens {filename}")
        check(heading in page.inner_text("h1"), f"{filename} has its own heading ({heading})")
        check(page.get_attribute(link, "aria-current") == "page", f"{filename}: menu marks the current page")
        check(page.locator("footer.site-foot").count() == 1, f"{filename}: has the footer")
        page.click("header a.brand")
        page.wait_for_load_state()
        page.wait_for_timeout(200)
        check(page.locator(".hero").count() == 1, f"{filename}: logo goes back to the home page")

    print("FAQ dropdown")
    page.goto(page_url(faq_file))
    page.wait_for_timeout(700)
    arrow = page.evaluate("""(() => {
        const a = getComputedStyle(document.querySelector('.faq-item summary'), '::after');
        return { content: a.content, width: a.width, image: a.backgroundImage };
    })()""")
    check("+" not in arrow["content"] and arrow["width"] == "34px" and "svg" in arrow["image"], "FAQ rows end in a round arrow button, not a plus sign")
    page.click("details.faq-item summary >> nth=0")
    page.wait_for_timeout(600)
    check(page.evaluate("document.querySelector('.faq-item').open") and page.locator(".faq-item p").first.is_visible(), "clicking a question drops its answer down")
    turned = page.evaluate("getComputedStyle(document.querySelector('.faq-item summary'), '::after').transform")
    check(turned.startswith("matrix(-1"), "the arrow turns upside down while open")
    page.click("details.faq-item summary >> nth=0")
    page.wait_for_timeout(400)
    check(not page.evaluate("document.querySelector('.faq-item').open"), "clicking again closes it")

    print("Back to top")
    page.evaluate("window.scrollTo(0, document.documentElement.scrollHeight)")
    page.wait_for_timeout(500)
    check(page.evaluate("window.scrollY") > 100, "page is scrolled down")
    page.click("footer a[href='#top']")
    page.wait_for_timeout(1500)
    check(page.evaluate("window.scrollY") < 5, "Back to top really returns to the top")

    print("Animations")
    page.goto(page_url("index.html"))
    page.wait_for_timeout(150)
    names = page.evaluate("['.hero h1', '.hero-actions', '.trust'].map(s => getComputedStyle(document.querySelector(s)).animationName)")
    check(all(n == "rise" for n in names), "hero rises in on page load")
    page.wait_for_timeout(1500)
    before = page.evaluate("getComputedStyle(document.querySelector('.hero-actions .btn')).transform")
    page.locator(".hero-actions .btn").first.hover()
    page.wait_for_timeout(500)
    after = page.evaluate("getComputedStyle(document.querySelector('.hero-actions .btn')).transform")
    check(before == "none" and after.startswith("matrix"), "buttons lift when hovered")
    page.goto(page_url(pages[0][0]))
    page.wait_for_timeout(300)
    card = page.locator(".card").first
    card.scroll_into_view_if_needed()
    page.wait_for_timeout(1800)
    card.hover()
    page.wait_for_timeout(600)
    lifted = page.evaluate("getComputedStyle(document.querySelector('.card')).transform")
    check(lifted.startswith("matrix"), "cards lift when hovered")
    page.goto(page_url(faq_file))
    page.wait_for_timeout(400)
    waiting = page.locator(".reveal").count()
    check(waiting > 0, f"{waiting} items below the fold wait to animate in")
    height = page.evaluate("document.documentElement.scrollHeight")
    for y in range(0, height, 350):
        page.evaluate(f"window.scrollTo(0, {y})")
        page.wait_for_timeout(120)
    page.wait_for_timeout(1500)
    check(page.locator(".reveal:not(.in)").count() == 0, "items fade in as they scroll into view")
    page.emulate_media(reduced_motion="reduce")
    page.goto(page_url(faq_file))
    page.wait_for_timeout(400)
    check(page.locator(".reveal").count() == 0, "reduced-motion setting turns scroll animations off")
    page.emulate_media(reduced_motion="no-preference")

    print("Phone menu on another page")
    page.set_viewport_size({"width": 390, "height": 844})
    page.goto(page_url(pages[0][0]))
    page.wait_for_timeout(300)
    check(not page.locator("#nav-links").is_visible(), "phone: menu is collapsed")
    page.click("#nav-toggle")
    page.wait_for_timeout(350)
    check(page.locator("#nav-links").is_visible() and page.get_attribute("#nav-toggle", "aria-expanded") == "true", "phone: menu button opens it")
    page.keyboard.press("Escape")
    page.wait_for_timeout(350)
    check(not page.locator("#nav-links").is_visible(), "phone: Escape closes it")
    page.set_viewport_size({"width": 1280, "height": 900})


with sync_playwright() as p:
    browser = p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-sandbox"])
    context = browser.new_context(viewport={"width": 1280, "height": 900}, accept_downloads=True)
    context.grant_permissions(["clipboard-read", "clipboard-write"])
    page = context.new_page()
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.on("console", lambda m: errors.append(m.text) if m.type == "error" else None)
    page.goto(url)

    print("First load")
    check(page.locator("#rows tr").count() == 5, "starts with 5 empty rows")
    check(page.locator("#results .empty").count() == 1, "empty state is shown, with no results")
    check(page.locator("#example-empty").count() == 1, "empty state offers an example")
    check(page.locator("#run").count() == 0, "no Analyze button (results update live)")
    check(page.locator("#preset, #toggle-paste, #paste-text").count() == 0, "removed controls are gone")
    page.screenshot(path=str(out / "empty.png"), full_page=True)

    print("Example")
    page.click("#example-empty")
    settle(page)
    res = text(page, "#results")
    check(page.locator(".headline .hl-label").inner_text() == "LC50", "headline shows LC50")
    check(page.locator(".headline .badge.good").count() == 1, "example reads as a good fit")
    check(page.locator("#results ul.warn").count() == 0, "example is clean: no warnings")
    check(page.locator("#results svg circle.obs").count() == 5, "chart has one point per group")
    check("Abbott" in text(page, "#methods-text"), "methods text mentions Abbott's correction")
    check(page.locator("#scale-log10").is_checked(), "example loads on the log10 scale")
    check(not page.locator("#errors").is_visible(), "no issues shown")
    page.screenshot(path=str(out / "desktop_example.png"), full_page=True)
    head_before = text(page, ".hl-value .num")
    lc50 = float(head_before)
    check(3.0 < lc50 < 6.0, f"LC50 in a sensible range ({lc50})")

    print("Live updating")
    page.locator("#rows tr").nth(2).locator("input").nth(2).fill("5")  # 11 -> 5 dead at the middle dose
    settle(page)
    head_after = text(page, ".hl-value .num")
    check(head_after != head_before, f"changing a cell updates the result ({head_before} -> {head_after})")
    page.locator("#rows tr").nth(2).locator("input").nth(2).fill("11")
    settle(page)
    check(text(page, ".hl-value .num") == head_before, "restoring the value restores the result")

    print("Bad input keeps results but marks them stale")
    page.locator("#rows tr").nth(0).locator("input").nth(2).fill("99")
    settle(page)
    check("larger than" in text(page, "#errors") and page.locator("#errors").is_visible(), "dead > exposed gives a clear message")
    check("stale" in (page.get_attribute("#results", "class") or ""), "previous results are dimmed, not wiped")
    page.locator("#rows tr").nth(0).locator("input").nth(2).fill("3")
    settle(page)
    check(not page.locator("#errors").is_visible() and "stale" not in (page.get_attribute("#results", "class") or ""),
          "fixing the value clears the message and the dimming")

    print("Keyboard and paste")
    page.locator("#rows tr").nth(0).locator("input").nth(0).focus()
    n_rows = page.locator("#rows tr").count()
    page.keyboard.press("Enter")
    focused_row = page.evaluate("Array.from(document.querySelectorAll('#rows tr')).findIndex(tr => tr.contains(document.activeElement))")
    check(focused_row == 1, "Enter moves to the next row")
    for _ in range(n_rows - 1):
        page.keyboard.press("Enter")
    check(page.locator("#rows tr").count() == n_rows + 1, "Enter at the last row adds a row")

    page.click("#clear")
    settle(page)
    check(page.locator("#results .empty").count() == 1, "Clear all returns to the empty state")
    paste(page, "#rows tr:nth-child(1) input", "Conc\tN\tDead\n1\t30\t3\n2\t30\t9\n4\t30\t18\n8\t30\t27\n")
    settle(page)
    check("Pasted 4 rows" in text(page, "#paste-msg"), "pasting a block fills the table (header skipped)")
    vals = page.evaluate("Array.from(document.querySelectorAll('#rows tr')).slice(0,4).map(tr => Array.from(tr.querySelectorAll('input')).map(i => i.value).join(','))")
    check(vals == ["1,30,3", "2,30,9", "4,30,18", "8,30,27"], "pasted values land in the right cells")
    check(page.locator(".headline").count() == 1, "pasted data is analysed immediately")
    paste(page, "#rows tr:nth-child(2) input", "5")  # single value: normal paste, nothing special
    check("Pasted" in text(page, "#paste-msg"), "a single pasted value is left alone")

    print("Scale suggestion")
    page.click("label[for=scale-linear]")
    settle(page)
    check(page.locator("#scale-hint").is_visible(), "constant-ratio doses on a linear scale trigger the log10 tip")
    page.click("#use-log")
    settle(page)
    check(page.locator("#scale-log10").is_checked() and not page.locator("#scale-hint").is_visible(),
          "the tip switches the scale and goes away")

    print("Model, labels and advanced options")
    page.click("label[for=link-logit]")
    settle(page)
    check("logit regression on log10" in text(page, "#methods-text"), "choosing logit and log10 shows in the methods text")
    page.select_option("#prefix", "EC")
    page.click("details.adv > summary")
    page.fill("#resp-label", "responded")
    page.fill("#unit", "ppm")
    settle(page)
    check(text(page, ".hl-label") == "EC50", "report-as changes the headline label to EC50")
    check("responded" in text(page, "#th-resp"), "column header uses the chosen word")
    check("ppm" in text(page, "#unit-hint"), "unit appears in the table header")
    check("Fieller" in text(page, "#methods-text"), "Fieller limits are the default")
    page.select_option("#ci-method", "delta")
    settle(page)
    check("delta method" in text(page, "#methods-text"), "advanced: delta method can be chosen")
    check("Delta-method limits" in text(page, ".hl-meta"), "headline names the interval method")
    page.select_option("#ci-method", "fieller")
    page.click("label[for=link-probit]")
    settle(page)

    print("Compare models")
    page.click("details.more:has-text('Compare models') > summary")
    rows = page.locator("table.compare tbody tr")
    check(rows.count() == 4, "comparison lists all four models")
    check(page.locator("table.compare tr.best").count() == 1, "exactly one model is marked best")
    check("ΔAIC" in text(page, "table.compare"), "comparison shows delta AIC")

    print("Other results sections")
    page.click("details.more:has-text('Model and fit') > summary")
    check("Pearson" in text(page, "details.more:has-text('Model and fit')"), "model and fit section shows goodness of fit")
    page.click("details.more:has-text('Observed and fitted') > summary")
    check(page.locator("details.more:has-text('Observed and fitted') tbody tr").count() == 4, "observed and fitted lists every group")

    print("Hard cases")
    fill_rows(page, [(1, 10, 0), (2, 10, 10)])
    page.click("#clear")
    fill_rows(page, [(1, 10, 0), (2, 10, 10)])
    settle(page)
    check("partial mortality" in text(page, "#errors"), "engine errors surface as a message")
    page.click("#clear")
    fill_rows(page, [(1, 20, 8), (2, 20, 9), (3, 20, 11), (4, 20, 12)])
    settle(page)
    check("could not be bounded" in text(page, ".hl-ci"), "unbounded limits are stated in the headline")
    check(page.locator("#results ul.warn li", has_text="not significantly different from zero").count() == 1, "with a warning that explains why")

    print("Exports")
    page.click("#clear")
    page.click("#example")
    settle(page)
    with page.expect_download() as dl:
        page.click("#dl-svg")
    svg_path = out / "dl.svg"
    dl.value.save_as(str(svg_path))
    svg_text = svg_path.read_text()
    check(svg_text.startswith("<svg") and "var(--" not in svg_text, "SVG download is standalone")
    with page.expect_download() as dl:
        page.click("#dl-png")
    png_path = out / "dl.png"
    dl.value.save_as(str(png_path))
    check(png_path.read_bytes()[:8] == b"\x89PNG\r\n\x1a\n" and png_path.stat().st_size > 5000, "PNG download is a real image")
    with page.expect_download() as dl:
        page.click("#dl-csv")
    csv_path = out / "dl.csv"
    dl.value.save_as(str(csv_path))
    raw = csv_path.read_bytes()
    check(raw.startswith(b"\xef\xbb\xbf") and "EC50," in raw.decode("utf-8-sig") and "χ²" in raw.decode("utf-8-sig"),
          "CSV has a UTF-8 BOM and the results")
    page.click("#copy-table")
    page.wait_for_timeout(300)
    clip_html = page.evaluate("""async () => {
        for (const it of await navigator.clipboard.read())
            if (it.types.includes('text/html')) return await (await it.getType('text/html')).text();
        return '';
    }""")
    check("<table" in clip_html and "border-top" in clip_html and "EC50" in clip_html, "clipboard holds a formatted table")
    page.click("#copy-methods")
    page.wait_for_timeout(300)
    check(page.evaluate("navigator.clipboard.readText()") == text(page, "#methods-text"), "methods text copied exactly")

    print("Saved analyses")
    page.evaluate("localStorage.removeItem('doseResponseAnalyzer.saved.v1')")
    page.reload(); page.wait_for_timeout(300)
    page.click("#clear"); page.click("#example"); settle(page)
    check(page.locator("#saved-list .saved-empty").count() == 1 and page.inner_text("#saved-count") == "0", "saved list starts empty with guidance")
    check(page.locator("#nav-count").is_hidden(), "nav count hidden when nothing is saved")
    page.click("#save-now")
    check(page.locator("#save-form").is_visible() and page.input_value("#save-name").startswith("Analysis,"), "Save opens a form with a default name")
    page.fill("#save-name", "Extract A, 24 h")
    page.press("#save-name", "Enter")
    check(page.locator("#saved-list .saved-item").count() == 1, "pressing Enter saves the analysis")
    item = page.locator("#saved-list .saved-item").first
    check("Extract A, 24 h" in item.inner_text() and "C50 4.38" in item.inner_text() and "(3.50\u20135.49)" in item.inner_text(), "entry shows name, date and the LC50")
    check(page.inner_text("#saved-count") == "1" and page.inner_text("#nav-count") == "1", "counts update in the list heading and nav")
    check("current" in (item.get_attribute("class") or ""), "the entry on screen is marked as current")
    check(not page.locator("#save-form").is_visible(), "form closes after saving")

    page.locator("#rows tr").nth(2).locator("input").nth(2).fill("5")
    settle(page)
    check("current" not in (page.locator("#saved-list .saved-item").first.get_attribute("class") or ""), "editing the data clears the current marker")
    page.click("#save-from-results")
    page.wait_for_timeout(200)
    check(page.locator("#save-form").is_visible() and page.locator("#save-update").is_visible() is False, "Save this analysis from the results opens the form (new, since edits detached it)")
    page.fill("#save-name", "Extract A edited")
    page.click("#save-confirm")
    check(page.locator("#saved-list .saved-item").count() == 2, "a second analysis is saved alongside the first")
    check(page.locator("#saved-list .saved-item").first.inner_text().startswith("Extract A edited"), "newest is listed first")

    page.click("#saved-list .saved-item >> nth=1 >> text=Load")
    settle(page)
    check(page.input_value("#rows tr:nth-child(3) input >> nth=2") == "11", "Load restores the saved data")
    check(text(page, ".hl-value .num") == "4.38", "and the result matches the original")
    check("Undo" in text(page, "#saved-msg"), "loading over existing data offers Undo")
    page.click("#saved-msg button")
    settle(page)
    check(page.input_value("#rows tr:nth-child(3) input >> nth=2") == "5", "Undo returns to the previous data")

    page.click("#saved-list .saved-item >> nth=1 >> text=Load")
    settle(page)
    page.click("#save-now")
    check(page.locator("#save-update").is_visible() and "Update" in text(page, "#save-update"), "saving a loaded analysis offers to update it")
    page.locator("#rows tr").nth(0).locator("input").nth(2).fill("4")
    settle(page)
    page.click("#save-now")
    page.click("#save-cancel")
    check(page.locator("#saved-list .saved-item").count() == 2 and not page.locator("#save-form").is_visible(), "Cancel closes the form without saving")

    page.click("#saved-list .saved-item >> nth=0 >> text=Rename")
    page.fill("#saved-list .s-rename input", "Renamed run")
    page.press("#saved-list .s-rename input", "Enter")
    check("Renamed run" in text(page, "#saved-list"), "Rename works inline")

    page.click("#saved-list .saved-item >> nth=0 >> text=Delete")
    check(page.locator("#saved-list .saved-item").count() == 1 and "Undo" in text(page, "#saved-msg"), "Delete removes the entry and offers Undo")
    page.click("#saved-msg button")
    check(page.locator("#saved-list .saved-item").count() == 2, "Undo brings the entry back")

    with page.expect_download() as dl:
        page.click("#export-saved")
    exp = out / "analyses.json"
    dl.value.save_as(str(exp))
    import json as _json
    data = _json.loads(exp.read_text())
    check(data["app"] == "dose-response-analyzer" and len(data["analyses"]) == 2, "export file holds both analyses")
    check(dl.value.suggested_filename.startswith("dose-response-analyses-") and dl.value.suggested_filename.endswith(".json"), "export file is named with the date")

    page.evaluate("localStorage.removeItem('doseResponseAnalyzer.saved.v1')")
    page.reload(); page.wait_for_timeout(300)
    check(page.locator("#saved-list .saved-empty").count() == 1, "saved analyses are empty after clearing storage")
    page.set_input_files("#import-saved", str(exp))
    page.wait_for_timeout(300)
    check(page.locator("#saved-list .saved-item").count() == 2 and "Imported 2 analyses" in text(page, "#saved-msg"), "importing the file restores both")
    page.set_input_files("#import-saved", str(exp))
    page.wait_for_timeout(300)
    check(page.locator("#saved-list .saved-item").count() == 2 and "2 already saved" in text(page, "#saved-msg"), "importing again does not duplicate")
    bad = out / "bad.json"; bad.write_text("{nope")
    page.set_input_files("#import-saved", str(bad))
    page.wait_for_timeout(300)
    check("not valid JSON" in text(page, "#saved-msg") and page.locator("#saved-list .saved-item").count() == 2, "a bad file is refused with a message")

    page.reload(); page.wait_for_timeout(300)
    check(page.locator("#saved-list .saved-item").count() == 2, "saved analyses survive a reload")
    page.click("#clear"); settle(page)
    check(page.locator("#saved-list .saved-item").count() == 2, "Clear all leaves saved analyses alone")
    page.click("#save-now")
    check("Enter valid data" in text(page, "#saved-msg") and not page.locator("#save-form").is_visible(), "saving with no data is refused politely")
    page.evaluate("document.querySelector('#saved-list .saved-item .s-name')")
    page.click("#saved-list .saved-item >> nth=0 >> text=Delete")
    page.click("#saved-list .saved-item >> nth=0 >> text=Delete")
    check(page.locator("#saved-list .saved-empty").count() == 1, "deleting everything returns to the empty message")
    page.click("#example"); settle(page)

    print("Print layout")
    page.emulate_media(media="print")
    check(page.evaluate("getComputedStyle(document.querySelector('.input')).display") == "none", "print hides the input panel")
    check(page.evaluate("getComputedStyle(document.querySelector('.headline')).display") != "none", "print keeps the headline")
    page.emulate_media(media="screen")

    print("Autosave")
    page.reload()
    page.wait_for_timeout(500)
    check(page.locator(".headline").count() == 1, "reloading restores the last session")
    check(page.input_value("#unit") == "mg/L" and page.input_value("#ctl-n") == "25", "unit and control are restored")
    check(page.locator("#scale-log10").is_checked(), "model settings are restored")
    page.click("#clear")
    settle(page)
    page.reload()
    page.wait_for_timeout(400)
    check(page.locator("#results .empty").count() == 1 and page.input_value("#unit") == "", "Clear all also clears the saved session")

    print("Accessibility basics")
    page.click("#example")
    settle(page)
    unlabeled = page.evaluate("""Array.from(document.querySelectorAll('input, select')).filter(el => {
        if (el.type === 'radio' && el.labels && el.labels.length) return false;
        return !(el.getAttribute('aria-label') || (el.labels && el.labels.length));
    }).map(el => el.id || el.outerHTML.slice(0, 60))""")
    check(not unlabeled, "every input and select has a label" + (": " + ", ".join(unlabeled) if unlabeled else ""))
    check(page.locator("#sr-status").inner_text().startswith("Results updated"), "screen-reader status announces results")

    site_checks(page, page_url, SITE_PAGES, "faq.html")

    print("Home page: first result animates in once")
    page.goto(page_url("index.html"))
    page.wait_for_timeout(500)
    page.click("#clear")
    page.evaluate("window.scrollTo(0, 0)")
    page.click("#hero-example")
    page.wait_for_function("document.getElementById('results').classList.contains('fresh')", timeout=4000)
    check(page.evaluate("getComputedStyle(document.querySelector('#results .curve')).animationName") == "draw", "the fitted curve draws itself in")
    check(page.locator(".headline").count() == 1, "hero example button loads the example")
    page.wait_for_timeout(3200)
    check(not page.evaluate("document.getElementById('results').classList.contains('fresh')"), "animation switches off again so typing stays calm")
    page.click("#example")
    settle(page)

    print("Phone and dark mode")
    page.set_viewport_size({"width": 390, "height": 844})
    page.wait_for_timeout(400)
    sw = page.evaluate("document.documentElement.scrollWidth")
    check(sw <= 392, f"no horizontal page scroll at phone width (scrollWidth={sw})")
    chart_w = page.evaluate("document.querySelector('#chart-wrap svg').getBoundingClientRect().width")
    check(chart_w <= 392, f"chart fits the screen ({chart_w:.0f}px)")
    page.screenshot(path=str(out / "phone.png"), full_page=True)
    page.set_viewport_size({"width": 1280, "height": 900})
    page.emulate_media(color_scheme="dark")
    page.screenshot(path=str(out / "desktop_dark.png"), full_page=True)

    check(not errors, "no console or page errors" + (": " + "; ".join(errors) if errors else ""))
    browser.close()

print(f"\n{count - len(failures)} of {count} checks passed")
print("All UI checks passed" if not failures else "FAILED: %d" % len(failures))
sys.exit(1 if failures else 0)
