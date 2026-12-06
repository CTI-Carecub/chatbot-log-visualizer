# Viewer: LINE Channel and Develop-Branch Events Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make `index.html` show every event the chatbot's `develop` branch logs, including the LINE reply and state, and load long sessions in pages.

**Architecture:** All logic stays in the one `<script>` block of `index.html`. Each new display is a pure function that takes event data and returns an HTML string or plain data, so it can be tested without a browser; the existing DOM-building functions call them. Tests load the script into a Node `vm` context with a stub `document` and read synthetic fixtures from `samples/`.

**Tech Stack:** Plain HTML, CSS and JavaScript (no build, no dependencies). Tests: Node 24 built-in runner (`node --test`), `node:vm`, `node:assert/strict`.

**Spec:** `docs/superpowers/specs/2026-12-06-line-channel-log-display-design.md` (Part B). Part A has its own plan, `docs/superpowers/plans/2026-12-06-chatbot-line-reply-log.md`; this plan does not wait for it.

## Global Constraints

- The viewer stays one static `index.html`. No framework, bundler, npm package or external script.
- Work on a branch named `feat/line-and-develop-events`, not on `main`.
- Rows written before these changes must render as they do today. A missing field or an unknown event never throws; unknown events keep the raw JSON fallback.
- Logged text placed in HTML text uses `esc()`. Logged text placed in an attribute uses `escAttr()` (Task 1). Logged URLs are never rendered as `<a>` links.
- `samples/` holds synthetic data only. No real customer text, ids or tokens. Quote URLs in samples use `https://example.test/` and `t=REDACTED`.
- Colours come from the existing CSS variables (`--ok`, `--warn`, `--err`, `--muted`, `--accent`). LINE green is `#06c755`, added as `--line-green`.
- Exact copy fixed by the spec: `LINE reply not logged for this turn`, `Answer before LINE rendering`, `apology sent, answer withheld`, `no state sent`, `whole store`, `expert notes added`, `no expert notes`, `not resolved`, `Load 50 older`.
- Do not stage `.gitignore`, `.ignore` or `graft/`; they are the owner's local files.

## Review Focus

Inputs the spec implies but does not spell out, most likely first. Each has a test in the task named.

1. A Flex message with an unknown node type, a node with no `contents`, or `contents` that is not an array: the card still renders and shows the unknown type's name (Task 5).
2. Logged text containing HTML or quotes (a button label `"><img src=x onerror=1>`): it appears as text, never as markup or a broken attribute (Tasks 1 and 5).
3. A `line_reply` with `messages: null`, `metadata_in: null` or `metadata_out: null`: the panel and state view render with their empty wording (Tasks 5 and 6).
4. A session page boundary where two turns share the same `created_at`: no turn is skipped or shown twice when older turns are loaded (Task 8).
5. A turn whose events are malformed: an event with no `data`, a `stage_end` with no open stage, an empty array: nothing throws (Task 1).

## File Structure

| File | Responsibility |
|---|---|
| `index.html` | The viewer. Modified in every task. |
| `tests/load-viewer.mjs` | Loads the script from `index.html` into a `vm` context with a stub DOM. Created in Task 1. |
| `tests/viewer.test.mjs` | All tests, grouped with `describe` per task. |
| `samples/*.json` | One synthetic events array per case; fixtures for tests and for pasting into the viewer by hand. |
| `README.md` | How to use the viewer, the samples and the tests (Task 9). |

Run all tests with `node --test tests/viewer.test.mjs`.

---

### Task 1: Test harness, attribute escaping, malformed-event safety

**Files:**
- Create: `tests/load-viewer.mjs`, `tests/viewer.test.mjs`, `samples/web-turn.json`
- Modify: `index.html` (`esc` area near line 592; `buildFlow` near line 563)

**Interfaces:**
- Produces: `loadViewer(): object` (the `vm` context; every top-level `function` in the script is a property of it). `sample(name: string): object[]` reads `samples/<name>.json`. `escAttr(s: any): string`. `findEvent(events: object[], name: string): object | null` returns the first matching event's `data` (or `{}` when the event has no data), `null` when absent.

- [ ] **Step 1: Write `tests/load-viewer.mjs`**

Exports `loadViewer()` and `sample(name)`. `loadViewer` reads `index.html`, takes the text between `<script>` and `</script>`, and runs it with `vm.runInContext` in a context whose `document` is a stub: `getElementById` and `querySelector` return an object with `addEventListener`, `classList` (`toggle`, `add`, `remove`), `style`, `value`, `innerHTML`, `appendChild`, `querySelector` (returns itself), `querySelectorAll` (returns `[]`); `document.querySelectorAll` returns `[]`; `document.addEventListener` is a no-op. Also provide `window: { innerWidth: 1000 }`.

- [ ] **Step 2: Create `samples/web-turn.json`**

