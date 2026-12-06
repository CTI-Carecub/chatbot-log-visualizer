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

describe("task 3: router", () => {
  const v = loadViewer();
  const decision = (name) => v.findEvent(sample(name), "router_decision");
  it("shows product_line, change_coverage and coverage codes; hides null slots", () => {
    const html = v.routerDecisionHtml(decision("web-stages"));
    assert.match(html, /<b>product_line<\/b> employee/);
    assert.match(html, /<b>change_coverage<\/b> true/);
    assert.match(html, /<b>coverage<\/b> IPD, OPD/);
    assert.ok(!html.includes("headcount_min"));
    assert.ok(!html.includes("property filters"));
  });
  it("shows a property filters group only when a slot is set", () => {
    const d = {
      intent: "recommendation",
      filters: {},
      property_filters: { area_sqm: 80, flooded: null },
    };
    const html = v.routerDecisionHtml(d);
    assert.match(html, /property filters/);
    assert.match(html, /<b>area_sqm<\/b> 80/);
    assert.ok(!html.includes("flooded"));
  });
  it("old decisions without the new fields still render", () => {
    assert.doesNotThrow(() => v.routerDecisionHtml(decision("old-row")));
    assert.doesNotThrow(() => v.routerDecisionHtml({}));
  });
  it("fallback banner uses the router_fallback event's model names", () => {
    const router = v.buildFlow(sample("web-stages")).find((n) => n.name === "router");
    const html = v.routerProviderFlow(router);
    assert.match(html, /model-primary-x/);
    assert.match(html, /model-fallback-y/);
    assert.ok(!html.includes("gemini-2.5-flash"));
  });
  it("old rows keep the guessed banner", () => {
    const router = v.buildFlow(sample("old-row")).find((n) => n.name === "router");
    assert.match(v.routerProviderFlow(router), /fallback/);
  });
});

describe("task 4: branches and stages", () => {
  const v = loadViewer();
  const stage = (name) => {
    const find = (nodes) => {
      for (const n of nodes) {
        if (n.type !== "stage") continue;
        if (n.name === name) return n;
        const hit = find(n.events);
        if (hit) return hit;
      }
      return null;
    };
    return find(v.buildFlow(sample("web-stages")));
  };
  it("branchInfo tones match the spec table", () => {
    const tone = (p) => v.branchInfo(p).tone;
    assert.equal(tone("products"), "ok");
    assert.equal(tone("property_products"), "ok");
    assert.equal(tone("get_quote"), "ok");
    for (const p of ["escalation_handoff", "escalation_soft", "products.near_miss", "products.none", "fallback"])
      assert.equal(tone(p), "warn", p);
    for (const p of ["products.backend_error", "failure_message"]) assert.equal(tone(p), "err", p);
    for (const p of ["out_of_scope_canned", "product_line_clarify", "clarify", "property_clarify", "coverage_change"])
      assert.equal(tone(p), "muted", p);
    assert.ok(v.branchInfo("clarify").tip);
    assert.deepEqual({ ...v.branchInfo("something_new") }, { tone: "muted", tip: null });
  });
  it("branchHtml shows the path badge and the other fields as chips", () => {
    const html = v.branchHtml({ path: "products.near_miss", plan_count: 2, has_context: true });
    assert.match(html, /class="badge warn[^"]*"[^>]*>products\.near_miss/);
    assert.match(html, /<b>plan_count<\/b> 2/);
    assert.ok(!html.includes("<b>path</b>"));
  });
  it("attrsHtml collapses objects and long arrays", () => {
    const html = v.attrsHtml({
      backend_payload: { goal: "x" },
      plan_ids: ["a", "b", "c", "d"],
      plan_count: 2,
    });
    assert.match(html, /<details[^>]*><summary>backend_payload<\/summary>/);
    assert.match(html, /<details[^>]*><summary>plan_ids<\/summary>/);
    assert.match(html, /<b>plan_count<\/b> 2/);
  });
  it("stage banners", () => {
    assert.match(v.stageBanner(stage("plan_focus.resolve")), /whole store/);
    assert.match(v.stageBanner(stage("expert_insight.fetch")), /expert notes added/);
    assert.match(v.stageBanner(stage("tool.occ_class")), /occupation class 2/);
    const products = v.stageBanner(stage("tool.products"));
    assert.match(products, /group_health/);
    assert.match(products, /2 plans/);
    assert.match(products, /retried 1×/);
    assert.equal(v.stageBanner(stage("main_answer")), null);
  });
  it("banner wording for the other outcomes", () => {
    const node = (name, attrs) => ({
      type: "stage",
      name,
      events: [{ type: "event", ev: { event: "span_attrs", data: attrs } }],
    });
    assert.match(v.stageBanner(node("plan_focus.resolve", { scoped_doc_count: 3 })), /scoped to 3 plan documents/);
    assert.match(v.stageBanner(node("expert_insight.fetch", { has_insight: false })), /no expert notes/);
    assert.match(v.stageBanner({ type: "stage", name: "tool.occ_class", events: [] }), /not resolved/);
    assert.match(
      v.stageBanner(node("tool.property.business_match", { business_match: "resolved", top_code: "BT-001", top_score: 0.91 })),
      /resolved.*BT-001.*0\.91/,
    );
    assert.match(
      v.stageBanner(node("tool.property", { plan_count: 0, reason: "backend_unavailable" })),
      /badge err[^>]*>[^<]*backend_unavailable/,
    );
  });
  it("a banner is one root element, so el() keeps all of it", () => {
    const html = v.stageBanner(stage("tool.products"));
    assert.match(html, /^<div class="chips"[^>]*>.*<\/div>$/s);
    assert.equal(html.match(/<div/g).length, 1);
  });
});

