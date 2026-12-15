
export type Literal = { line: number; text: string };

export function literals(source: string): Literal[] {
  const out: Literal[] = [];
  const end = source.length;
  let i = 0;
  let before = "";
  const lineAt = (at: number) => source.slice(0, at).split("\n").length;
  const escaped = () => {
    const c = source[i + 1] ?? "";
    i += 2;
    return c === "n" ? "\n" : c;
  };
  const quoted = (quote: string) => {
    const at = i++;
    let text = "";
    while (i < end && source[i] !== quote) text += source[i] === "\\" ? escaped() : source[i++];
    i++;
    out.push({ line: lineAt(at), text });
  };
  const template = () => {
    const at = i++;
    let text = "";
    while (i < end && source[i] !== "`") {
      if (source[i] === "\\") text += escaped();
      else if (source[i] === "$" && source[i + 1] === "{") {
        let depth = 1;
        i += 2;
        while (i < end && depth) {
          const c = source[i]!;
          if (c === '"' || c === "'") quoted(c);
          else if (c === "`") template();
          else {
            if (c === "{") depth++;
            if (c === "}") depth--;
            i++;
          }
        }
        text += "{…}";
      } else text += source[i++];
    }
    i++;
    out.push({ line: lineAt(at), text });
  };
  while (i < end) {
    const c = source[i]!;
    if (c === "/" && source[i + 1] === "/") {
      while (i < end && source[i] !== "\n") i++;
    } else if (c === "/" && source[i + 1] === "*") {
      const close = source.indexOf("*/", i + 2);
      i = close < 0 ? end : close + 2;
    } else if (c === '"' || c === "'") {
      quoted(c);
      before = "x";
    } else if (c === "`") {
      template();
      before = "x";
    } else if (c === "/" && /^(|[(,=:?&|!{};[]|return)$/.test(before)) {
      let inClass = false;
      i++;
      while (i < end && (source[i] !== "/" || inClass)) {
        if (source[i] === "\\") i++;
        else if (source[i] === "[") inClass = true;
        else if (source[i] === "]") inClass = false;
        i++;
      }
      i++;
      before = "x";
    } else {
      if (!/\s/.test(c)) before = /\w/.test(c) ? `${/\w+$/.exec(before)?.[0] ?? ""}${c}` : c;
      i++;
    }
  }
  return out;
}