One events array for a normal web turn, in log order: `variant` (`value: "th"`), `channel` (`value: "web"`), `stage_start` router (`kind: "generation"`, `model: "gemini-2.5-flash-lite"`), `input` (stage `router`, `value.messages` with one user message `OPD คืออะไร` in Gemini `parts` form), `model_parameters` (`response_mime_type`), `output`, `usage`, `stage_end`, `router_decision` (`intent: "general_question"`, `product_line: null`, `change_coverage: false`, all filters null), `stage_start`/`stage_end` `escalation_eval`, `stage_start` `main_answer`, `first_chunk`, `output` (`value: "OPD คือผู้ป่วยนอกครับ"`), `stage_end`, `turn_end` (`tags: ["intent:general_question"]`, `emitted: true`). Every event has `t_ms`, `stage`, `event`.

- [ ] **Step 3: Write the failing tests**

```js
describe("task 1: harness and safety", () => {
  const v = loadViewer();
  it("loads the script and builds a flow from a sample", () => {
    const flow = v.buildFlow(sample("web-turn"));
    assert.ok(flow.some((n) => n.type === "stage" && n.name === "router"));
  });
  it("escAttr escapes quotes as well as markup", () => {
    assert.equal(v.escAttr(`"><img src=x onerror=1>'`),
      "&quot;&gt;&lt;img src=x onerror=1&gt;&#39;");
    assert.equal(v.escAttr(null), "");
  });
  it("findEvent returns data, {} for a bare event, null when absent", () => {
    assert.equal(v.findEvent([{ event: "channel", data: { value: "line" } }], "channel").value, "line");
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
```

- [ ] **Step 4: Run to verify failure**

Run: `node --test tests/viewer.test.mjs`
Expected: FAIL, `v.escAttr is not a function`.

- [ ] **Step 5: Implement `escAttr` and `findEvent` in `index.html`; make `buildFlow` and `renderEventBody` tolerate the malformed inputs above**

- [ ] **Step 6: Run to verify pass**

Run: `node --test tests/viewer.test.mjs`
Expected: 4 tests pass.

- [ ] **Step 7: Commit**

```bash
git add index.html tests/ samples/web-turn.json
git commit -m "test: add node test harness, escAttr and malformed-event safety"
```

---

### Task 2: Channel, prompt language and build in the turn list and summary (spec B1, B8 tag)

**Files:**
- Create: `samples/line-no-reply.json`, `samples/old-row.json`, `samples/request-build.json`
- Modify: `index.html` (CSS badges; `buildFlow`; `renderSummary` near line 1041; `showTurns` near line 1117)
- Test: `tests/viewer.test.mjs`

**Interfaces:**
- Consumes: `findEvent`, `esc`.
- Produces: `channelOf(events): "line" | "web" | null`. `turnLabel(events, index, createdAt?): string` (HTML). `summaryTags(events): {text: string, cls: string}[]`. Task 6 appends to `summaryTags`; Task 8 passes `createdAt`.

- [ ] **Step 1: Create the samples**

- `line-no-reply.json`: `web-turn.json` with `channel.value` `"line"` and no `line_reply` event.
- `old-row.json`: no `variant`, no `channel`; a router stage with two `model_parameters` events that both have `response_mime_type`; a `filters_merged` event (`fresh: {headcount: null}`, `merged: {headcount: 20}`); `router_decision` with only `intent`, `escalate`, `tools`, `reason`, `filters` (no `product_line`).
- `request-build.json`: `web-turn.json` preceded by `request` (`messages`: a user message, then an assistant message whose content ends with `<!--carecub:plans 1|AXA|Plan A-->`, then a user message; `session_id_sent: true`) and `build` (`version: "0.5.0"`, `commit: "abcdef1234567890"`, `deployment: "dpl_test"`, `prompt_lang: "th"`, `models: {router: "m-r", router_fallback: "m-rf", main: "m-m", fallback: "m-f"}`).

- [ ] **Step 2: Write the failing tests**

```js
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
    assert.match(html, /^Turn 1 · <span class="badge line">LINE<\/span> · general_question · \d+ events$/);
    assert.ok(!v.turnLabel(sample("web-turn"), 2).includes("LINE"));
    assert.match(v.turnLabel(sample("web-turn"), 2), /^Turn 3 · general_question · /);
  });
  it("summary tags: channel, prompt, build, then turn_end tags", () => {
    const tags = v.summaryTags(sample("request-build")).map((t) => t.text);
    assert.deepEqual(tags, ["web", "prompt: th", "v0.5.0 · abcdef1", "intent:general_question"]);
    assert.equal(v.summaryTags(sample("line-no-reply"))[0].cls, "line");
    assert.deepEqual(v.summaryTags(sample("old-row")).map((t) => t.cls).filter((c) => c === "line"), []);
  });
  it("channel and variant are not flow cards", () => {
    const flow = v.buildFlow(sample("web-turn"));
    assert.ok(!flow.some((n) => n.type === "event" && ["channel", "variant"].includes(n.ev.event)));
  });
});
```

- [ ] **Step 3: Run to verify failure**

Run: `node --test tests/viewer.test.mjs`
Expected: FAIL, `v.channelOf is not a function`.

- [ ] **Step 4: Implement**

- `channelOf`, `turnLabel`, `summaryTags` as specified. `summaryTags` order: channel (`{text: "LINE", cls: "line"}` or `{text: "web", cls: ""}`), `prompt: <variant>`, build (`v<version> · <first 7 of commit>`, or `v<version>` when commit is null), the existing `⚡ <tier> tier` tags, then `turn_end` tags. Missing events add nothing.
- `buildFlow` skips events named `channel` and `variant`.
- `renderSummary` renders `summaryTags`; `showTurns` uses `turnLabel`.
- CSS: `--line-green: #06c755`; `.badge.line` and `.tag.line` use it (text colour and a translucent background, like `.badge.ok`).