describe("task 5: LINE panel", () => {
  const v = loadViewer();
  it("flexHtml tolerates unknown and malformed nodes", () => {
    assert.match(v.flexHtml({ type: "video", url: "x" }), /video/);
    assert.doesNotThrow(() => v.flexHtml({ type: "box" }));
    assert.doesNotThrow(() => v.flexHtml({ type: "box", contents: "nope" }));
    assert.doesNotThrow(() => v.flexHtml(null));
    assert.doesNotThrow(() =>
      v.flexHtml({ type: "bubble", body: { type: "box", contents: [{ type: "button" }] } }),
    );
  });
  it("logged text is escaped in text and attributes", () => {
    const evil = `"><img src=x onerror=1>`;
    const html = v.lineMessageChatHtml(
      {
        type: "flex",
        altText: evil,
        contents: {
          type: "bubble",
          footer: {
            type: "box",
            contents: [{ type: "button", action: { type: "uri", label: evil, uri: evil } }],
          },
        },
        quickReply: { items: [{ action: { label: evil, text: evil } }] },
      },
    );
    assert.ok(!html.includes("<img"));
    assert.ok(!v.lineMessageChatHtml({ type: evil, text: evil }).includes("<img"));
  });
  it("messages: null draws an empty reply, not an error", () => {
    const ev = [{ event: "channel", data: { value: "line" } },
      { event: "line_reply", data: { status: "ok", messages: null } }];
    assert.match(v.chatTurnHtml(ev), /no messages/);
  });
  it("answer text", () => {
    assert.equal(
      v.finalAnswer(sample("line-quote"), null),
      "กดปุ่มด้านล่างเพื่อขอใบเสนอราคาได้เลยครับ",
    );
    assert.equal(v.finalAnswer(sample("line-cards"), null), "**เรามี 2 แผน**ครับ");
    assert.equal(v.lineAnswerText(sample("web-turn")), null);
  });
  it("line_reply is not a flow card", () => {
    assert.ok(
      !v.buildFlow(sample("line-cards")).some(
        (n) => n.type === "event" && n.ev.event === "line_reply",
      ),
    );
  });
});

// Values built inside the vm context have another realm's prototypes;
// round-trip them so strict deepEqual compares structure only.
const plain = (x) => JSON.parse(JSON.stringify(x));

