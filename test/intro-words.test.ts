import assert from "node:assert/strict";
import { test } from "node:test";
import { chosenLanguage, keepLanguage, LANGUAGES, systemLanguage } from "../src/page/intro/language.ts";
import { WORDS, type Words } from "../src/page/intro/words.ts";

const storage = (kept: Record<string, string> = {}) => ({
  getItem: (k: string) => kept[k] ?? null,
  setItem: (k: string, v: string) => void (kept[k] = v),
  kept,
});

test("the system's language decides by its first match: Dutch only when that is nl, else English", () => {
  assert.equal(systemLanguage(["nl-NL", "en-US"]), "nl");
  assert.equal(systemLanguage(["nl"]), "nl");
  assert.equal(systemLanguage(["NL-be"]), "nl");
  assert.equal(systemLanguage(["en-GB", "nl-NL"]), "en");
  assert.equal(systemLanguage(["de-DE", "fr", "nl-BE", "en"]), "nl", "languages the introduction does not speak are passed over");
  assert.equal(systemLanguage(["de-DE", "en-US", "nl"]), "en");
  assert.equal(systemLanguage(["de-DE"]), "en");
  assert.equal(systemLanguage([]), "en");
  assert.equal(systemLanguage(["nld"]), "en", "only the language's own two letters count");
});

test("a choice is kept on the device and wins over the system's language; anything else kept is passed over", () => {
  const s = storage();
  assert.equal(chosenLanguage(s, ["nl-NL"]), "nl");
  keepLanguage(s, "en");
  assert.equal(chosenLanguage(s, ["nl-NL"]), "en");
  keepLanguage(s, "nl");
  assert.equal(chosenLanguage(s, ["en-US"]), "nl");
  assert.equal(chosenLanguage(storage({ "yourcanvas-language": "fr" }), ["en-US"]), "en");
  assert.equal(chosenLanguage(storage({ "yourcanvas-language": "fr" }), ["nl"]), "nl");
  const refusing = { getItem: () => { throw new Error("denied"); }, setItem: () => { throw new Error("denied"); } };
  assert.equal(chosenLanguage(refusing, ["nl-NL"]), "nl");
  assert.doesNotThrow(() => keepLanguage(refusing, "en"));
});

function leaves(words: unknown, at = ""): [string, unknown][] {
  if (typeof words === "function") return [[at, words("Claude", "pi4.local:7443")]];
  if (Array.isArray(words)) return words.flatMap((w, i) => leaves(w, `${at}[${i}]`));
  if (words && typeof words === "object") return Object.entries(words).flatMap(([k, w]) => leaves(w, at ? `${at}.${k}` : k));
  return [[at, words]];
}

test("each language has every word, none empty, and the two are told apart", () => {
  assert.deepEqual(Object.keys(WORDS).sort(), [...LANGUAGES].map((l) => l.id).sort());
  const en = leaves(WORDS.en), nl = leaves(WORDS.nl);
  assert.deepEqual(nl.map(([path]) => path), en.map(([path]) => path), "the same words, in the same places");
  for (const [path, value] of [...en, ...nl]) assert.ok(typeof value === "string" && value.trim() !== "", `${path} is said`);
  const different = en.filter(([path, value]) => nl.find(([p]) => p === path)![1] !== value);
  assert.ok(different.length > en.length * 0.8, "the Dutch words are Dutch");
  assert.equal(WORDS.nl.ai.lines.claude, "Claude Pro of hoger nodig");
  assert.equal(WORDS.en.signIn.title("Claude"), "Sign in with Claude");
});

test("each language names itself in its own words", () => {
  assert.deepEqual(LANGUAGES.map((l) => [l.id, l.name]), [["en", "English"], ["nl", "Nederlands"]]);
  const typed: Words = WORDS.en;
  assert.ok(typed.welcome.title.length === 2);
});

test("the AI step's lines say what each way takes, ChatGPT's first; no badge words, no colon or semicolon", () => {
  assert.deepEqual(Object.keys(WORDS.en.ai.lines), ["chatgpt", "claude", "opencode"]);
  assert.deepEqual(WORDS.en.ai.lines, { chatgpt: "A free account works", claude: "Needs Claude Pro or higher", opencode: "Free to start, or use your own key" });
  assert.deepEqual(WORDS.nl.ai.lines, { chatgpt: "Werkt met een gratis account", claude: "Claude Pro of hoger nodig", opencode: "Gratis starten, of met je eigen sleutel" });
  for (const lang of ["en", "nl"] as const) {
    const ai = WORDS[lang].ai as Record<string, unknown>;
    assert.equal(ai.paid, undefined);
    assert.equal(ai.keyRequired, undefined);
    for (const word of [...Object.values(WORDS[lang].ai.lines), WORDS[lang].ai.later, WORDS[lang].ai.laterWhy, WORDS[lang].ai.advanced, WORDS[lang].ai.ocLead]) assert.doesNotMatch(word, /[:;]/, word);
  }
  assert.equal(WORDS.en.ai.advanced, "Local model or your own address? Set it later in Settings › Assistant › Advanced.");
  assert.equal(WORDS.nl.ai.advanced, "Lokaal model of een eigen adres? Dat stel je later in onder Instellingen › Assistent › Geavanceerd.");
});

test("setting up this Mac says sizes in whole megabytes, in the language's numbers", async () => {
  const { megabytes } = await import("../src/page/intro/setup-words.ts");
  assert.equal(megabytes(678_400_000, "en"), "678 MB");
  assert.equal(megabytes(763_869_569, "nl"), "764 MB");
  assert.equal(megabytes(1_234_000_000, "nl"), "1.234 MB");
});
