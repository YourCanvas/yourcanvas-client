import assert from "node:assert/strict";
import { test } from "node:test";
import { boxOf, layoutOf, unitsOf } from "../src/page/builder/option-layout.ts";
import { shownMessages, stepWords, type Names } from "../src/page/conversation.ts";
import type { ConversationRead, Message } from "../src/lib/types.ts";

const names: Names = { accounts: [], packages: [], operations: [] };

test("an option is drawn at its named size: a unit at most 128 pixels, the gaps as on the canvas, smaller where there is less room", () => {
  assert.deepEqual(unitsOf("square"), { w: 2, h: 2 });
  assert.deepEqual(unitsOf("wide"), { w: 2, h: 1 });
  assert.deepEqual(unitsOf("no such size"), { w: 2, h: 2 }, "square for a size it does not know");
  assert.deepEqual(boxOf(unitsOf("square"), 600), { width: 268, height: 268 });
  assert.deepEqual(boxOf(unitsOf("wide"), 600), { width: 268, height: 128 });
  assert.deepEqual(boxOf(unitsOf("small"), 600), { width: 128, height: 128 });
  const large = boxOf(unitsOf("large"), 300);
  assert.ok(large.width <= 300 && large.width === large.height, JSON.stringify(large));
});

test("options stand side by side in columns where two fit, each in the shortest column; narrower, under each other, or cards to swipe on a touch screen", () => {
  assert.deepEqual(layoutOf(["square", "wide", "wide"], 600), { columns: [[0], [1, 2]] });
  assert.deepEqual(layoutOf(["wide", "wide", "small"], 900), { columns: [[0], [1], [2]] });
  assert.deepEqual(layoutOf(["square", "wide", "wide"], 420), { columns: [[0, 1, 2]] });
  assert.deepEqual(layoutOf(["square", "wide", "wide"], 360, true), { swipe: true });
});

test("the tools that look at a widget and think of ideas are said in plain words, in English and Dutch", () => {
  const tool = (t: string) => ({ kind: "tool call" as const, tool: t, engine: "assistant engine" as const });
  assert.equal(stepWords(tool("preview_widget"), names), "Looking at the widget it made");
  assert.equal(stepWords(tool("suggest_changes"), names), "Thinking of ideas for your widget");
  assert.equal(stepWords(tool("preview_widget"), names, "nl"), "Bekijkt de widget die hij maakte");
  assert.equal(stepWords(tool("suggest_changes"), names, "nl"), "Bedenkt ideeën voor je widget");
});

test("a turn the engine started after a widget was added never answers a question the message before it asked", () => {
  const message = (id: number, text: string, parts: Message["parts"], suggests: number | null = null): Message =>
    ({ id, run: 10 + id, text, suggests, sentAt: id, answer: null, outcome: { kind: "done" }, queuedAt: id, harnessAt: id, endedAt: id + 1, parts });
  const read: ConversationRead = {
    conversation: { id: 3, harness: "claude code", title: "Clients", startedAt: 0, lastAt: 1, messages: 2, running: null },
    messages: [
      message(1, "Show who waits on me.", [{ at: 1, part: { kind: "question", question: "Which clients?", choices: ["All", "Only Nordhaven"], recommended: true } }]),
      message(2, "The person said yes: the widget you proposed stands on their canvas now.", [{ at: 2, part: { kind: "text", text: "Added it." } }], 7),
    ],
  };
  const shown = shownMessages(read, { approvals: {}, proposals: [], queue: { running: [], waiting: [] } }, names);
  assert.equal(shown[1]!.answers, undefined);
  const asked = shown[0]!.lines[0]!;
  assert.equal(asked.kind === "question" && asked.answer, undefined);
});
