import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { backTarget, visit, withoutMessage, type Arrival } from "../back-rules";

const walk = (...steps: Array<string | [string, Arrival]>) =>
  steps.reduce<string[]>((pages, s) => (typeof s === "string" ? visit(pages, s, "link") : visit(pages, s[0], s[1])), []);

describe("the back arrow", () => {
  it("goes to the page before, from another module too", () => {
    const pages = walk("/fees", "/academics/offerings");
    assert.equal(backTarget(pages, "/academics/offerings", "/academics"), "/fees");
  });
  it("goes one level up when nothing was visited before", () => {
    assert.equal(backTarget(walk("/academics/offerings"), "/academics/offerings", "/academics"), "/academics");
    assert.equal(backTarget([], "/academics/offerings", "/academics"), "/academics");
  });
  it("doesn't count tabs and filters, and comes back to the last one", () => {
    const pages = walk("/academics", "/staff?tab=1", "/staff?tab=2", "/staff/5");
    assert.deepEqual(pages, ["/academics", "/staff?tab=2", "/staff/5"]);
    assert.equal(backTarget(pages, "/staff/5", "/staff"), "/staff?tab=2");
  });
  it("keeps going back, never to and fro", () => {
    let pages = walk("/a", "/b", "/c");
    pages = visit(pages, "/b", "arrow");
    assert.deepEqual(pages, ["/a", "/b"]);
    assert.equal(backTarget(pages, "/b", "/up"), "/a");
    pages = visit(pages, "/a", "arrow");
    assert.equal(backTarget(pages, "/a", "/up"), "/up");
  });
  it("remembers a page opened again by a link", () => {
    assert.equal(backTarget(walk("/a", "/b", "/a"), "/a", "/up"), "/b");
  });
  it("doesn't go back to a form that was saved", () => {
    const toList = walk("/home", "/list", "/list/new", "/list?notice=Saved.");
    assert.deepEqual(toList, ["/home", "/list"]);
    const toNew = walk("/list", "/list/new", "/list/7?notice=Saved.");
    assert.equal(backTarget(toNew, "/list/7", "/up"), "/list");
  });
  it("follows the browser's own back and forward", () => {
    const back = walk("/a", "/b", "/c", ["/a", "browser"]);
    assert.deepEqual(back, ["/a"]);
    assert.deepEqual(visit(back, "/b", "browser"), ["/a", "/b"]);
  });
  it("goes to step 1 of the same page", () => {
    const pages = walk("/clinical", "/rotations/new", "/rotations/new?batchId=3");
    assert.equal(backTarget(pages, "/rotations/new?batchId=3", "/rotations/new"), "/rotations/new");
  });
  it("only opens pages of the app", () => {
    assert.equal(backTarget(["//evil.example", "/b"], "/b", "/up"), "/up");
    assert.equal(backTarget(["javascript:alert(1)", "/b"], "/b", "/up"), "/up");
  });
  it("drops messages from an address", () => {
    assert.equal(withoutMessage("/a?x=1&notice=Saved."), "/a?x=1");
    assert.equal(withoutMessage("/a?error=No"), "/a");
  });
});