describe("task 6: state before and after", () => {
  const v = loadViewer();
  const reply = (name) => v.lineReplyOf(sample(name));
  const row = (rows, group, key) => rows.find((r) => r.group === group && r.key === key);
  it("marks changed, new and same; hides unchanged nulls", () => {
    const r = reply("line-cards");
    const rows = v.diffState(r.metadata_in, r.metadata_out);
    assert.equal(row(rows, "filters", "budget_thb").change, "changed");
    assert.equal(row(rows, "filters", "budget_thb").before, "—");
    assert.equal(row(rows, "filters", "budget_thb").after, "1500");
    assert.equal(row(rows, "filters", "headcount").change, "same");
    assert.equal(row(rows, "filters", "coverage").after, "IPD");
    assert.equal(row(rows, "product_line", "product_line").after, "employee");
    assert.equal(row(rows, "filters", "insurer"), undefined);
    const plans = rows.filter((x) => x.group === "plans");
    assert.deepEqual(plain(plans.map((p) => [p.after, p.change])), [
      ["1 AXA Plan A ★ · riders: OPD", "new"],
      ["2 Chubb Plan B", "new"],
    ]);
  });
  it("marks a plan that left the table as removed", () => {
    const plan = { ordinal: "1", plan_id: "p", company: "AXA", name: "Plan A", active: false, riders: [] };
    const rows = v.diffState({ plans: [plan] }, { plans: [] });
    assert.deepEqual(
      plain(rows.filter((x) => x.group === "plans").map((p) => [p.before, p.after, p.change])),
      [["1 AXA Plan A", "—", "removed"]],
    );
  });
  it("output-only flags are not state rows", () => {
    const r = reply("line-cards");
    const keys = Array.from(v.diffState(r.metadata_in, r.metadata_out), (x) => x.key);
    for (const k of ["intent", "is_escalate", "is_get_quote"]) assert.ok(!keys.includes(k), k);
  });
  it("stateHtml: first turn, flags, null metadata", () => {
    assert.match(v.stateHtml(reply("line-failed")), /no state sent/);
    assert.match(v.stateHtml(reply("line-failed")), /class="badge warn"[^>]*>is_escalate/);
    assert.match(v.stateHtml(reply("line-quote")), /class="badge ok"[^>]*>is_get_quote/);
    assert.match(v.stateHtml(reply("line-cards")), /intent recommendation/);
    assert.match(v.stateHtml(reply("line-cards")), /class="chg">changed</);
    assert.doesNotThrow(() => v.stateHtml({ metadata_in: null, metadata_out: null }));
    assert.equal(v.stateHtml(null), "");
  });
  it("escalation and quote flags reach the summary tags", () => {
    assert.ok(v.summaryTags(sample("line-failed")).some((t) => t.text === "escalated" && t.cls === "warn"));
    assert.ok(v.summaryTags(sample("line-quote")).some((t) => t.text === "quote card sent" && t.cls === "ok"));
    assert.ok(!v.summaryTags(sample("line-cards")).some((t) => t.text === "escalated"));
  });
});

describe("task 7: request and build", () => {
  const v = loadViewer();
  it("highlightCarriers escapes text and marks carriers", () => {
    assert.equal(
      v.highlightCarriers("a <b> <!--carecub:plans 1|AXA-->"),
      'a &lt;b&gt; <mark class="carrier">&lt;!--carecub:plans 1|AXA--&gt;</mark>',
    );
    assert.equal(v.highlightCarriers(null), "");
  });
  it("request shows each message with its role, carriers marked, and session_id_sent", () => {
    const html = v.requestHtml(v.findEvent(sample("request-build"), "request"));
    assert.equal(html.match(/class="src">user</g).length, 2);
    assert.match(html, /class="src">assistant</);
    assert.match(html, /<mark class="carrier">/);
    assert.match(html, /<b>session_id_sent<\/b> true/);
    assert.doesNotThrow(() => v.requestHtml({ messages: null }));
    assert.doesNotThrow(() => v.requestHtml({ messages: [null, { role: "user", content: [{ x: 1 }] }] }));
  });
  it("build renders models as a collapsed block, not [object Object]", () => {
    const build = sample("request-build").find((e) => e.event === "build");
    const html = v.renderEventBody(build);
    assert.match(html, /<b>version<\/b> 0\.5\.0/);
    assert.match(html, /<summary>models<\/summary>/);
  });
});

