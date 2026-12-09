# selenia-playwright

Find real page elements with plain-English descriptions from Playwright tests. The package is
written in TypeScript and uses Selenia's local ONNX ranking model; it does not call an LLM or send
page content to a service.

## Install

```bash
npm install selenia-playwright playwright
npx playwright install chromium
```

The model files (about 24 MB) are downloaded and checksum-verified on the first `find()` call.
They are cached under `~/.cache/selenia-playwright`. Set `SELENIA_CACHE_DIR` to use another
location, `SELENIA_MODEL_DIR` to use a local model directory, or `SELENIA_MODEL_URL` to use a
mirror.

## Use

```ts
import { chromium } from "playwright";
import { Selenia } from "selenia-playwright";

const browser = await chromium.launch();
try {
  const page = await browser.newPage();
  await page.goto("https://www.saucedemo.com/");

  const selenia = new Selenia(page);
  await (await selenia.find("username field")).fill("standard_user");
  await (await selenia.find("password field")).fill("secret_sauce");
  await (await selenia.find("the login button")).click();

  const addToCartButtons = await selenia.findAll("add to cart button");
  console.log(`Found ${addToCartButtons.length} matching buttons`);
} finally {
  await browser.close();
}
```

`find()` returns a Playwright `Locator`, and `findAll()` returns locators ordered by match score.
Both methods are asynchronous. `find()` raises `SeleniaLookupError` when the best match is below
`minScore` (default `0.5`) or ambiguous with the runner-up (default `minMargin` `0.05`).
`findAll()` returns candidates scoring at least `minScore`.

Tune the thresholds or provide a local model directory:

```js
const selenia = new Selenia(page, {
  minScore: 0.6,
  minMargin: 0.03,
  modelDir: "./my-selenia-model"
});
```

This package supports Playwright's Node.js `Page` and `Frame` APIs. It traverses open shadow roots;
iframes are searched when a `Frame` is passed directly.

## Development

```bash
npm install
npm test
```