- [ ] **Step 5: Run to verify pass**

Run: `node --test tests/viewer.test.mjs`
Expected: all pass.

- [ ] **Step 6: Commit**

```bash
git add index.html tests/viewer.test.mjs samples/
git commit -m "feat: show channel, prompt language and build in turn list and summary"
```

---

### Task 3: Router decision and router fallback (spec B4, B5)

**Files:**
- Create: `samples/web-stages.json`
- Modify: `index.html` (`router_decision` case near line 698; `routerProviderFlow` near line 800)
- Test: `tests/viewer.test.mjs`

**Interfaces:**
- Consumes: `chips`, `esc`, `explainReason`.
- Produces: `routerDecisionHtml(d: object): string`, called from the `router_decision` case. `routerProviderFlow(node)` keeps its signature. `samples/web-stages.json` is reused by Task 4.

- [ ] **Step 1: Create `samples/web-stages.json`**

A web product turn. Events, in order:
- `variant`, `channel` (`web`).
- Router stage containing `model_parameters` twice and `router_fallback` (`primary: "model-primary-x"`, `fallback: "model-fallback-y"`, `reason: "fail-open: timeout"`), then `output`.
- `router_decision`: `intent: "recommendation"`, `product_line: "employee"`, `change_coverage: true`, `filters: {headcount: 20, headcount_min: null, goal: "Health First", occ_class: null, occ_desc: "ร้านกาแฟ", insurer: null, budget_thb: 1500, budget_min_thb: null, coverage: ["IPD", "OPD"]}`, `property_filters` all null, `plan_refs: []`.
- Span `tool.occ_class` (`query: "ร้านกาแฟ"`) with `span_attrs {occ_class: "2"}`.
- Span `tool.products` with a `retry` event and `span_attrs {backend_payload: {goal: "Health First", emp: {from_: 20, to: 20}}, plan_count: 2, plan_ids: ["p1", "p2", "p3", "p4"], endpoint: "group_health"}`.
- `branch {path: "products.near_miss", plan_count: 2, has_context: true}`.
- Span `plan_focus.resolve` with `span_attrs {scoped_doc_count: 0}`.
- Span `expert_insight.fetch` with `span_attrs {has_insight: true, insight_plan_ids: ["p1"]}`.
- `main_answer` stage with `output`, then `turn_end`.

- [ ] **Step 2: Write the failing tests**

```js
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
    const d = { intent: "recommendation", filters: {}, property_filters: { area_sqm: 80, flooded: null } };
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
```

- [ ] **Step 3: Run to verify failure**

Run: `node --test tests/viewer.test.mjs`
Expected: FAIL, `v.routerDecisionHtml is not a function`.

- [ ] **Step 4: Implement**

- `routerDecisionHtml`: first chip row `intent`, `escalate`, `tools`, `plan_refs`, plus `product_line` when not null and `change_coverage` when true. Then `reason` (fail-open tooltip unchanged). Then `filters` with null values dropped and arrays joined with `", "`. Then, only when any `property_filters` value is non-null, a `<div class="src">property filters</div>` and its non-null chips.
- `routerProviderFlow`: when the stage contains a `router_fallback` event, build the two-badge banner from its `primary` and `fallback`, with `reason` in the primary badge's tooltip. Otherwise fall through to the existing two shapes unchanged.

- [ ] **Step 5: Run to verify pass**

Run: `node --test tests/viewer.test.mjs`
Expected: all pass.

- [ ] **Step 6: Commit**

```bash
git add index.html tests/viewer.test.mjs samples/web-stages.json
git commit -m "feat: show product line, coverage and logged router fallback"
```

---

### Task 4: Branch badges, stage banners, span attributes (spec B6, B7)

**Files:**
- Modify: `index.html` (`branch` and `span_attrs` cases; `backendRetryFlow` near line 851; `renderStage` near line 876)
- Test: `tests/viewer.test.mjs`

**Interfaces:**
- Consumes: `samples/web-stages.json`, `routerProviderFlow`.
- Produces: `branchInfo(path: string): {tone: "ok"|"warn"|"err"|"muted", tip: string|null}`. `branchHtml(d: object): string`. `attrsHtml(d: object): string`. `stageBanner(node): string | null`, which replaces the `routerProviderFlow(node) || backendRetryFlow(node)` call in `renderStage`.

