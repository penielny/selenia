import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import test from "node:test";
import { chromium, type Browser } from "playwright";
import { LocalRanker, Selenia } from "../src/index.js";

class KeywordScorer {
  scores(query: string, texts: string[]): number[] {
    const words = query.toLowerCase().split(/\s+/);
    return texts.map(text => words.filter(word => text.toLowerCase().includes(word)).length / words.length);
  }
}

test("evaluates candidates and returns a usable Playwright locator", async t => {
  let browser: Browser;
  try {
    browser = await chromium.launch({ headless: true });
  } catch (error: unknown) {
    t.skip(`Chromium is unavailable: ${error instanceof Error ? error.message : String(error)}`);
    return;
  }

  try {
    const page = await browser.newPage();
    const html = await readFile(resolve(process.cwd(), "../../tests/pages/shop.html"), "utf8");
    await page.setContent(html);
    const selenia = new Selenia(page, {
      modelClient: new LocalRanker({
        minScore: 0.1,
        minMargin: 0,
        scorer: new KeywordScorer()
      })
    });

    const username = await selenia.find("username input");
    await username.fill("playwright-user");
    assert.equal(await username.inputValue(), "playwright-user");

    const retainedLocator = await selenia.find("login button");
    await selenia.find("password field");
    assert.equal(await retainedLocator.textContent(), "Log in");
  } finally {
    await browser.close();
  }
});
