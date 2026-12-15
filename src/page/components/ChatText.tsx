import type { ReactNode } from "react";

type Inline =
  | { readonly type: "text"; readonly text: string }
  | { readonly type: "em"; readonly children: ReadonlyArray<Inline> }
  | { readonly type: "code"; readonly text: string };

type Block =
  | { readonly type: "p"; readonly children: ReadonlyArray<Inline> }
  | { readonly type: "list"; readonly ordered: boolean; readonly items: ReadonlyArray<ReadonlyArray<Inline>> }
  | { readonly type: "code"; readonly text: string };

const BULLET = /^\s*[-*•]\s+(.*)$/;
const NUMBER = /^\s*\d{1,3}[.)](?:\s+(.*))?$/;
const FENCE = /^\s*```/;

function parseBlocks(source: string): Block[] {
  const lines = source.replace(/\r\n?/g, "\n").split("\n");
  const blocks: Block[] = [];
  let paragraph: string[] = [];
  let list: { ordered: boolean; items: string[] } | null = null;
  const flush = () => {
    if (paragraph.length) blocks.push({ type: "p", children: parseInline(paragraph.join("\n")) });
    const items = list?.items.filter((i) => i.trim() !== "") ?? [];
    if (list && items.length)
      blocks.push({ type: "list", ordered: list.ordered, items: items.map((i) => parseInline(i)) });
    paragraph = [];
    list = null;
  };
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!;
    if (FENCE.test(line)) {
      flush();
      const code: string[] = [];
      while (++i < lines.length && !FENCE.test(lines[i]!)) code.push(lines[i]!);
      blocks.push({ type: "code", text: code.join("\n") });
      continue;
    }
    if (line.trim() === "") {
      flush();
      continue;
    }
    const bullet = BULLET.exec(line);
    const number = bullet ? null : NUMBER.exec(line);
    if (bullet || number) {
      const ordered = number !== null;
      if (paragraph.length || (list && list.ordered !== ordered)) flush();
      list ??= { ordered, items: [] };
      list.items.push((bullet ?? number)![1] ?? "");
      continue;
    }
    if (list && /^\s{2,}\S/.test(line)) {
      list.items[list.items.length - 1] += ` ${line.trim()}`;
      continue;
    }
    if (list) flush();
    const heading = /^#{1,6}\s+(.*)$/.exec(line);
    paragraph.push(heading ? heading[1]! : line.replace(/^>\s?/, ""));
  }
  flush();
  return blocks;
}

const INLINE =
  /(`[^`\n]+`)|(!?\[[^\]\n]*\]\([^)\s]+\))|(\*\*[^*\n]+\*\*|__[^_\n]+__)|(\*[^*\s][^*\n]*\*|(?<![\w])_[^_\s][^_\n]*_(?![\w]))/g;

function pushText(out: Inline[], text: string) {
  if (!text) return;
  const last = out.at(-1);
  if (last?.type === "text") out[out.length - 1] = { type: "text", text: last.text + text };
  else out.push({ type: "text", text });
}

function parseInline(text: string): Inline[] {
  const out: Inline[] = [];
  let last = 0;
  for (const match of text.matchAll(INLINE)) {
    const at = match.index;
    pushText(out, text.slice(last, at));
    const [all, code, link, strong, em] = match;
    if (code) out.push({ type: "code", text: code.slice(1, -1) });
    else if (link) {
      const image = link.startsWith("!");
      const label = link.slice(image ? 2 : 1, link.indexOf("]")).trim();
      const url = link.slice(link.indexOf("](") + 2, -1);
      pushText(out, image ? label : label && label !== url ? `${label} (${url})` : url);
    } else if (strong) {
      for (const part of parseInline(strong.slice(2, -2))) {
        if (part.type === "text") pushText(out, part.text);
        else out.push(part);
      }
    } else if (em) out.push({ type: "em", children: parseInline(em.slice(1, -1)) });
    last = at + all.length;
  }
  pushText(out, text.slice(last));
  return out;
}

function renderInline(nodes: ReadonlyArray<Inline>): ReactNode[] {
  return nodes.map((node, i) => {
    switch (node.type) {
      case "text":
        return node.text;
      case "code":
        return <code key={i}>{node.text}</code>;
      case "em":
        return <em key={i}>{renderInline(node.children)}</em>;
      default:
        return null;
    }
  });
}

export function ChatText({ text, lang }: { text: string; lang?: string }) {
  return (
    <div className="yc-chat-text" lang={lang}>
      {parseBlocks(text).map((block, i) => {
        if (block.type === "code") {
          return (
            <pre key={i}>
              <code>{block.text}</code>
            </pre>
          );
        }
        if (block.type === "list") {
          const items = block.items.map((item, j) => <li key={j}>{renderInline(item)}</li>);
          return block.ordered ? <ol key={i}>{items}</ol> : <ul key={i}>{items}</ul>;
        }
        return <p key={i}>{renderInline(block.children)}</p>;
      })}
    </div>
  );
}
