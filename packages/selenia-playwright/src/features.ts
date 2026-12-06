export interface Candidate {
  id: string | number;
  tag: string;
  type?: string;
  role?: string;
  text?: string;
  label?: string;
  aria?: string;
  placeholder?: string;
  alt?: string;
  title?: string;
  name?: string;
  testid?: string;
  href?: string;
  near?: string;
  context?: string;
  x?: number;
  y?: number;
  in_shadow?: boolean;
}

const INPUT_NOUNS: Record<string, string> = {
  search: "search box",
  email: "email field",
  password: "password field",
  tel: "phone field",
  number: "number field",
  url: "url field",
  date: "date picker",
  checkbox: "checkbox",
  radio: "radio button",
  file: "file upload",
  submit: "button",
  button: "button",
  reset: "button",
  range: "slider"
};

const ROLE_NOUNS: Record<string, string> = {
  button: "button",
  link: "link",
  tab: "tab",
  menuitem: "menu item",
  checkbox: "checkbox",
  switch: "toggle",
  combobox: "dropdown",
  textbox: "input",
  searchbox: "search box",
  dialog: "dialog",
  heading: "heading",
  option: "option"
};

export function noun(element: Candidate): string {
  const tag = element.tag || "";
  const type = (element.type || "").toLowerCase();
  const role = (element.role || "").toLowerCase();
  if (ROLE_NOUNS[role]) return ROLE_NOUNS[role];
  if (tag === "input") return INPUT_NOUNS[type] || "input";
  return ({
    button: "button",
    a: "link",
    select: "dropdown",
    textarea: "text area",
    img: "image",
    label: "label",
    summary: "toggle",
    h1: "heading",
    h2: "heading",
    h3: "heading",
    h4: "heading",
    h5: "heading",
    h6: "heading"
  })[tag] || "text";
}

export function position(element: Candidate): string {
  const x = element.x ?? 0.5;
  const y = element.y ?? 0.5;
  const vertical = y < 0.2 ? "top" : y > 0.8 ? "bottom" : "middle";
  const horizontal = x < 0.33 ? "left" : x > 0.66 ? "right" : "center";
  return `${vertical} ${horizontal}`;
}

export function elementToText(element: Candidate): string {
  const parts = [`[${noun(element)}] ${element.text ?? ""}`.trim()];
  const keys = ["label", "aria", "placeholder", "alt", "title", "name", "testid", "href"] as const;
  for (const key of keys) {
    const value = element[key];
    if (value && value !== element.text) parts.push(`${key}: ${value}`);
  }
  if (element.near) parts.push(`near: ${element.near}`);
  if (element.context) parts.push(`in: ${element.context}`);
  parts.push(`pos: ${position(element)}`);
  return parts.join(" | ");
}
