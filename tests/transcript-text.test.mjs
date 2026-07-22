import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { dirname, resolve, sep } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

import { normalizeTranscriptText } from "../src/lib/transcript-text.mjs";

test("joins hard-wrapped source lines without rewriting words", () => {
  const source = "you\n are  right, data is sensible. But I don't know, which kind of\ninformation about our company you have? we have small company from Czech\rRepublic.";

  assert.equal(
    normalizeTranscriptText(source),
    "you are right, data is sensible. But I don't know, which kind of information about our company you have? we have small company from Czech Republic."
  );
});

test("normalizes CRLF, CR, tabs, repeated spaces, and safe punctuation spacing", () => {
  const source = "\r\n\tFirst\t line  , with spacing.\r\nSecond line\rThird line !  \r\n";

  assert.equal(
    normalizeTranscriptText(source),
    "First line, with spacing. Second line Third line!"
  );
});

test("preserves two or more line endings as semantic paragraph boundaries", () => {
  const source = "First line\ncontinues here.\n\n  Second paragraph\ncontinues too.\n \t\n\nThird paragraph.";

  assert.deepEqual(
    normalizeTranscriptText(source).split("\n\n"),
    [
      "First line continues here.",
      "Second paragraph continues too.",
      "Third paragraph."
    ]
  );
});

test("leaves URL tokens byte-for-byte intact while normalizing surrounding prose", () => {
  const url = "https://example.org/a,b?q=x%20y#section";
  const source = `Open  ${url} \n, then verify it.`;
  const normalized = normalizeTranscriptText(source);

  assert.equal(normalized, `Open ${url}, then verify it.`);
  assert.ok(normalized.includes(url));
});

test("keeps long hashes and empty input safe", () => {
  const hash = "A4d0916bCC2eC736A1F6f8d2F04288c88a27E8aBe659b1eD90f7A17c01D9bE11";

  assert.equal(normalizeTranscriptText(`Hash:\n${hash}`), `Hash: ${hash}`);
  assert.equal(normalizeTranscriptText(" \t\r\n "), "");
});

test("preserves every non-whitespace character and URL token in the indexed corpus", async () => {
  const projectRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
  const rawIndex = await readFile(resolve(projectRoot, "chat_index.json"), "utf8");
  const index = JSON.parse(rawIndex);
  let checkedMessages = 0;

  for (const [actor, group] of Object.entries(index.groups)) {
    for (const chat of group.chats) {
      const sourcePath = resolve(projectRoot, actor, chat.filename);
      assert.ok(
        sourcePath.startsWith(projectRoot + sep),
        `Unsafe test fixture path: ${actor}/${chat.filename}`
      );

      const conversation = JSON.parse(await readFile(sourcePath, "utf8"));
      for (const [position, message] of conversation.messages.entries()) {
        if (typeof message?.content !== "string" || message.content.trim().length === 0) continue;

        const normalized = normalizeTranscriptText(message.content);
        const sourceCharacters = message.content.replace(/\s/gu, "");
        const renderedCharacters = normalized.replace(/\s/gu, "");
        const location = `${actor}/${chat.filename}#message-${position + 1}`;

        assert.equal(renderedCharacters, sourceCharacters, location);
        for (const url of message.content.match(/\b[a-z][a-z0-9+.-]*:\/\/[^\s]+/giu) ?? []) {
          assert.ok(normalized.includes(url), `${location}: URL token changed`);
        }
        checkedMessages += 1;
      }
    }
  }

  assert.ok(checkedMessages > 0, "No source messages were checked");
});