describe("task 8: fetching", () => {
  const v = loadViewer();
  const SEL = "select=id,events,created_at,session_id";
  it("conversation query is unchanged", () => {
    assert.equal(v.convQuery("abc"), `id=eq.abc&${SEL}`);
  });
  it("session query loads the newest 50", () => {
    assert.equal(v.sessionQuery("s 1"), `session_id=eq.s%201&${SEL}&order=created_at.desc&limit=50`);
  });
  it("older page uses lte on an encoded timestamp", () => {
    assert.equal(
      v.sessionQuery("s", "2026-12-03T09:10:05.789828+00:00"),
      `session_id=eq.s&${SEL}&order=created_at.desc&limit=50&created_at=lte.2026-12-03T09%3A10%3A05.789828%2B00%3A00`,
    );
  });
  it("mergeOlder prepends oldest-first and drops rows already loaded", () => {
    const loaded = [{ id: "c", created_at: "t2" }, { id: "d", created_at: "t3" }];
    const page = [{ id: "c", created_at: "t2" }, { id: "b", created_at: "t2" }, { id: "a", created_at: "t1" }];
    const out = v.mergeOlder(loaded, page);
    assert.deepEqual(Array.from(out.rows, (r) => r.id), ["a", "b", "c", "d"]);
    assert.equal(out.added, 2);
  });
  it("hasOlder is true only for a full page", () => {
    assert.equal(v.hasOlder(50), true);
    assert.equal(v.hasOlder(49), false);
    assert.equal(v.hasOlder(0), false);
  });
});

describe("final review fixes", () => {
  const v = loadViewer();
  it("lists of objects never render as [object Object]", () => {
    const attrs = v.attrsHtml({ items: [{ a: 1 }], ids: ["x", "y"] });
    assert.ok(!attrs.includes("[object Object]"));
    assert.match(attrs, /<summary>items<\/summary>/);
    assert.match(attrs, /<b>ids<\/b> x, y/);
    const decision = v.routerDecisionHtml({ intent: "x", filters: { odd: [{ a: 1 }] } });
    assert.ok(!decision.includes("[object Object]"));
    const rows = v.diffState({ filters: { odd: [{ a: 1 }] } }, { filters: { odd: [{ a: 2 }] } });
    assert.ok(!rows.some((r) => r.before.includes("[object Object]") || r.after.includes("[object Object]")));
  });
  it("malformed plans in the state never throw or print undefined", () => {
    let rows;
    assert.doesNotThrow(() => {
      rows = v.diffState({ plans: [null, "x"] }, { plans: [null, {}, { plan_id: "p", company: "AXA" }] });
    });
    assert.ok(!rows.some((r) => /undefined/.test(r.before + r.after)));
    assert.doesNotThrow(() => v.stateHtml({ metadata_in: { plans: "nope" }, metadata_out: { plans: [null] } }));
  });
});

describe("redesign 1: shell", () => {
  const v = loadViewer();
  it("fetchQuery picks the query by kind", () => {
    assert.equal(v.fetchQuery("conversation", "abc"), v.convQuery("abc"));
    assert.equal(v.fetchQuery("session", "abc"), v.sessionQuery("abc"));
  });
  it("formats durations", () => {
    assert.equal(v.fmtMs(400), "400 ms");
    assert.equal(v.fmtMs(2010), "2.0 s");
    assert.equal(v.fmtMs(undefined), "—");
    assert.equal(v.fmtMsLong(2010), "2,010 ms");
    assert.equal(v.fmtMsLong(null), "—");
  });
});

