"""Run against the built local preview with Python Playwright and Chrome."""
import argparse

from playwright.sync_api import sync_playwright


def check_page_width(page):
    assert page.evaluate(
        "document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1"
    ), f"Page overflows at {page.url}, {page.viewport_size}"


def check_home(page):
    assert page.locator(".desktop-feature").is_visible()
    assert not page.locator(".capability-art").is_visible()
    assert page.locator(".desktop-feature .feature-foot a").get_attribute("href") == "/data/"
    title = page.locator(".hero-copy h1")
    # Measure the text, since an inline-block alone still has one box when its words wrap.
    lines = title.locator(":scope > span").evaluate_all(
        """parts => parts.map(part => {
            const range = document.createRange();
            range.selectNodeContents(part);
            return [...range.getClientRects()].filter(rect => rect.width && rect.height);
        }).map(rects => rects.map(rect => Math.round(rect.top)))"""
    )
    assert len(lines) == 2 and all(len(set(tops)) == 1 for tops in lines), lines
    assert lines[0][0] < lines[1][0], lines


def run(url):
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(channel="chrome")
        page = browser.new_page(reduced_motion="reduce")
        for lang in ("zh", "ja", "en"):
            for path in ("/", "/reports.html"):
                page.goto(f"{url.rstrip('/')}{path}?lang={lang}")
                locale = "zh-CN" if lang == "zh" else lang
                page.wait_for_function("lang => document.documentElement.lang === lang", arg=locale)
                page.evaluate("document.fonts.ready")
                for width in (660, 768, 840, 900, 1024, 1440):
                    page.set_viewport_size({"width": width, "height": 800})
                    check_page_width(page)
                    if path == "/":
                        check_home(page)
                    else:
                        assert page.locator(".desktop-library .library-card:visible").count() > 0
        browser.close()


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--url", required=True, help="Local preview origin")
    run(parser.parse_args().url)
