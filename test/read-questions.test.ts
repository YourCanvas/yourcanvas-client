import assert from "node:assert/strict";
import { test } from "node:test";
import { outsideOrg, shownQuestion } from "../src/page/sources/read-questions.ts";

const DRIVE = "This agent wants to read **\"KVK & belangrijke gegevens\"** from an external user (**pat@other.example**). Do you want to allow this?";

test("Google Workspace's question about a file from outside the organization gets the organization's words; any other server's its own", () => {
  assert.equal(outsideOrg(DRIVE), true);
  assert.equal(outsideOrg("Do you want to allow this read?"), false);
  assert.equal(outsideOrg(undefined), false);
});

test("a server's question is shown without its Markdown emphasis", () => {
  assert.equal(shownQuestion(DRIVE), "This agent wants to read \"KVK & belangrijke gegevens\" from an external user (pat@other.example). Do you want to allow this?");
});