describe("redesign 2: turn facts", () => {
  const v = loadViewer();
  const cards = sample("line-cards");
  const web = sample("web-turn");
  const failed = [{ t_ms: 5, event: "line_reply", data: { status: "failed", error_type: "PartialAnswer", messages: [] } }];

  it("turnStatus follows the status table", () => {
    assert.deepEqual({ ...v.turnStatus(cards) }, { tone: "ok", reason: null });
    assert.deepEqual({ ...v.turnStatus(failed) }, { tone: "err", reason: "apology sent · PartialAnswer" });
    assert.deepEqual({ ...v.turnStatus([{ event: "error", data: { message: "boom" } }]) }, { tone: "err", reason: "boom" });
    assert.deepEqual({ ...v.turnStatus([{ event: "branch", data: { path: "products.backend_error" } }]) }, { tone: "err", reason: "products.backend_error" });
    assert.deepEqual({ ...v.turnStatus([{ event: "branch", data: { path: "products.near_miss" } }]) }, { tone: "warn", reason: "products.near_miss" });
    assert.deepEqual({ ...v.turnStatus([{ event: "retry" }, { event: "retry" }]) }, { tone: "warn", reason: "retried 2×" });
    assert.deepEqual({ ...v.turnStatus([{ event: "router_decision", data: { reason: "fail-open: timeout" } }]) }, { tone: "warn", reason: "router failed open" });
    assert.deepEqual({ ...v.turnStatus([]) }, { tone: "ok", reason: null });
  });
  it("turnHeadline joins the parts that exist", () => {
    assert.equal(v.turnHeadline(cards), "recommendation → products → 2 plans → answered");
    assert.equal(v.turnHeadline(web), "general_question → answered");
    assert.equal(v.turnHeadline(failed), "apology sent");
    assert.equal(v.turnHeadline([]), "no answer");
  });
  it("latency, usage and stats", () => {
    assert.equal(v.turnLatency(cards), 2010);
    assert.equal(v.turnLatency([]), 0);
    assert.deepEqual({ ...v.usageTotals(web) }, { in: 2100, cache: 0, out: 70 });
    const html = v.statsHtml(cards);
    assert.ok(html.includes("2,010 ms") && html.includes("1,300 ms"));
    assert.ok(v.statsHtml(web).includes("2,100 / 0 / 70"));
  });
  it("turnMarkerHtml shows intent, latency and state", () => {
    const m = v.turnMarkerHtml(cards, 0, null, true);
    assert.ok(m.includes('data-turn="0"') && m.includes("selected"));
    assert.ok(m.includes("Turn 1") && m.includes("recommendation") && m.includes("2.0 s"));
    const f = v.turnMarkerHtml(failed, 2, null, false);
    assert.ok(f.includes("err") && f.includes("apology sent · PartialAnswer"));
    assert.ok(!f.includes("selected"));
  });
  it("pasted and empty turns never print undefined", () => {
    for (const ev of [cards, web, failed, []])
      assert.ok(!v.turnMarkerHtml(ev, 0, undefined, false).includes("undefined"));
    assert.ok(v.turnMarkerHtml(cards, 0, "2026-12-06T07:02:11Z", false).length >
      v.turnMarkerHtml(cards, 0, null, false).length, "created_at adds the time");
  });
});

