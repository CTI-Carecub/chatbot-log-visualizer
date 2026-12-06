import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { loadViewer, sample } from "./load-viewer.mjs";

describe("task 1: harness and safety", () => {
  const v = loadViewer();
  it("loads the script and builds a flow from a sample", () => {
    const flow = v.buildFlow(sample("web-turn"));
    assert.ok(flow.some((n) => n.type === "stage" && n.name === "router"));
  });
  it("escAttr escapes quotes as well as markup", () => {
    assert.equal(
      v.escAttr(`"><img src=x onerror=1>'`),
      "&quot;&gt;&lt;img src=x onerror=1&gt;&#39;",
    );
    assert.equal(v.escAttr(null), "");
  });
  it("findEvent returns data, {} for a bare event, null when absent", () => {
    assert.equal(
      v.findEvent([{ event: "channel", data: { value: "line" } }], "channel").value,
      "line",
    );
    assert.deepEqual({ ...v.findEvent([{ event: "first_chunk" }], "first_chunk") }, {});
    assert.equal(v.findEvent([], "channel"), null);
  });
  it("malformed events never throw", () => {
    const bad = [{ event: "stage_end" }, { event: "usage" }, { event: "stage_start" }, {}];
    assert.doesNotThrow(() => v.buildFlow(bad));
    assert.doesNotThrow(() => v.buildFlow([]));
    for (const ev of bad) assert.doesNotThrow(() => v.renderEventBody(ev));
  });
});
