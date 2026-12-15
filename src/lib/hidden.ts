// Not U+FE0E and U+FE0F: they pick an emoji's or a text's look and come with most emoji.
const HIDDEN = /(?![\uFE0E\uFE0F])[\p{Cf}\p{Default_Ignorable_Code_Point}]/gu;

const codeOf = (c: string) => `U+${c.codePointAt(0)!.toString(16).toUpperCase().padStart(4, "0")}`;

export function hiddenMarks(text: string): (string | { code: string })[] {
  const parts: (string | { code: string })[] = [];
  let at = 0;
  for (const m of text.matchAll(HIDDEN)) {
    if (m.index > at) parts.push(text.slice(at, m.index));
    parts.push({ code: codeOf(m[0]) });
    at = m.index + m[0].length;
  }
  if (at < text.length) parts.push(text.slice(at));
  return parts;
}

export const hasHidden = (text: string) => text.search(HIDDEN) !== -1;