describe("redesign 3: one turn as chat and code", () => {
  const v = loadViewer();
  const cards = sample("line-cards");
  const web = sample("web-turn");

  it("mdHtml draws the subset and escapes first", () => {
    assert.equal(v.mdHtml("**a** <b>"), "<p><strong>a</strong> &lt;b&gt;</p>");
    assert.equal(v.mdHtml("a\nb\n\nc"), "<p>a<br>b</p><p>c</p>");
    assert.equal(v.mdHtml("- x\n- y"), "<ul><li>x</li><li>y</li></ul>");
    assert.equal(v.mdHtml("1. x\n2. y"), "<ol><li>x</li><li>y</li></ol>");
    assert.equal(v.mdHtml("## T"), "<p><strong>T</strong></p>");
    assert.equal(v.mdHtml("[t](javascript:alert(1))"), "<p>[t](javascript:alert(1))</p>");
    assert.equal(v.mdHtml(null), "");
  });
  it("a LINE turn is drawn in send order", () => {
    const h = v.chatTurnHtml(cards);
    assert.ok(h.startsWith('<div class="chat line"'));
    const user = h.indexOf("พนักงาน 20 คน"), text = h.indexOf("เรามี 2 แผนครับ"), card = h.indexOf("Plan A"), quick = h.indexOf("ตามที่แนะนำ");
    assert.ok(user >= 0 && user < text && text < card && card < quick);
    assert.ok(h.includes("message: ต้องการความคุ้มครอง: ผู้ป่วยใน (IPD)"));
    assert.ok(h.includes("uri: https://example.test/th/quote?t=REDACTED"));
    assert.ok(!h.includes("<a "));
    assert.ok(!h.includes("**"), "the LINE text is shown, not the Markdown answer");
  });
  it("a web turn is drawn as a plain chat", () => {
    const h = v.chatTurnHtml(web);
    assert.ok(h.startsWith('<div class="chat web"'));
    assert.ok(h.includes('<div class="bubble user">OPD คืออะไร</div>'));
    assert.ok(h.includes("<p>OPD คือผู้ป่วยนอกครับ</p>"));
  });
  it("failed and unlogged LINE replies say so", () => {
    const failed = [{ event: "channel", data: { value: "line" } },
      { event: "line_reply", data: { status: "failed", error_type: "EmptyTurn", messages: [{ type: "text", text: "sorry" }] } }];
    const h = v.chatTurnHtml(failed);
    assert.ok(h.includes("failed") && h.includes("apology sent, answer withheld") && h.includes("EmptyTurn"));
    const none = v.chatTurnHtml(sample("line-no-reply"));
    assert.ok(none.includes("LINE reply not logged for this turn"));
    assert.ok(none.includes("Answer before LINE rendering"));
  });
  it("markup in logged text stays text", () => {
    const evil = '<img src=x onerror=alert(1)>';
    const turn = [{ event: "channel", data: { value: "line" } },
      { event: "input", stage: "router", data: { value: { messages: [{ role: "user", parts: [{ text: evil }] }] } } },
      { event: "line_reply", data: { status: "ok", messages: [{ type: "text", text: evil,
        quickReply: { items: [{ action: { label: evil, text: evil } }] } },
        { type: "flex", altText: "x", contents: { type: "bubble", footer: { type: "box", contents: [
          { type: "button", action: { type: "uri", label: evil, uri: 'https://e.test/"><script>' } }] } } }] } }];
    const h = v.chatTurnHtml(turn);
    assert.ok(!h.includes("<img") && !h.includes("<script") && !h.includes("<a "));
    assert.ok(!v.chatTurnHtml([{ event: "output", data: { value: evil } }]).includes("<img"));
  });
  it("codeTurnText gives the logged form", () => {
    assert.equal(v.codeTurnText(cards), JSON.stringify(v.lineReplyOf(cards), null, 2));
    assert.equal(v.codeTurnText(web), "OPD คือผู้ป่วยนอกครับ");
    assert.equal(v.codeTurnText([]), "—");
  });
  it("an empty turn draws without throwing", () => {
    assert.ok(v.chatTurnHtml([]).startsWith('<div class="chat web"'));
  });
});

