import assert from "node:assert/strict";
import test from "node:test";

import { extractPlaceholders, renderTemplate } from "../messaging/template";

test("renderTemplate substitutes placeholders and handles missing values cleanly", () => {
  const tpl = "Hello {{name}}, user={{ username }}, missing={{none}}.";
  const out = renderTemplate(tpl, {
    name: "Priya",
    username: "priya.rn",
    none: undefined,
  });
  assert.equal(out, "Hello Priya, user=priya.rn, missing=.");
});

test("extractPlaceholders returns unique placeholder keys", () => {
  const keys = extractPlaceholders(
    "Hi {{name}}, reset at {{ reset_url }} for {{name}} ({{expires_minutes}}m)",
  );
  assert.deepEqual(keys, ["name", "reset_url", "expires_minutes"]);
});