- [ ] **Step 1: Write the failing tests**

```js
describe("task 4: branches and stages", () => {
  const v = loadViewer();
  const stage = (name) => {
    const find = (nodes) => { for (const n of nodes) { if (n.type !== "stage") continue;
      if (n.name === name) return n; const hit = find(n.events); if (hit) return hit; } return null; };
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
    const html = v.attrsHtml({ backend_payload: { goal: "x" }, plan_ids: ["a", "b", "c", "d"], plan_count: 2 });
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
    const node = (name, attrs) => ({ type: "stage", name, events: [{ type: "event", ev: { event: "span_attrs", data: attrs } }] });
    assert.match(v.stageBanner(node("plan_focus.resolve", { scoped_doc_count: 3 })), /scoped to 3 plan documents/);
    assert.match(v.stageBanner(node("expert_insight.fetch", { has_insight: false })), /no expert notes/);
    assert.match(v.stageBanner({ type: "stage", name: "tool.occ_class", events: [] }), /not resolved/);
    assert.match(v.stageBanner(node("tool.property.business_match", { business_match: "resolved", top_code: "BT-001", top_score: 0.91 })), /resolved.*BT-001.*0\.91/);
    assert.match(v.stageBanner(node("tool.property", { plan_count: 0, reason: "backend_unavailable" })), /badge err[^>]*>[^<]*backend_unavailable/);
  });
});
```

- [ ] **Step 2: Run to verify failure**

Run: `node --test tests/viewer.test.mjs`
Expected: FAIL, `v.branchInfo is not a function`.

- [ ] **Step 3: Implement**

- `branchInfo` from a table with the thirteen paths and tooltips in spec section B6 (the "Meaning" column is the tooltip text). `branchHtml` renders the badge with the existing `.tip`/`.tipbox` tooltip when `tip` is set, and passes the remaining fields to `attrsHtml`.
- `attrsHtml`: a value that is a plain object, or an array longer than 3, becomes `<details class="attr"><summary>key</summary><pre class="mono">…pretty JSON…</pre></details>`; everything else stays a chip. The `span_attrs` case uses it.
- `stageBanner(node)`: `router` returns `routerProviderFlow(node)`. Other stages join, in this order, the retry banner (existing `backendRetryFlow` logic, now applied to `tool.products`, `tool.products.relaxed` and `tool.property`) and the per-stage banner from spec B7. Returns `null` when neither applies. Plural wording: `N plans`, `scoped to N plan documents`.

- [ ] **Step 4: Run to verify pass**

Run: `node --test tests/viewer.test.mjs`
Expected: all pass.

- [ ] **Step 5: Commit**

```bash
git add index.html tests/viewer.test.mjs
git commit -m "feat: readable branch badges, stage banners and span attributes"
```

---

### Task 5: "What LINE received" panel (spec B2)

**Files:**
- Create: `samples/line-cards.json`, `samples/line-quote.json`, `samples/line-failed.json`
- Modify: `index.html` (CSS for the panel and cards; `finalAnswer` near line 997; `renderQA` near line 1012; `renderTurn` near line 1092; `buildFlow`)
- Test: `tests/viewer.test.mjs`

**Interfaces:**
- Consumes: `channelOf`, `findEvent`, `esc`, `escAttr`.
- Produces: `lineReplyOf(events): object | null` (the `line_reply` data). `flexHtml(node: any): string`. `lineMessageHtml(msg: object, n: number): string`. `linePanelHtml(events): string` (`""` for non-LINE turns). `lineAnswerText(events): string | null`. `answerLabel(events): string`. Task 6 consumes `lineReplyOf`.

- [ ] **Step 1: Create the samples**

All three start with `variant`, `channel` (`line`), a router stage and `router_decision`, and end with `turn_end` then `line_reply`.