describe("redesign 4: conversation column", () => {
  const v = loadViewer();
  const cards = sample("line-cards");
  const web = sample("web-turn");
  const old = sample("old-row");

  it("names the first tab by channel", () => {
    assert.equal(v.chatTabLabel([web, cards]), "LINE");
    assert.equal(v.chatTabLabel([web, old]), "Chat");
    assert.equal(v.chatTabLabel([]), "Chat");
  });
  it("draws every turn in order and marks the selected one", () => {
    const h = v.transcriptHtml([cards, web], [], 1, "chat");
    assert.equal(h.match(/<section class="turn/g).length, 2);
    assert.ok(h.indexOf('data-turn="0"') < h.indexOf('data-turn="1"'));
    assert.equal(h.match(/class="turn active"/g).length, 1);
    assert.ok(h.indexOf('class="turn active"') > h.indexOf("Plan A"));
  });
  it("a mixed session draws each turn by its own channel", () => {
    const h = v.transcriptHtml([cards, old, web], [], 0, "chat");
    assert.equal(h.match(/class="chat line/g).length, 1);
    assert.equal(h.match(/class="chat web/g).length, 2);
  });
  it("the code tab shows escaped logged text", () => {
    const h = v.transcriptHtml([cards, [{ event: "output", data: { value: "<b>x</b>" } }]], [], 0, "code");
    assert.ok(h.includes('<pre class="code">') && h.includes('"status": "ok"'));
    assert.ok(h.includes("&lt;b&gt;x&lt;/b&gt;") && !h.includes("<b>x</b>"));
    assert.ok(!h.includes('class="chat '));
  });
  it("no turns gives an empty string", () => {
    assert.equal(v.transcriptHtml([], [], 0, "chat"), "");
  });
});

describe("redesign 5: inspector and pipeline", () => {
  const v = loadViewer();
  const cards = sample("line-cards");
  const rows = v.pipelineRows(cards);
  const by = (n) => rows.find((r) => r.name === n);

  it("lists the flow in order, then the LINE reply", () => {
    assert.deepEqual(Array.from(rows, (r) => r.name),
      ["router", "router_decision", "tool.products", "branch", "main_answer", "turn_end", "line_reply"]);
    assert.deepEqual(Array.from(rows, (r) => r.kind),
      ["generation", "decision", "span", "decision", "generation", "decision", "line"]);
    assert.equal(v.pipelineRows(sample("web-turn")).some((r) => r.name === "line_reply"), false);
  });
  it("writes each outcome in words", () => {
    assert.equal(by("router").outcome, "Intent: recommendation");
    assert.equal(by("router").meta, "generation · gemini-2.5-flash-lite");
    assert.equal(by("router_decision").outcome,
      "tools products · employee · headcount 20 · goal Health First · budget_thb 1500 · coverage IPD");
    assert.equal(by("tool.products").outcome, "group_health · 2 plans");
    assert.equal(by("branch").outcome, "products: backend returned plans");
    assert.equal(by("main_answer").outcome, "Answered, first byte at 1,300 ms");
    assert.equal(by("turn_end").outcome, "emitted · intent:recommendation, tools:products");
    assert.equal(by("line_reply").outcome, "ok · 2 messages");
    assert.equal(by("line_reply").meta, "sent to LINE");
  });
  it("places bars as a share of the turn", () => {
    assert.ok(Math.abs(by("router").width - (400 / 2010) * 100) < 0.01);
    assert.ok(Math.abs(by("main_answer").left - (903 / 2010) * 100) < 0.01);
    assert.equal(by("branch").width, 0);
    assert.equal(by("branch").duration_ms, null);
    for (const r of rows) assert.ok(r.left >= 0 && r.left + r.width <= 100.0001);
  });
  it("opens decisions and errors only", () => {
    assert.equal(by("router_decision").open, true);
    assert.equal(by("router").open, false);
    const req = v.pipelineRows(sample("request-build")).find((r) => r.name === "request");
    assert.equal(req.open, false);
    const err = v.pipelineRows([{ t_ms: 3, event: "error", data: { message: "boom" } }])[0];
    assert.deepEqual([err.kind, err.outcome, err.open], ["error", "boom", true]);
  });
  it("survives a turn with no time and a stage that never ended", () => {
    // buildFlow nests what follows an unclosed stage inside it, so the two
    // cases are separate turns.
    const odd = [
      ...v.pipelineRows([{ event: "stage_start", data: { name: "main_answer", kind: "generation" } }]),
      ...v.pipelineRows([{ event: "branch", data: { path: "made_up" } }]),
    ];
    assert.equal(odd.length, 2);
    for (const r of odd) {
      assert.ok(Number.isFinite(r.left) && Number.isFinite(r.width));
      assert.equal(r.width, 0);
    }
    assert.equal(odd[0].outcome, "No output");
    assert.equal(odd[1].outcome, "made_up");
    const html = odd.map((r, i) => v.pipelineRowHtml(r, i)).join("");
    assert.ok(!/NaN|Infinity|undefined/.test(html));
  });
  it("row html carries the bar and never a link", () => {
    const h = v.pipelineRowHtml(by("router"), 0);
    assert.ok(h.includes('data-step="0"') && h.includes('aria-expanded="false"'));
    assert.ok(h.includes("400 ms") && h.includes("Intent: recommendation"));
    assert.ok(v.pipelineRowHtml(by("branch"), 3).includes("@902"));
    assert.ok(!h.includes("<a "));
  });
  it("the head shows ids only when known", () => {
    const h = v.inspectorHeadHtml(cards, undefined, "c-1", "s-1");
    assert.ok(h.includes('data-kind="conversation"') && h.includes('data-value="c-1"'));
    assert.ok(h.includes("recommendation → products → 2 plans → answered"));
    const pasted = v.inspectorHeadHtml(cards, undefined, undefined, undefined);
    assert.ok(!pasted.includes("refill") && !pasted.includes("undefined"));
  });
  it("stageOutcome still returns its badge", () => {
    const node = v.buildFlow(cards).find((n) => n.name === "tool.products");
    assert.deepEqual({ ...v.stageOutcomeInfo(node) }, { tone: "ok", text: "group_health · 2 plans" });
    assert.ok(v.stageOutcome(node).includes("group_health · 2 plans"));
  });
});

describe("redesign 6: state change panel", () => {
  const v = loadViewer();
  const reply = v.lineReplyOf(sample("line-cards"));

  it("puts changed rows first and keeps their order", () => {
    const rows = v.sortStateRows(v.diffState(reply.metadata_in, reply.metadata_out));
    const firstSame = rows.findIndex((r) => r.change === "same");
    assert.ok(firstSame > 0);
    assert.ok(rows.slice(firstSame).every((r) => r.change === "same"));
    assert.deepEqual(Array.from(rows.slice(0, firstSame), (r) => r.change), ["changed", "new", "new"]);
    assert.equal(rows[0].key, "budget_thb");
  });
  it("labels each kind of change in words", () => {
    const h = v.stateHtml(reply);
    assert.ok(h.includes("LINE state: what this turn changed"));
    assert.ok(h.indexOf("budget_thb") < h.indexOf("headcount"));
    assert.ok(h.includes("changed") && h.includes("new"));
    assert.ok(h.includes('class="same"'));
    assert.ok(h.includes("intent recommendation"));
  });
  it("handles a first turn and no reply", () => {
    assert.ok(v.stateHtml({ metadata_in: null, metadata_out: {} }).includes("no state sent"));
    assert.equal(v.stateHtml(null), "");
  });
});

describe("redesign: fixes from the browser check", () => {
  const v = loadViewer();
  const failed = sample("line-failed");

  it("headline does not repeat the intent as the branch, and counts one plan", () => {
    assert.equal(v.turnHeadline(sample("line-quote")), "get_quote → 1 plan → answered");
  });
  it("a stage that logged an error says so", () => {
    const msg = failed.find((e) => e.event === "error").data.message;
    const row = v.pipelineRows(failed).find((r) => r.name === "main_answer");
    assert.equal(row.outcome, `Error: ${msg}`);
  });
  it("one message is singular", () => {
    const row = v.pipelineRows(failed).find((r) => r.name === "line_reply");
    assert.equal(row.outcome, "failed · PartialAnswer · 1 message");
  });
  it("a tick at the very end stays inside the track", () => {
    const rows = v.pipelineRows(sample("line-cards"));
    assert.ok(v.pipelineRowHtml(rows[rows.length - 1], 6).includes("calc(100% - 3px)"));
  });
  it("a reply with no state rows shows a note, not an empty table", () => {
    const h = v.stateHtml(v.lineReplyOf(failed));
    assert.ok(h.includes("no state to compare") && !h.includes("<table"));
  });
});

describe("redesign: final review fixes", () => {
  const v = loadViewer();
  const web = sample("web-turn");

  it("cleanEvents drops entries that are not event objects", () => {
    assert.equal(v.cleanEvents([null, { event: "x" }, 3, "s"]).length, 1);
    assert.equal(v.cleanEvents(null).length, 0);
  });
  it("null messages and parts in a logged input do not throw", () => {
    const turn = [{ event: "input", stage: "router", data: { value: { messages: [null, { role: "user", parts: [null, { text: "hi" }] }] } } }];
    assert.equal(v.latestPrompt(turn), "hi");
    assert.doesNotThrow(() => v.chatTurnHtml(turn, turn));
    assert.doesNotThrow(() => v.renderEventBody(turn[0]));
  });
  it("one turn that cannot be drawn does not blank the others", () => {
    const h = v.transcriptHtml([[null], web], [], 1, "chat");
    assert.ok(h.includes("could not draw this turn"));
    assert.ok(h.includes("OPD คืออะไร"));
    assert.equal(h.match(/<section class="turn/g).length, 2);
  });
  it("retrieval detail escapes its numbers", () => {
    const h = v.renderEventBody({ event: "retrieval", data: { num_chunks: "<img src=x>", coverage: "x" } });
    assert.ok(!h.includes("<img") && !h.includes("NaN"));
  });
});
