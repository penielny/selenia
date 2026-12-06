import assert from "node:assert/strict";
import test from "node:test";
import type { Page } from "playwright";
import { LocalRanker, Selenia, SeleniaLookupError } from "../src/index.js";
import { elementToText } from "../src/features.js";
import type { Candidate } from "../src/features.js";

interface FakeLocator {
  selector: string;
}

class KeywordScorer {
  scores(query: string, texts: string[]): number[] {
    const words = query.toLowerCase().split(/\s+/);
    return texts.map(text => words.filter(word => text.toLowerCase().includes(word)).length / words.length);
  }
}

class FakePage {
  private readonly ids = new Map<string, string>();
  readonly prefixes: string[] = [];
  readonly selectors: string[] = [];

  async evaluate(script: (prefix: string) => Candidate[], prefix: string): Promise<Candidate[]> {
    assert.equal(typeof script, "function");
    this.prefixes.push(prefix);
    const candidates: Omit<Candidate, "id">[] = [
      { text: "Log in", tag: "button" },
      { text: "Sign up", tag: "button" }
    ];
    return candidates.map((candidate, index) => {
      const id = this.ids.get(candidate.text ?? "") || `${prefix}-${index}`;
      const identified = { ...candidate, id, label: "" };
      this.ids.set(candidate.text ?? "", id);
      return identified;
    });
  }

  locator(selector: string): FakeLocator {
    this.selectors.push(selector);
    return { selector };
  }
}

function createSelenia(
  page: FakePage,
  options: { minScore?: number; minMargin?: number } = {}
): Selenia {
  return new Selenia(page as unknown as Page, {
    ...options,
    modelClient: new LocalRanker({
      minScore: options.minScore,
      minMargin: options.minMargin,
      scorer: new KeywordScorer()
    })
  });
}

test("features retain the Python model's candidate text format", () => {
  assert.equal(
    elementToText({ id: 0, tag: "input", type: "email", label: "Email", context: "form Sign in", x: 0.5, y: 0.5 }),
    "[email field] | label: Email | in: form Sign in | pos: middle center"
  );
});

test("find returns a Playwright locator for the top candidate", async () => {
  const page = new FakePage();
  const locator = await createSelenia(page).find("log in button");
  assert.equal((locator as unknown as FakeLocator).selector, `[data-selenia-playwright-id="${page.prefixes[0]}-0"]`);
});

test("findAll returns confident locators in ranked order", async () => {
  const page = new FakePage();
  const locators = await createSelenia(page, { minScore: 0.4 }).findAll("button log");
  assert.deepEqual(locators.map(locator => (locator as unknown as FakeLocator).selector), [
    `[data-selenia-playwright-id="${page.prefixes[0]}-0"]`,
    `[data-selenia-playwright-id="${page.prefixes[0]}-1"]`
  ]);
});

test("find rejects low-confidence and ambiguous matches", async () => {
  await assert.rejects(
    createSelenia(new FakePage()).find("checkout basket"),
    SeleniaLookupError
  );
  await assert.rejects(
    createSelenia(new FakePage(), { minScore: 0.1 }).find("button"),
    /ambiguous/
  );
});

test("locators stay stable over repeated searches", async () => {
  const page = new FakePage();
  const selenia = createSelenia(page);
  const first = await selenia.find("log in") as unknown as FakeLocator;
  const second = await selenia.find("log in") as unknown as FakeLocator;
  assert.notEqual(page.prefixes[0], page.prefixes[1]);
  assert.equal(first.selector, second.selector);
});