- `line-cards.json`: `intent: "recommendation"`, `product_line: "employee"`; `branch {path: "products", plan_count: 2}`; `main_answer` output `"**เรามี 2 แผน**ครับ"`. `line_reply`: `status: "ok"`, `error_type: null`, `messages`:
  1. `{type: "text", text: "เรามี 2 แผนครับ"}`
  2. `{type: "flex", altText: "แผนประกันที่แนะนำ 2 แผน", contents: {type: "carousel", contents: [bubble, bubble]}, quickReply: {items: [{type: "action", action: {type: "message", label: "ตามที่แนะนำ", text: "ต้องการความคุ้มครอง: ผู้ป่วยใน (IPD)"}}]}}`. Each bubble: `header` box with text `AXA` (second: `Chubb`); `body` box with text `Plan A` (second: `Plan B`), a `separator`, and a horizontal box of two texts (`เบี้ยต่อคน`, `1,200 บาท`); `footer` box with a button whose action is `{type: "uri", label: "ขอใบเสนอราคา", uri: "https://example.test/th/quote?t=REDACTED&utm_source=lineoa&utm_medium=chatbot&utm_content=plan_card"}` and a button whose action is `{type: "message", label: "ถามรายละเอียดแผนนี้", text: "ขอรายละเอียดแผน Plan A ของ AXA"}`.

  `metadata_in`: `{product_line: "employee", filters: {headcount: 20, goal: "Health First", budget_thb: null, coverage: ["IPD"]}, property_filters: null, plans: []}`. `metadata_out`: same with `budget_thb: 1500`, `plans: [{ordinal: "1", plan_id: "11111111-1111-4111-8111-111111111111", company: "AXA", name: "Plan A", doc_id: null, active: true, base: [], riders: ["OPD"]}, {ordinal: "2", plan_id: "22222222-2222-4222-8222-222222222222", company: "Chubb", name: "Plan B", doc_id: null, active: false, base: [], riders: []}]`, `intent: "recommendation"`, `is_escalate: false`, `is_get_quote: false`.
- `line-quote.json`: `intent: "get_quote"`, `branch {path: "get_quote", plan_count: 1}`, **no** `main_answer` stage. `line_reply.messages`: a text `กดปุ่มด้านล่างเพื่อขอใบเสนอราคาได้เลยครับ` and a flex whose `contents` is a single bubble with one `uri` button (`utm_content=quote_card`). `metadata_in` equals `line-cards`' `metadata_out` state; `metadata_out` the same with `intent: "get_quote"`, `is_get_quote: true`.
- `line-failed.json`: `main_answer` with a partial `output` and an `error` event. `line_reply`: `status: "failed"`, `error_type: "PartialAnswer"`, `messages: [{type: "text", text: "ขออภัยครับ ระบบขัดข้องชั่วคราว"}]`, `metadata_in: null`, `metadata_out: {product_line: null, filters: null, property_filters: null, plans: [], intent: "general_question", is_escalate: true, is_get_quote: false}`.

- [ ] **Step 2: Write the failing tests**

