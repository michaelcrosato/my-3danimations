// The page's words in the visitor's language (52in1's AI Hub Languages v1, its *Example* in TypeScript): every line a
// visitor reads is in index.html's `game-lines` block under an id; a translation step may add a `game-translations`
// block beside it. The language is the address's ?lang= (the hub always adds it), else this browser's saved choice
// (`lang:` and the page's path), else its languages, else English; ?lang=en-XA, zh-XC and ar-XB make the three test
// languages from the English lines. A missing, empty or broken translation shows the English line. Tool replies are
// the tools' own text and stay as they are.

type Line = string | Record<string, string>;
type Block = { language: string; lines: Record<string, Line>; max?: Record<string, number> };

const read = <T>(id: string): T | null => {
  try {
    return JSON.parse(document.getElementById(id)?.textContent ?? "null") as T | null;
  } catch {
    return null;
  }
};
const own = (o: unknown, k: string): unknown => (o && typeof o === "object" && Object.hasOwn(o, k) ? (o as Record<string, unknown>)[k] : undefined);

/** The test languages, chosen only by ?lang=. */
export const FAKE: readonly string[] = ["en-XA", "zh-XC", "ar-XB"];
const RTL = /^(ar|fa|ur|he|ps|sd|ug|yi|ckb|dv)\b/i;

const SOURCE: Block = read<Block>("game-lines") ?? { language: "en", lines: {} };
const TRANSLATIONS = read<Record<string, { lines?: Record<string, Line> }>>("game-translations") ?? {};

/** The language to show: ?lang=, then the saved choice, the browser's languages, the page's own. */
export function pickLanguage(available: readonly string[], search = location.search): string {
  const asked = new URLSearchParams(search).get("lang");
  if (asked && FAKE.includes(asked)) return asked;
  let saved: string | null = null;
  try {
    saved = localStorage.getItem(`lang:${location.pathname}`);
  } catch {
    // no storage: the browser's languages decide
  }
  const parts = (code: string): string[] => {
    try {
      const l = new Intl.Locale(code).maximize();
      return [l.language, l.script ?? ""];
    } catch {
      return [];
    }
  };
  for (const want of [asked, saved, ...(navigator.languages ?? [])].filter((x): x is string => Boolean(x))) {
    const [language, script] = parts(want);
    const hit = available.find((a) => a.toLowerCase() === want.toLowerCase()) ?? available.find((a) => parts(a)[0] === language && parts(a)[1] === script) ?? available.find((a) => parts(a)[0] === language);
    if (hit) return hit;
  }
  return SOURCE.language;
}

/** The language the page shows, and which way its text runs. */
export const lang = pickLanguage([SOURCE.language, ...Object.keys(TRANSLATIONS)]);
/** "rtl" for a language written right to left. */
export const dir: "rtl" | "ltr" = RTL.test(lang) ? "rtl" : "ltr";
const table = (own(own(TRANSLATIONS, lang), "lines") ?? {}) as Record<string, Line>;

/** A line's width in letters (a Chinese, Japanese or Korean character counts two; tags count nothing). */
function width(line: string): number {
  return Array.from(line.replace(/\{[^{}]*\}/g, "")).reduce((n, g) => n + (/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u.test(g) ? 2 : 1), 0);
}

/** A test language made from an English line before its blanks are filled. */
export function fake(line: string, language: string, max?: number): string {
  const HAN = "的一是不了人我在有他这中大来上国个到说们为子和你地出道也时年得就那要下以生会自着去之过家学对", ARABIC = "ابتثجحخدذرزسشصضطظعغفقكلمنهوي";
  const ACCENT: Record<string, string> = { a: "á", e: "é", i: "í", o: "ó", u: "ú", n: "ñ", c: "ç", A: "Á", E: "É", I: "Í", O: "Ó", U: "Ú", N: "Ñ" };
  const out = line.split(/(\{[^{}]*\})/).map((part, i) => {
    if (i % 2) return part;
    if (language === "zh-XC") return part.replace(/[\p{L}\p{M}]+/gu, (w) => Array.from({ length: Math.ceil([...w].length / 2) }, (_, k) => HAN[(w.codePointAt(k)! * 7 + k) % HAN.length]).join("")).replace(/[,.!?:;]/g, (p) => "，。！？：；"[",.!?:;".indexOf(p)]!).replace(/[ \t]+/g, "");
    if (language === "ar-XB") return part.replace(/\p{L}\p{M}*/gu, (c) => ARABIC[c.codePointAt(0)! % ARABIC.length]!);
    return part.replace(/[aeiounc]/gi, (c) => ACCENT[c] ?? c);
  }).join("");
  if (language !== "en-XA") return out;
  if (max) return `[${out}${"·".repeat(Math.max(0, max - width(out) - 2))}]`;
  return out.split("\n").map((p) => `[${p} ${"·".repeat(Math.ceil(width(p) * 0.4))}]`).join("\n");
}

/** Line `id` in the visitor's language, its {blanks} filled from `values` ({count} picks a plural form); the English
 *  line when the translation is missing or broken, the id itself when there is no such line. */
export function t(id: string, values: Record<string, string | number> = {}): string {
  const usable = (v: unknown): v is Line => (typeof v === "string" && v !== "") || (!!v && typeof v === "object" && Object.values(v).every((s) => typeof s === "string"));
  const mine = own(table, id), translated = usable(mine), textLang = translated ? lang : SOURCE.language;
  let line = (translated ? mine : own(SOURCE.lines, id)) as Line | undefined;
  if (!usable(line)) return id;
  if (typeof line === "object") {
    const n = Number(values.count ?? 0);
    line = (n === 0 && line.zero) || line[new Intl.PluralRules(textLang).select(n)] || line.other || Object.values(line)[0]!;
  }
  let text = line as string;
  if (FAKE.includes(lang)) text = fake(text, lang, SOURCE.max?.[id]);
  text = text.replace(/\{(\w+)\}/g, (tag, name: string) => {
    if (!Object.hasOwn(values, name)) return tag;
    const v = values[name]!, s = typeof v === "number" ? new Intl.NumberFormat(textLang).format(v) : v;
    return dir === "rtl" ? `⁨${s}⁩` : s;
  });
  return text;
}

/** Every element written with data-line="id" gets its line; the page's <html> its language and direction. */
export function fillPage(root: ParentNode = document): void {
  document.documentElement.lang = lang;
  document.documentElement.dir = dir;
  for (const el of Array.from(root.querySelectorAll<HTMLElement>("[data-line]"))) el.textContent = t(el.dataset.line!);
  for (const el of Array.from(root.querySelectorAll<HTMLElement>("[data-line-label]"))) el.setAttribute("aria-label", t(el.dataset.lineLabel!));
  for (const el of Array.from(root.querySelectorAll<HTMLInputElement>("[data-line-placeholder]"))) el.placeholder = t(el.dataset.linePlaceholder!);
}

/** Every line id the page's own block holds (for the console handle and the tests). */
export const LINE_IDS: readonly string[] = Object.keys(SOURCE.lines);
