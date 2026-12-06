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

describe("task 2: channel, variant, build", () => {
  const v = loadViewer();
  it("channelOf reads the channel event", () => {
    assert.equal(v.channelOf(sample("line-no-reply")), "line");
    assert.equal(v.channelOf(sample("web-turn")), "web");
    assert.equal(v.channelOf(sample("old-row")), null);
  });
  it("turn label: Turn n, LINE badge, intent, event count", () => {
    const ev = sample("line-no-reply");
    const html = v.turnLabel(ev, 0);
    assert.match(
      html,
      /^Turn 1 · <span class="badge line">LINE<\/span> · general_question · \d+ events$/,
    );
    assert.ok(!v.turnLabel(sample("web-turn"), 2).includes("LINE"));
    assert.match(v.turnLabel(sample("web-turn"), 2), /^Turn 3 · general_question · /);
  });
  it("summary tags: channel, prompt, build, then turn_end tags", () => {
    const tags = Array.from(v.summaryTags(sample("request-build")), (t) => t.text);
    assert.deepEqual(tags, ["web", "prompt: th", "v0.5.0 · abcdef1", "intent:general_question"]);
    assert.equal(v.summaryTags(sample("line-no-reply"))[0].cls, "line");
    assert.deepEqual(
      Array.from(v.summaryTags(sample("old-row")), (t) => t.text),
      ["intent:recommendation"],
    );
  });
  it("channel and variant are not flow cards", () => {
    const flow = v.buildFlow(sample("web-turn"));
    assert.ok(
      !flow.some((n) => n.type === "event" && ["channel", "variant"].includes(n.ev.event)),
    );
  });
});