```js
describe("task 5: LINE panel", () => {
  const v = loadViewer();
  it("non-LINE turns have no panel", () => {
    assert.equal(v.linePanelHtml(sample("web-turn")), "");
    assert.equal(v.linePanelHtml(sample("old-row")), "");
  });
  it("LINE turn without line_reply shows the not-logged note", () => {
    const html = v.linePanelHtml(sample("line-no-reply"));
    assert.match(html, /LINE reply not logged for this turn/);
  });
  it("renders text, cards, button actions and quick reply", () => {
    const html = v.linePanelHtml(sample("line-cards"));
    assert.match(html, /What LINE received/);
    assert.match(html, /เรามี 2 แผนครับ/);
    assert.match(html, /altText: แผนประกันที่แนะนำ 2 แผน/);
    assert.equal(html.match(/class="line-card"/g).length, 2);
    for (const s of ["AXA", "Chubb", "Plan B", "1,200 บาท", "ขอใบเสนอราคา", "ถามรายละเอียดแผนนี้"])
      assert.ok(html.includes(s), s);
    assert.ok(html.includes("https://example.test/th/quote?t=REDACTED&amp;utm_source=lineoa"));
    assert.ok(html.includes("ขอรายละเอียดแผน Plan A ของ AXA"));
    assert.match(html, /quick reply/);
    assert.ok(html.includes("ตามที่แนะนำ"));
    assert.ok(!/<a[\s>]/.test(html), "logged URLs must not be links");
    assert.match(html, /class="badge ok"[^>]*>ok/);
    assert.match(html, /<details[^>]*><summary>raw JSON<\/summary>/);
  });
  it("failed reply shows the red badge and error type", () => {
    const html = v.linePanelHtml(sample("line-failed"));
    assert.match(html, /class="badge err"[^>]*>apology sent, answer withheld/);
    assert.match(html, /PartialAnswer/);
  });
  it("flexHtml tolerates unknown and malformed nodes", () => {
    assert.match(v.flexHtml({ type: "video", url: "x" }), /video/);
    assert.doesNotThrow(() => v.flexHtml({ type: "box" }));
    assert.doesNotThrow(() => v.flexHtml({ type: "box", contents: "nope" }));
    assert.doesNotThrow(() => v.flexHtml(null));
    assert.doesNotThrow(() => v.flexHtml({ type: "bubble", body: { type: "box", contents: [{ type: "button" }] } }));
  });
  it("logged text is escaped in text and attributes", () => {
    const evil = `"><img src=x onerror=1>`;
    const html = v.lineMessageHtml({ type: "flex", altText: evil, contents: { type: "bubble",
      footer: { type: "box", contents: [{ type: "button", action: { type: "uri", label: evil, uri: evil } }] } } }, 1);
    assert.ok(!html.includes("<img"));
  });
  it("messages: null renders an empty panel, not an error", () => {
    const ev = [{ event: "channel", data: { value: "line" } }, { event: "line_reply", data: { status: "ok", messages: null } }];
    assert.match(v.linePanelHtml(ev), /What LINE received/);
  });
  it("answer text and label", () => {
    assert.equal(v.answerLabel(sample("line-cards")), "Answer before LINE rendering");
    assert.equal(v.answerLabel(sample("web-turn")), "Chatbot answer");
    assert.equal(v.finalAnswer(sample("line-quote"), null), "กดปุ่มด้านล่างเพื่อขอใบเสนอราคาได้เลยครับ");
    assert.equal(v.finalAnswer(sample("line-cards"), null), "**เรามี 2 แผน**ครับ");
    assert.equal(v.lineAnswerText(sample("web-turn")), null);
  });
  it("line_reply is not a flow card", () => {
    assert.ok(!v.buildFlow(sample("line-cards")).some((n) => n.type === "event" && n.ev.event === "line_reply"));
  });
});
```

- [ ] **Step 3: Run to verify failure**

Run: `node --test tests/viewer.test.mjs`
Expected: FAIL, `v.linePanelHtml is not a function`.

- [ ] **Step 4: Implement**

- `flexHtml(node)` walks generically. `carousel`: its `contents` side by side in a horizontally scrolling row. `bubble`: `<div class="line-card">` holding its `header`, `hero`, `body`, `footer` in that order when present. `box`: a flex container, row when `layout` is `horizontal` or `baseline`, column otherwise. `text`: a line. `separator`: a rule. `button`: a button-styled `<div>` with the action's `label`, and under it in muted small text the action's `uri` (for `uri`) or `text` (for `message`). Any other `type`: a muted `[type]` marker. Non-objects and missing `contents` render as empty.
- `lineMessageHtml(msg, n)`: number, type, then the text (`<pre class="text">`) or `altText: …` plus `flexHtml(msg.contents)`; `quickReply.items` as chips after a `quick reply` label.
- `linePanelHtml(events)`: `""` unless `channelOf` is `"line"`. Without `line_reply`: `<div class="src">LINE reply not logged for this turn</div>`. Otherwise a panel titled `What LINE received` with the status badge (`ok`, or `apology sent, answer withheld` plus `error_type`), each message, and a `<details>` with summary `raw JSON`.
- `lineAnswerText(events)`: the reply's text messages joined with a blank line; `null` when there is no reply or no text message.
- `finalAnswer`: after the existing "last string output" lookup and before the next-turn lookup, return `lineAnswerText(events)` when it is not null.
- `answerLabel`, used by `renderQA`. `renderTurn` appends the panel after the QA block (`el(...)` on the HTML string, skipped when empty). `buildFlow` skips `line_reply`.

- [ ] **Step 5: Run to verify pass**

Run: `node --test tests/viewer.test.mjs`
Expected: all pass.

- [ ] **Step 6: Commit**

```bash
git add index.html tests/viewer.test.mjs samples/
git commit -m "feat: show the messages sent to LINE"
```

---

### Task 6: State before and after (spec B3)

**Files:**
- Modify: `index.html` (CSS for the state table; `renderTurn`; `summaryTags`)
- Test: `tests/viewer.test.mjs`

**Interfaces:**
- Consumes: `lineReplyOf`, `summaryTags`, samples from Task 5.
- Produces: `diffState(before: object|null, after: object|null): {group: string, key: string, before: string, after: string, change: "same"|"changed"|"new"|"removed"}[]`. `stateHtml(reply: object|null): string`.

- [ ] **Step 1: Write the failing tests**

```js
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
    assert.deepEqual(plans.map((p) => [p.after, p.change]),
      [["1 AXA Plan A ★ · riders: OPD", "new"], ["2 Chubb Plan B", "new"]]);
  });
  it("marks a plan that left the table as removed", () => {
    const plan = { ordinal: "1", plan_id: "p", company: "AXA", name: "Plan A", active: false, riders: [] };
    const rows = v.diffState({ plans: [plan] }, { plans: [] });
    assert.deepEqual(rows.filter((x) => x.group === "plans").map((p) => [p.before, p.after, p.change]),
      [["1 AXA Plan A", "—", "removed"]]);
  });
  it("stateHtml: first turn, flags, null metadata", () => {
    assert.match(v.stateHtml(reply("line-failed")), /no state sent/);
    assert.match(v.stateHtml(reply("line-failed")), /class="badge warn"[^>]*>is_escalate/);
    assert.match(v.stateHtml(reply("line-quote")), /class="badge ok"[^>]*>is_get_quote/);
    assert.match(v.stateHtml(reply("line-cards")), /intent recommendation/);
    assert.doesNotThrow(() => v.stateHtml({ metadata_in: null, metadata_out: null }));
    assert.equal(v.stateHtml(null), "");
  });
  it("escalation and quote flags reach the summary tags", () => {
    assert.ok(v.summaryTags(sample("line-failed")).some((t) => t.text === "escalated" && t.cls === "warn"));
    assert.ok(v.summaryTags(sample("line-quote")).some((t) => t.text === "quote card sent" && t.cls === "ok"));
    assert.ok(!v.summaryTags(sample("line-cards")).some((t) => t.text === "escalated"));
  });
});
```

- [ ] **Step 2: Run to verify failure**

Run: `node --test tests/viewer.test.mjs`
Expected: FAIL, `v.diffState is not a function`.

- [ ] **Step 3: Implement**

- `diffState`: one row for `product_line`; one row per key of `filters` and of `property_filters` (union of both sides) where either side is non-null; one row per plan, matched across sides by `plan_id`, in `after` order then removed ones. Values are strings: arrays joined with `", "`, null as `—`. A plan's string is `<ordinal> <company> <name>`, plus ` ★` when `active`, plus ` · riders: a, b` when `riders` is non-empty. `change`: `same` when equal, `new` when before is `—`, `removed` when after is `—`, else `changed`.
- `stateHtml(reply)`: `""` for `null`. A three-column table (`State`, `before`, `after`) from `diffState`, with a `●` marker and the change word on rows that are not `same`. When `metadata_in` is null the before column reads `no state sent` once. A flags row from `metadata_out`: `intent <value>`, and badges `is_escalate` (class `warn`) and `is_get_quote` (class `ok`) when true, plain `is_escalate no` / `is_get_quote no` text when false.
- `summaryTags` gains, after the build tag: `{text: "escalated", cls: "warn"}` when `metadata_out.is_escalate`, `{text: "quote card sent", cls: "ok"}` when `metadata_out.is_get_quote`.
- `renderTurn` appends the state view after the LINE panel.

- [ ] **Step 4: Run to verify pass**

Run: `node --test tests/viewer.test.mjs`
Expected: all pass.

- [ ] **Step 5: Commit**

```bash
git add index.html tests/viewer.test.mjs
git commit -m "feat: show LINE state before and after the turn"
```

---

### Task 7: `request` and `build` events (spec B8)

**Files:**
- Modify: `index.html` (`renderEventBody`; the `BIG` set near line 767; CSS `mark.carrier`)
- Test: `tests/viewer.test.mjs`

**Interfaces:**
- Consumes: `samples/request-build.json`, `esc`, `attrsHtml`.
- Produces: `highlightCarriers(text: string): string` (escaped HTML). `requestHtml(d: object): string`.

- [ ] **Step 1: Write the failing tests**

```js
describe("task 7: request and build", () => {
  const v = loadViewer();
  it("highlightCarriers escapes text and marks carriers", () => {
    assert.equal(v.highlightCarriers("a <b> <!--carecub:plans 1|AXA-->"),
      'a &lt;b&gt; <mark class="carrier">&lt;!--carecub:plans 1|AXA--&gt;</mark>');
    assert.equal(v.highlightCarriers(null), "");
  });
  it("request shows each message with its role, carriers marked, and session_id_sent", () => {
    const html = v.requestHtml(v.findEvent(sample("request-build"), "request"));
    assert.equal(html.match(/class="src">user</g).length, 2);
    assert.match(html, /class="src">assistant</);
    assert.match(html, /<mark class="carrier">/);
    assert.match(html, /<b>session_id_sent<\/b> true/);
    assert.doesNotThrow(() => v.requestHtml({ messages: null }));
  });
  it("build renders models as a collapsed block, not [object Object]", () => {
    const build = sample("request-build").find((e) => e.event === "build");
    const html = v.renderEventBody(build);
    assert.match(html, /<b>version<\/b> 0\.5\.0/);
    assert.match(html, /<summary>models<\/summary>/);
  });
});
```

- [ ] **Step 2: Run to verify failure**

Run: `node --test tests/viewer.test.mjs`
Expected: FAIL, `v.highlightCarriers is not a function`.

- [ ] **Step 3: Implement**

`highlightCarriers` matches `<!--carecub:` up to the next `-->`. `requestHtml` renders each message as role line plus `<pre class="text">` (message `content` as a string). `renderEventBody` gains `request` (uses `requestHtml`) and `build` (uses `attrsHtml`) cases. Add `"request"` to `BIG` so it starts collapsed.

- [ ] **Step 4: Run to verify pass**

Run: `node --test tests/viewer.test.mjs`
Expected: all pass.

- [ ] **Step 5: Commit**

```bash
git add index.html tests/viewer.test.mjs
git commit -m "feat: display request and build events"
```

---

### Task 8: Paged session fetch, turn times, conversation id hint (spec B9)

**Files:**
- Modify: `index.html` (inputs near line 486; app state near line 1087; `showTurns`; `loadFromSupabase` near line 1176)
- Test: `tests/viewer.test.mjs`

**Interfaces:**
- Consumes: `turnLabel(events, index, createdAt)`.
- Produces: `convQuery(conv: string): string`. `sessionQuery(sess: string, before?: string): string`. `mergeOlder(loaded: object[], olderDesc: object[]): {rows: object[], added: number}` where `loaded` is oldest-first and `olderDesc` is a fetched page, newest-first. `hasOlder(pageLength: number): boolean`.

- [ ] **Step 1: Write the failing tests**

```js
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
    assert.equal(v.sessionQuery("s", "2026-12-03T09:10:05.789828+00:00"),
      `session_id=eq.s&${SEL}&order=created_at.desc&limit=50&created_at=lte.2026-12-03T09%3A10%3A05.789828%2B00%3A00`);
  });
  it("mergeOlder prepends oldest-first and drops rows already loaded", () => {
    const loaded = [{ id: "c", created_at: "t2" }, { id: "d", created_at: "t3" }];
    const page = [{ id: "c", created_at: "t2" }, { id: "b", created_at: "t2" }, { id: "a", created_at: "t1" }];
    const out = v.mergeOlder(loaded, page);
    assert.deepEqual(out.rows.map((r) => r.id), ["a", "b", "c", "d"]);
    assert.equal(out.added, 2);
  });
  it("hasOlder is true only for a full page", () => {
    assert.equal(v.hasOlder(50), true);
    assert.equal(v.hasOlder(49), false);
    assert.equal(v.hasOlder(0), false);
  });
  it("turn label ends with the local time when given", () => {
    const html = v.turnLabel(sample("web-turn"), 0, "2026-12-03T09:10:05.789828+00:00");
    assert.match(html, /events · <span class="src">.+<\/span>$/);
  });
});
```

- [ ] **Step 2: Run to verify failure**

Run: `node --test tests/viewer.test.mjs`
Expected: FAIL, `v.convQuery is not a function`.

- [ ] **Step 3: Implement**

- The four functions above. The page size is one constant, `50`.
- App state keeps the loaded rows (oldest first) and the last session id. `loadFromSupabase` uses `convQuery` / `sessionQuery`, reverses a session page for display, and keeps the existing zero-row and error handling.
- When the last page was full, show a `Load 50 older` button above the turn list. Clicking it fetches `sessionQuery(sess, <created_at of the oldest loaded row>)`, merges with `mergeOlder`, re-renders the turn list and keeps the same turn selected. `mergeOlder` judges "already loaded" by `id`; the button's visibility is judged on the raw fetched page length.
- The status line reads `Loaded N turns (newest 50)` when more exist, `Loaded N turns.` otherwise.
- `showTurns` passes each row's `created_at` to `turnLabel`; the time is formatted with `toLocaleString()`.
- The `conv` input placeholder becomes `conversation_id  (one turn)`, and a `<div class="src">` under it reads `Turns logged before the chatbot update are found by their chat_logs row id.`

- [ ] **Step 4: Run to verify pass**

Run: `node --test tests/viewer.test.mjs`
Expected: all pass.

- [ ] **Step 5: Commit**

```bash
git add index.html tests/viewer.test.mjs
git commit -m "feat: page session fetches and show turn times"
```

---

### Task 9: README and browser check

**Files:**
- Modify: `README.md`

**Interfaces:**
- Consumes: everything above.

- [ ] **Step 1: Write `README.md`**

Sections: what the viewer is; how to open it (open `index.html`, pick staging or prod, enter an id, or paste an events array); what each `samples/*.json` file shows (one line each, all eight files); how to run the tests (`node --test tests/viewer.test.mjs`, Node 20 or newer, no install step); a note that `samples/` is synthetic and real log data must not be committed.

- [ ] **Step 2: Run the full suite**

Run: `node --test tests/viewer.test.mjs`
Expected: every test passes, 0 failures.

- [ ] **Step 3: Check each sample in a browser**

Open `index.html`, paste each `samples/*.json` in turn, click Render, then Expand all. For each, confirm no console error and:

| Sample | Must see |
|---|---|
| `web-turn` | `web` tag, `prompt: th` tag, no LINE panel |
| `old-row` | renders as before; no channel tag; slot-memory card present |
| `request-build` | build tag `v0.5.0 · abcdef1`; request card collapsed; carrier highlighted when opened |
| `web-stages` | fallback banner with `model-fallback-y`; near-miss badge; `whole store`; `expert notes added` |
| `line-no-reply` | LINE badge; `LINE reply not logged for this turn` |
| `line-cards` | two cards side by side; quick reply chip; state table with `budget_thb` marked changed |
| `line-quote` | answer text taken from the LINE reply; `quote card sent` tag |
| `line-failed` | red `apology sent, answer withheld` badge; `escalated` tag; `no state sent` |

Also resize the window to about 700px wide and confirm the cards row scrolls sideways and the state table stays readable.

- [ ] **Step 4: Check a live fetch**

With staging selected, fetch one known `session_id`. Confirm turns load newest-50, each button shows a time, and `Load 50 older` appears only when the session has more than 50 turns.

- [ ] **Step 5: Commit**

```bash
git add README.md
git commit -m "docs: describe viewer, samples and tests"
```
