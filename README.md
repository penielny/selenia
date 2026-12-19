# Selenia

[![PyPI](https://img.shields.io/pypi/v/selenia)](https://pypi.org/project/selenia/)
[![npm](https://img.shields.io/npm/v/selenia-playwright)](https://www.npmjs.com/package/selenia-playwright)
[![Python](https://img.shields.io/pypi/pyversions/selenia)](https://pypi.org/project/selenia/)
[![Tests](https://github.com/penielny/selenia/actions/workflows/tests.yml/badge.svg)](https://github.com/penielny/selenia/actions/workflows/tests.yml)
[![Downloads](https://static.pepy.tech/badge/selenia/month)](https://pepy.tech/project/selenia)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

**Find web elements with plain English, using a 24 MB model that runs locally. No LLM, no API key,
about 30 ms per lookup.**

Works with **Selenium in Python** and **Playwright in Node.js**.

<p align="center">
  <img src="docs/demo.gif"
       alt="A pytest login test using selenia.find('username field'), find('password field') and find('the login button') running against saucedemo.com and passing"
       width="100%">
</p>
<p align="center"><sub>A real run: every element is chosen by the model from the page's own elements.</sub></p>

## Overview

Locators break whenever the front end changes: a renamed class, a moved `div`, a regenerated id.
Selenia lets you describe the element instead. A small fine-tuned model scores the real elements on
the page against your description and returns the best one. It never writes a selector, so it cannot
invent one.

- Runs on your CPU: no LLM, no server, no PyTorch, and no page content leaves your machine
- Refuses to guess: raises when no element fits, or when two fit equally well
- Returns normal Selenium `WebElement`s or Playwright `Locator`s, so it fits into existing tests
- Finds elements inside open shadow DOM
- Can be retrained on your own pages with the kit in [training/](training/README.md)

## Installation

Python with Selenium (Python 3.10 or later):

```bash
pip install selenia
```

Node.js with Playwright (Node 20 or later):

```bash
npm install selenia-playwright playwright
npx playwright install chromium
```

The npm package is `selenia-playwright`. The npm package named `selenia` is an unrelated project.

To install the Python package from source, clone this repository and run `pip install .`.

## Quick start

### Python (Selenium)

```python
from selenium import webdriver
from selenia import Selenia

driver = webdriver.Chrome()
selenia = Selenia(driver)   # downloads the model on first use

driver.get("https://www.saucedemo.com/")
selenia.find("username field").send_keys("standard_user")
selenia.find("password field").send_keys("secret_sauce")
selenia.find("the login button").click()
```

### Node.js (Playwright)

```js
import { chromium } from "playwright";
import { Selenia } from "selenia-playwright";

const browser = await chromium.launch();
try {
  const page = await browser.newPage();
  await page.goto("https://www.saucedemo.com/");

  const selenia = new Selenia(page);   // downloads the model on the first find()
  await (await selenia.find("username field")).fill("standard_user");
  await (await selenia.find("password field")).fill("secret_sauce");
  await (await selenia.find("the login button")).click();
} finally {
  await browser.close();
}
```

The package is an ES module: save the script as `.mjs`, or set `"type": "module"` in your
`package.json`.

## Benchmarks

Accuracy on 161 descriptions, from websites the model never saw during training:

| Model | Top-1 | Top-3 | MRR |
| --- | --- | --- | --- |
| Base model, before fine-tuning | 82.6% | 93.8% | 0.890 |
| **Selenia, as shipped** | **89.4%** | **96.3%** | **0.933** |

Top-1 is how often the right element ranked first. A `find` takes about 20–35 ms on a laptop CPU
(Apple M1, Python package), after a one-time model load of about 0.4 s.

How it compares with the alternatives:

| | Selenia | LLM agents (browser-use, Stagehand, Skyvern…) | Hand-written XPath / CSS |
| --- | --- | --- | --- |
| Survives UI refactors | ✅ | ✅ | ❌ |
| Runs offline, no API key | ✅ | ❌ (unless you host an LLM) | ✅ |
| Cost per step | $0 | API tokens | $0 |
| Latency per element | tens of ms | seconds | ms |
| Same page + same description → same element | ✅ | ❌ | ✅ |
| Refuses ambiguous matches | ✅ | ❌ | n/a |
| Plans multi-step tasks on its own | ❌ | ✅ | ❌ |

If you want an autonomous agent, use an agent. If you want fast, free locators inside the tests you
already have, use Selenia.

## How matches are chosen

Selenia lists the elements on the page and gives each one a score from 0 to 1 against your
description. `find` returns the top element only if it passes two checks:

1. **It is a confident match:** it scores at least `min_score` (default 0.5).
2. **It is a clear winner:** it beats the runner-up by at least `min_margin` (default 0.05).

Otherwise it raises an error that names the closest candidates, so you can see what to add to your
description.

## Python API

### `Selenia(driver, model_client=None)`

| Argument | Description |
| --- | --- |
| `driver` | Any Selenium WebDriver |
| `model_client` | A `LocalRanker` with your own settings. Uses the defaults when unset |

### `selenia.find(description)`

Returns the `WebElement` that best matches the description. Raises Selenium's
`NoSuchElementException` when there is no confident match or no clear winner.

### `selenia.find_all(description)`

Returns a list of every `WebElement` scoring at least `min_score`, best match first. The list is
empty if nothing fits.

### `LocalRanker(model_dir=None, min_score=0.5, min_margin=0.05)`

| Argument | Default | Description |
| --- | --- | --- |
| `model_dir` | `None` | Folder of a model you trained. Uses the downloaded model when unset |
| `min_score` | `0.5` | Lowest score an element needs to count as a match |
| `min_margin` | `0.05` | How far the top match must beat the runner-up. `0` always takes the top pick |

```python
from selenia import LocalRanker, Selenia

selenia = Selenia(driver, LocalRanker(min_score=0.6, min_margin=0.03))
```

## Node.js API

### `new Selenia(page, options)`

`page` is a Playwright `Page` or `Frame`. All options are optional:

| Option | Default | Description |
| --- | --- | --- |
| `minScore` | `0.5` | Lowest score an element needs to count as a match |
| `minMargin` | `0.05` | How far the top match must beat the runner-up. `0` always takes the top pick |
| `modelDir` | unset | Folder of a model you trained. Uses the downloaded model when unset |

### `await selenia.find(description)`

Resolves to the Playwright `Locator` that best matches the description. Throws `SeleniaLookupError`
when there is no confident match or no clear winner.

### `await selenia.findAll(description)`

Resolves to an array of every `Locator` scoring at least `minScore`, best match first.

See the [package README](packages/selenia-playwright/README.md) for more.

## Environment variables

These work in both packages:

| Variable | Description |
| --- | --- |
| `SELENIA_CACHE_DIR` | Where the downloaded model is kept. Defaults to `~/.cache/selenia` (Python) or `~/.cache/selenia-playwright` (Node.js) |
| `SELENIA_MODEL_URL` | Fetch the model from your own mirror instead of the GitHub release |
| `SELENIA_MODEL_DIR` | Use a model you trained yourself |

## Guides

These examples use Python. More runnable scripts, including a full checkout flow, are in
[examples/](examples/README.md).

### Waiting for elements

`find` looks at the page once and does not wait. On pages that load content late, pair it with
Selenium's `WebDriverWait`, which retries until the element appears:

```python
from selenium.webdriver.support.ui import WebDriverWait

button = WebDriverWait(driver, 10).until(lambda d: selenia.find("the checkout button"))
button.click()
```

### Handling ambiguous matches

On a page with six "Add to cart" buttons, `find("add to cart button")` raises. Say which one you
mean:

```python
selenia.find("add the bike light to the cart").click()
```

If any of them will do, use `find_all` and take the first, or set `min_margin=0`.

### Working with iframes

Iframes are not searched automatically. Switch into the frame first:

```python
driver.switch_to.frame(driver.find_element("css selector", "iframe#payment"))
selenia.find("card number field").send_keys("4242 4242 4242 4242")
driver.switch_to.default_content()
```

In Playwright, pass the `Frame` instead of the page: `new Selenia(frame)`.

### Using it in pytest

Load the model once per run and give each test a fresh browser:

```python
import pytest
from selenium import webdriver
from selenia import LocalRanker, Selenia

@pytest.fixture(scope="session")
def ranker():
    return LocalRanker()

@pytest.fixture
def selenia(ranker):
    driver = webdriver.Chrome()
    yield Selenia(driver, ranker)
    driver.quit()

def test_login(selenia):
    selenia.driver.get("https://www.saucedemo.com/")
    selenia.find("username field").send_keys("standard_user")
    selenia.find("password field").send_keys("secret_sauce")
    selenia.find("the login button").click()
    assert "inventory" in selenia.driver.current_url
```

## The model and training

The model is a cross-encoder based on `ms-marco-MiniLM-L-6-v2`, fine-tuned on about 28,800
description/element pairs collected from real websites and exported to int8 ONNX. It is downloaded
once, verified against a checksum, and works offline after that.

Retraining on screens from your own product is the fastest way to improve accuracy for your tests.
The full pipeline is in [training/](training/README.md). To use the result, pass its output folder,
`training/models/selenia-ce`, as `model_dir` (Python) or `modelDir` (Node.js), or set
`SELENIA_MODEL_DIR`.

## Running tests

Python:

```bash
python -m pytest tests/
```

The browser tests in `tests/test_browser.py` drive headless Chrome against a local page and are
skipped when Chrome cannot start. Tests that use the real model are skipped unless a trained model
is at `training/models/selenia-ce` or `SELENIA_MODEL_DIR`.

Node.js:

```bash
cd packages/selenia-playwright
npm install
npm test
```

## Contributing

Issues and pull requests are welcome. Especially useful: pages where Selenia picks the wrong
element. Open an issue with the URL and your description, so they can be added to the training and
evaluation data.

If Selenia saves you from fixing a broken locator, a ⭐ helps other people find it.

## License

[MIT](LICENSE)

---

Made with ❤️ by Penielny
