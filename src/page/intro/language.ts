import { useEffect, useState } from "react";

export type Lang = "en" | "nl";

export const LANGUAGES: readonly { id: Lang; name: string }[] = [
  { id: "en", name: "English" },
  { id: "nl", name: "Nederlands" },
];

const KEY = "yourcanvas-language";

export interface Kept {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

const isLang = (x: unknown): x is Lang => LANGUAGES.some((l) => l.id === x);

export function systemLanguage(languages: readonly string[]): Lang {
  for (const tag of languages) {
    const primary = tag.toLowerCase().split("-")[0];
    if (isLang(primary)) return primary;
  }
  return "en";
}

export function chosenLanguage(kept: Kept, languages: readonly string[]): Lang {
  try {
    const choice = kept.getItem(KEY);
    if (isLang(choice)) return choice;
  } catch {}
  return systemLanguage(languages);
}

export function keepLanguage(kept: Kept, lang: Lang): void {
  try {
    kept.setItem(KEY, lang);
  } catch {}
}

const CHANGED = "yourcanvas-language";

export function useLanguage(): [Lang, (lang: Lang) => void] {
  const read = () => chosenLanguage(localStorage, navigator.languages);
  const [lang, setLang] = useState<Lang>(read);
  useEffect(() => {
    const on = () => setLang(read());
    window.addEventListener(CHANGED, on);
    window.addEventListener("storage", on);
    return () => {
      window.removeEventListener(CHANGED, on);
      window.removeEventListener("storage", on);
    };
  }, []);
  const choose = (next: Lang) => {
    keepLanguage(localStorage, next);
    setLang(next);
    window.dispatchEvent(new Event(CHANGED));
  };
  return [lang, choose];
}
