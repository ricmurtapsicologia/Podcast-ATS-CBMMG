"""Public smoke: observe the existing locked gate without submitting credentials."""
import sys
from playwright.sync_api import sync_playwright

with sync_playwright() as p:
    browser=p.chromium.launch(headless=True)
    for width in (390,1365):
        page=browser.new_page(viewport={"width":width,"height":850})
        page.goto(sys.argv[1],wait_until="domcontentloaded")
        page.wait_for_selector('#catsAuthGate[data-gav-branded="true"]',timeout=30000)
        assert page.locator("#catsAuthGate").is_visible()
        assert page.locator("#catsAuthSubmit").is_visible()
        assert page.locator(".page").evaluate("el=>el.inert")
        assert page.locator("audio").count()==0
        assert page.locator('meta[name="gav-release"]').get_attribute("content")=="gav-learning-v5-20261226-r3"
        assert page.evaluate("document.documentElement.scrollWidth<=innerWidth+1")
        page.close()
    browser.close()
print("PASS: production gate locked on mobile/desktop; release marker verified without credentials.")
