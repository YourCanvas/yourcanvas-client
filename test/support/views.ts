import { partsText } from "@yourcanvas/protocol/view";
import type { Part, Resolved } from "@yourcanvas/protocol/widget/resolve";
import { blocksOf } from "../../src/lib/views.ts";

export const viewWords = (view: Resolved, lang = "en-GB"): string[] =>
  [...blocksOf(view)].flatMap(({ block }) => ("parts" in block && Array.isArray(block.parts) ? [partsText(block.parts as Part[], { lang })] : []));
