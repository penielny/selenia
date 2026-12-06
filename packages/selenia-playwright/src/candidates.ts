import type { Candidate } from "./features.js";

type CandidateRoot = Document | ShadowRoot;

export function collectCandidates(seleniaPrefix: string): Candidate[] {
  const INTERACTIVE =
    "a,button,input,select,textarea,summary,label,img[alt]," +
    '[role],[onclick],[tabindex]:not([tabindex="-1"]),[contenteditable="true"],[data-testid],' +
    "h1,h2,h3,h4,h5,h6";
  const LANDMARKS =
    "form,nav,header,footer,aside,main,dialog,section,[role=dialog],[role=navigation],[role=search],[role=banner]";
  const CLICKABLE_PARENT =
    "a,button,[role=button],[role=link],[role=menuitem],[role=tab],label,summary";

  function clean(value: string | null | undefined, limit = 100): string {
    return (value || "").replace(/\s+/g, " ").trim().slice(0, limit);
  }

  function textOf(element: Element): string {
    return element instanceof HTMLElement
      ? element.innerText
      : element.textContent || "";
  }

  function visible(element: Element): DOMRect | null {
    const rect = element.getBoundingClientRect();
    if (rect.width < 1 || rect.height < 1) return null;
    const style = getComputedStyle(element);
    if (
      style.display === "none" ||
      style.visibility === "hidden" ||
      Number(style.opacity) === 0
    )
      return null;
    return rect;
  }

  function byIds(root: CandidateRoot, ids: string | null): string {
    return (ids || "")
      .split(/\s+/)
      .filter(Boolean)
      .map((id) => {
        const target =
          root instanceof Document
            ? root.getElementById(id)
            : Array.from(root.querySelectorAll<HTMLElement>("[id]")).find(
                (element) => element.id === id,
              );
        return target ? textOf(target) : "";
      })
      .join(" ");
  }

  function labelOf(element: Element, root: CandidateRoot): string {
    const labels =
      element instanceof HTMLInputElement ||
      element instanceof HTMLSelectElement ||
      element instanceof HTMLTextAreaElement
        ? element.labels
        : null;
    const parts = labels ? Array.from(labels, textOf) : [];
    const labelledBy = element.getAttribute("aria-labelledby");
    if (labelledBy) parts.push(byIds(root, labelledBy));
    return clean(parts.join(" "), 80);
  }

  function contextOf(element: Element): string {
    let node: Element | null = element.parentElement;
    if (!node) {
      const root = element.getRootNode();
      if (root instanceof ShadowRoot) node = root.host;
    }
    while (node) {
      if (node.matches(LANDMARKS)) {
        const kind = (node.getAttribute("role") || node.tagName).toLowerCase();
        let name =
          node.getAttribute("aria-label") || node.getAttribute("title") || "";
        if (!name) {
          const heading = node.querySelector(
            "legend,h1,h2,h3,h4,[role=heading]",
          );
          if (heading) name = textOf(heading);
        }
        return clean(`${kind}${name ? ` ${name}` : ""}`, 60);
      }
      const root = node.getRootNode();
      node =
        node.parentElement || (root instanceof ShadowRoot ? root.host : null);
    }
    return "";
  }

  function nearOf(element: Element, ownText: string): string {
    let node = element.parentElement;
    let depth = 0;
    while (node && depth < 4 && !node.matches(LANDMARKS)) {
      if (node.tagName === "TR") {
        const cell = node.querySelector("th,td");
        const text =
          cell && !cell.contains(element) ? clean(textOf(cell), 60) : "";
        if (text && text !== ownText) return text;
      }
      const heading = node.querySelector(
        "h1,h2,h3,h4,h5,h6,[role=heading],legend,strong",
      );
      if (
        heading &&
        heading !== element &&
        !element.contains(heading) &&
        !heading.contains(element)
      ) {
        const text = clean(textOf(heading), 60);
        if (text && text !== ownText) return text;
      }
      node = node.parentElement;
      depth++;
    }
    return "";
  }

  function ownText(element: Element): string {
    if (
      element instanceof HTMLInputElement &&
      ["submit", "button", "reset"].includes(element.type)
    )
      return element.value;
    if (element instanceof HTMLSelectElement) {
      return element.options[element.selectedIndex]?.text || "";
    }
    if (
      element instanceof HTMLInputElement ||
      element instanceof HTMLTextAreaElement
    )
      return "";
    return textOf(element);
  }

  function shortHref(element: Element): string {
    const href = element.getAttribute("href");
    if (!href || href.startsWith("javascript:") || href === "#") return "";
    try {
      const url = new URL(href, location.href);
      return clean(
        `${url.host !== location.host ? url.host : ""}${url.pathname}`,
        50,
      );
    } catch {
      return clean(href, 50);
    }
  }

  const output: Candidate[] = [];
  const seen = new Set<Element>();
  const pageWidth =
    Math.max(document.documentElement.scrollWidth, window.innerWidth) || 1;
  const pageHeight =
    Math.max(document.documentElement.scrollHeight, window.innerHeight) || 1;
  let nextId = 0;

  function consider(element: Element, root: CandidateRoot): void {
    if (seen.has(element)) return;
    seen.add(element);
    const rect = visible(element);
    if (!rect) return;
    const text = clean(ownText(element));
    const tag = element.tagName.toLowerCase();
    const isLeafText = !element.matches(INTERACTIVE);
    if (isLeafText && element.parentElement?.closest(CLICKABLE_PARENT)) return;
    const id = nextId++;
    element.setAttribute("data-selenia-id", String(id));
    let stableId = element.getAttribute("data-selenia-playwright-id");
    if (!stableId) {
      stableId = `${seleniaPrefix}-${id}`;
      element.setAttribute("data-selenia-playwright-id", stableId);
    }
    output.push({
      id: stableId,
      tag,
      type: clean(element.getAttribute("type"), 20),
      role: clean(element.getAttribute("role"), 20),
      text,
      label: labelOf(element, root),
      aria: clean(element.getAttribute("aria-label"), 80),
      placeholder: clean(element.getAttribute("placeholder"), 60),
      name: clean(element.getAttribute("name"), 40),
      title: clean(element.getAttribute("title"), 60),
      alt: clean(element.getAttribute("alt"), 60),
      testid: clean(
        element.getAttribute("data-testid") ||
          element.getAttribute("data-test"),
        40,
      ),
      href: tag === "a" ? shortHref(element) : "",
      context: contextOf(element),
      near: nearOf(element, text),
      x: +((rect.left + rect.width / 2 + window.scrollX) / pageWidth).toFixed(
        3,
      ),
      y: +((rect.top + rect.height / 2 + window.scrollY) / pageHeight).toFixed(
        3,
      ),
      in_shadow: root !== document,
    });
  }

  function walk(root: CandidateRoot): void {
    root
      .querySelectorAll("[data-selenia-id]")
      .forEach((element) => element.removeAttribute("data-selenia-id"));
    root
      .querySelectorAll(INTERACTIVE)
      .forEach((element) => consider(element, root));
    root
      .querySelectorAll("p,span,div,li,td,th,dd,dt,strong,em,small")
      .forEach((element) => {
        if (element.childElementCount === 0) {
          const text = clean(element.textContent, 200);
          if (text.length > 0 && text.length <= 120) consider(element, root);
        }
      });
    root.querySelectorAll("*").forEach((element) => {
      if (element.shadowRoot) walk(element.shadowRoot);
    });
  }

  walk(document);
  return output;
}
