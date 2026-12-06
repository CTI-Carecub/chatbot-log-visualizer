# Conversation-first Viewer Redesign Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Rebuild the viewer's page as a light, two-column layout: the loaded session as a chat on the left (LINE turns drawn like LINE, with a Code tab), and the selected turn's headline, stats, pipeline waterfall and state change on the right.

**Architecture:** Everything stays in `index.html`. Parsing, `buildFlow`, the per-event detail renderers and the Supabase fetch code are kept; the page shell, the CSS and the functions that assemble a turn (`renderQA`, `linePanelHtml`, `renderSummary`, `renderFlow`, `turnLabel`) are replaced by new functions that return HTML strings or plain data, so they can be tested without a browser. DOM wiring is a thin layer over them.

**Tech Stack:** One static HTML file with inline CSS and classic JavaScript. Tests use Node's built-in runner (`node --test`, Node 20+) through `tests/load-viewer.mjs`, which runs the page's `<script>` in a `vm` with a stub DOM.

**Spec:** `docs/superpowers/specs/2026-12-06-viewer-conversation-first-redesign-design.md` (mock linked there)

## Global Constraints

- One `index.html` that works from `file://`. No build step, framework, dependency or web font.
- Light theme only. Colours are the spec's "Look" table, as CSS custom properties: `--ground #F6F7F9`, `--surface #FFFFFF`, `--sunken #F0F2F5`, `--border #E3E6EB`, `--txt #16181D`, `--muted #5B6472`, `--accent #2456E6`, `--gen #2456E6`, `--span #0E7C66`, `--decision #6B3FD4`, `--warn #8A4B00`, `--warn-fill #FFF4E0`, `--new #066B2E`, `--new-fill #E8F6EE`, `--err #C4262E`, `--line-ground #8FA9CF`, `--line-user #8DE055`, `--line-btn #06893A`.
- Logged text goes through `esc()` (text) or `escAttr()` (attributes). A logged URL is never an `<a>`.
- A missing field never throws; the part that needs it is left out. An unknown event keeps the raw JSON fallback.
- Controls are real `<button>`, `<input>`, `<dialog>` elements.
- No change to `extractArrays`, `buildFlow`, `convQuery`, `sessionQuery`, `mergeOlder`, `hasOlder`, `fetchRows`, `SUPABASE_ENVS`.
- Top-level script code may only touch the DOM through `document.getElementById`, `querySelector`, `querySelectorAll` and `addEventListener`, so the test stub keeps loading it.
- Test command for every task: `node --test tests/viewer.test.mjs`. It passes with 45 tests before Task 1.
- New tests go in `tests/viewer.test.mjs`, one `describe("redesign N: …")` block per task, using `const v = loadViewer()` and `sample(name)` as the existing blocks do.

## Review Focus

1. Logged text that carries markup (`<img onerror=…>`, `[x](javascript:…)`) in a prompt, answer, card label or quick reply: it shows as typed text, never as an element or link. Tests in Task 3.
2. A turn whose total latency is 0 or whose events lack `t_ms` (an old row, a one-event paste): bars are 0 wide, no `NaN` or `Infinity` appears. Test in Task 5.
3. A stage that never ended (`stage_start` with no `stage_end`, a crashed turn): its row shows a tick and `@t`, not a negative or missing bar. Test in Task 5.
4. Pasted data, which has no ids and no `created_at`: the marker has no time, the inspector has no id lines, and the text `undefined` appears nowhere. Tests in Tasks 2 and 5.
5. An empty event array, or a session that mixes LINE turns with rows that have no `channel` event: each turn is drawn by its own channel and nothing throws. Tests in Tasks 2 and 4.

---

## File Structure

| File | Change |
|---|---|
| `index.html` `<style>` | replaced: light tokens, shell, chat, pipeline and state styles |
| `index.html` `<body>` markup | replaced: header, paste dialog, `#chat` column, `#inspector` column |
| `index.html` `<script>` | new functions added; `turnLabel` and the old `showTurns` removed in Task 4; `renderQA`, `linePanelHtml`, `lineMessageHtml`, `answerLabel`, `renderSummary`, `renderFlow`, `renderRouteEvent`, `routeCardClass`, `wrapNode`, `renderTurn` removed in Task 5. The page works after every task |
| `tests/viewer.test.mjs` | new `redesign` blocks; old tests for removed functions deleted or ported in the task that removes the function |
| `README.md` | "Use" section rewritten in Task 6 |

---

### Task 1: Light shell, single id field, paste dialog

**Files:**
- Modify: `index.html` (`<style>`, `<body>` markup, fetch wiring near `loadFromSupabase`, `loadFromInput`, `clearFields`)
- Test: `tests/viewer.test.mjs`

**Interfaces:**
- Produces: `fetchQuery(kind: "session"|"conversation", value: string) -> string`; `fmtMs(ms: number) -> string`; `fmtMsLong(ms: number) -> string`; element ids `idKind` (the selector, two buttons with `data-kind`), `idValue`, `fetch`, `fetchMsg`, `pasteOpen`, `pasteDialog`, `input`, `render`, `chat`, `chatTabs`, `inspector`; `setSearch(kind, value)` which sets the selector and field and focuses the field.

- [ ] **Step 1: Write the failing tests**

```js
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
```

- [ ] **Step 2: Run** `node --test tests/viewer.test.mjs`. Expected: FAIL, `v.fetchQuery is not a function`.

- [ ] **Step 3: Implement.**
  - Replace `:root` with the tokens in Global Constraints; restyle `body`, `header`, buttons, inputs, `.badge`, `.tag`, `.chip`, `.row`, `pre.mono`, `pre.text`, `.tipbox`, `table.state` for the light ground. Keep every class name the detail renderers emit.
  - Replace the `<body>` markup with: the header (title, `#env`, `#idKind`, `#idValue`, `#fetch`, `#pasteOpen`), `#fetchMsg` under it, `<dialog id="pasteDialog">` holding `#input` and `#render`, then a two-column wrapper holding `<section id="chat">` (with `#chatTabs`) and `<main id="inspector">`. The columns are a wrapping flex row; `#chat` is `position: sticky`, scrolls on its own, max height the viewport.
  - `fmtMs`: `—` for a non-number; under 1000 `N ms`; otherwise seconds with one decimal and ` s`. `fmtMsLong`: `—` for a non-number, else `toLocaleString("en-US")` and ` ms`.
  - `loadFromSupabase` reads the kind from the selector and the value from `#idValue`; the "both filled" branch goes away. Empty value sets the error `Enter a session_id or conversation_id.`
  - `#pasteOpen` calls `pasteDialog.showModal()`; `loadFromInput` closes the dialog when it found turns. Both calls live inside handlers, never at top level.
  - Until Task 4 lands, `showTurns` renders into `#inspector` with the old functions so the page still works.

- [ ] **Step 4: Run the tests.** Expected: PASS, 47 tests.

- [ ] **Step 5: Check by eye.** Open `index.html`, paste `samples/web-turn.json` through the dialog. Expected: light page, the turn renders, no console error.

- [ ] **Step 6: Commit**

```bash
git add index.html tests/viewer.test.mjs
git commit -m "feat: light shell with one id field and a paste dialog"
```

---

### Task 2: Turn facts (status, headline, marker, stats)

**Files:**
- Modify: `index.html` (new functions after `summaryTags`)
- Test: `tests/viewer.test.mjs` (add block)

**Interfaces:**
- Consumes: `fmtMs`, `fmtMsLong`, `findEvent`, `branchInfo`, `explainReason`, `lineReplyOf`, `finalAnswer`.
- Produces:
  - `turnLatency(events) -> number`: `t_ms` of the last event that has a numeric one, else 0.
  - `turnStatus(events) -> { tone: "ok"|"warn"|"err", reason: string|null }`, by the spec's status table, first match wins.
  - `turnHeadline(events, nextEvents) -> string`.
  - `usageTotals(events) -> { in: number, cache: number, out: number }`, the reduction now inside `renderSummary`.
  - `statsHtml(events) -> string`: four `.stat` tiles labelled `Total latency`, `First byte`, `Tokens in / cache / out`, `Retries`.
  - `turnMarkerHtml(events, index, createdAt, selected: boolean) -> string`: one `<button class="marker …" data-turn="<index>">`, with class `selected` when selected and `err` / `warn` by tone.

- [ ] **Step 1: Write the failing tests**

```js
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
```

- [ ] **Step 2: Run the tests.** Expected: FAIL, `v.turnStatus is not a function`.

- [ ] **Step 3: Implement the six functions.**
  - `turnStatus`: the router failed open when `explainReason(router_decision.reason)` is not null. For branches, check every `branch` event, `err` tone before `warn`.
  - `turnHeadline`: intent from `router_decision`; the last `branch` event's `path`; `N plans` when that branch's `plan_count` is a number; then `apology sent` when the reply failed, `answered` when `finalAnswer(events, nextEvents)` is not null, else `no answer`. Join with ` → `.
  - Marker text parts, joined by ` · `: `Turn n`; for `err` the reason, for `warn` the intent then the reason, for `ok` the intent; `fmtMs(turnLatency)` when above 0; local time when `createdAt` is set. Drop missing parts.

- [ ] **Step 4: Run the tests.** Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add index.html tests/viewer.test.mjs
git commit -m "feat: turn status, headline, marker and stats"
```

---

### Task 3: Drawing one turn as chat and as code

**Files:**
- Modify: `index.html` (`flexHtml` button case; new functions after `lineAnswerText`)
- Test: `tests/viewer.test.mjs` (add block; change the existing `flexHtml` button assertions from the `.line-action` line to the tooltip)

**Interfaces:**
- Consumes: `channelOf`, `lineReplyOf`, `latestPrompt`, `finalAnswer`, `flexHtml`, `esc`, `pretty`.
- Produces:
  - `mdHtml(text) -> string`: the spec's Markdown subset; `""` for a non-string.
  - `actionTip(action) -> string`: `uri: <uri>` or `message: <text>`, `""` when neither is set. Plain text, not escaped.
  - `chatTurnHtml(events, nextEvents) -> string`: `<div class="chat line">` or `<div class="chat web">`, plus class `failed` on a failed reply. Inside: `<div class="bubble user">` for the prompt, `<div class="bubble bot">` per answer or text message, `<div class="quick">` of `<span class="pill tip" tabindex="0">` for quick replies.
  - `codeTurnText(events, nextEvents) -> string`: unescaped text for the Code tab.

- [ ] **Step 1: Write the failing tests**

```js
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
```

- [ ] **Step 2: Run the tests.** Expected: FAIL, `v.mdHtml is not a function`.

- [ ] **Step 3: Implement.**
  - `mdHtml`: escape the whole text with `esc()` first, then split into blocks on blank lines. A block whose lines all start with `- ` or `* ` is a `<ul>`; all with `<digits>. ` an `<ol>`; a single line starting with one to six `#` and a space is `<p><strong>…</strong></p>`; anything else a `<p>` with lines joined by `<br>`. Inside any block, `**x**` becomes `<strong>x</strong>`. Nothing else is interpreted.
  - `flexHtml` button: `<div class="line-btn primary|secondary tip" tabindex="0">label<span class="tipbox">…</span></div>` using `esc(actionTip(action))`, with `primary` when `node.style === "primary"`; no tipbox when the tip is empty.
  - `chatTurnHtml`: channel `line` gives class `line`, anything else `web`. LINE with a reply: prompt bubble, then per message a text bubble (escaped, `white-space: pre-wrap`), `flexHtml(m.contents)`, or `<pre class="mono">` for another type, each followed by its quick replies. A failed reply adds the class and a `<span class="badge err">apology sent, answer withheld</span>` followed by the error type. LINE without a reply: the not-logged line, the label, then the answer bubble as on web. Web: the answer through `mdHtml` in `<div class="bubble bot md">`, or `—` when there is none.
  - `codeTurnText`: pretty JSON of the reply for a LINE turn that has one; else the answer when it is a string, pretty JSON when it is an object, `—` when null.
  - Add the chat CSS: `.chat.line` on `--line-ground` with `--line-user` user bubbles and white bot bubbles; `.chat.web` on `--sunken` with `--accent` user bubbles (white text) and bordered white bot bubbles; `.line-btn.primary` white on `--line-btn`; `.chat.failed .bubble.bot` with a 2px `--err` outline.

- [ ] **Step 4: Run the tests.** Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add index.html tests/viewer.test.mjs
git commit -m "feat: draw a turn as LINE or web chat, and as code"
```

---

### Task 4: Conversation column

**Files:**
- Modify: `index.html` (replace `showTurns`; remove `turnLabel`; add state `chatTab`; wire `#chatTabs` and `#chat`)
- Test: `tests/viewer.test.mjs` (add block; delete the four `turnLabel` assertions, whose checks `turnMarkerHtml` and this block now cover)

**Interfaces:**
- Consumes: `turnMarkerHtml`, `chatTurnHtml`, `codeTurnText`, `channelOf`, `esc`, the globals `turns`, `turnTimes`, `active`, `moreOlder`, `loadOlder`, `PAGE_SIZE`.
- Produces:
  - `chatTabLabel(turns) -> "LINE"|"Chat"`.
  - `transcriptHtml(turns, times, active: number, tab: "chat"|"code") -> string`: one `<section class="turn" data-turn="i">` per turn (class `active` on the selected one) holding the marker and either the chat or `<pre class="code">`.
  - `renderTranscript()`: fills `#chat` from the globals, with a `Load 50 older` button first when `moreOlder`.
  - `selectTurn(i: number)`: sets `active`, moves the `active` / `selected` classes, and calls `renderInspector(i)`. It does not rebuild the transcript.
  - `renderInspector(i: number)`: declared here as the old right-hand rendering moved into `#inspector`; Task 5 replaces its body.

- [ ] **Step 1: Write the failing tests**

```js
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
```

- [ ] **Step 2: Run the tests.** Expected: FAIL, `v.chatTabLabel is not a function`.

- [ ] **Step 3: Implement.**
  - `transcriptHtml` passes `turns[i + 1]` as `nextEvents` to the chat and code functions.
  - `#chatTabs` holds two buttons: the first labelled by `chatTabLabel(turns)`, the second `Code`. Clicking one sets `chatTab` and calls `renderTranscript()`. `chatTab` is a module-level variable starting at `"chat"`, so it survives turn selection and `loadOlder`.
  - One delegated click listener on `#chat`: a click inside `[data-turn]` that is not on the `Load older` button calls `selectTurn`.
  - `showTurns(emptyMsg, select)` keeps its signature: on no turns it writes the empty message into `#inspector` and clears `#chat`; otherwise it sets `active`, calls `renderTranscript()` then `renderInspector(active)`.
  - Add the column CSS: marker as a centred pill (dark with a white ring when `selected`, `--err` ground when `err`), `pre.code` dark ground `#16181D` with `#D6DBE4` text.

- [ ] **Step 4: Run the tests.** Expected: PASS.

- [ ] **Step 5: Check by eye.** Paste `samples/line-cards.json`, then `samples/web-turn.json` in a second paste. Expected: LINE turn with two cards and a quick reply; the Code tab shows the reply JSON; the web turn shows two bubbles and the tab reads `Chat`.

- [ ] **Step 6: Commit**

```bash
git add index.html tests/viewer.test.mjs
git commit -m "feat: session conversation column with LINE and Code tabs"
```

---

### Task 5: Inspector head and pipeline waterfall

**Files:**
- Modify: `index.html` (`stageOutcome`; new functions after `renderStage`; replace `renderInspector` body; remove `renderQA`, `lineMessageHtml`, `linePanelHtml`, `answerLabel`, `renderSummary`, `renderFlow`, `renderRouteEvent`, `routeCardClass`, `wrapNode`, `renderTurn`, `setAllCollapsed`)
- Test: `tests/viewer.test.mjs` (add block; delete the tests of the removed functions: `lineMessageHtml`, `linePanelHtml`, `answerLabel`, `routeCardClass`. Tasks 3 and 5 already cover what they checked)

**Interfaces:**
- Consumes: `buildFlow`, `turnLatency`, `turnHeadline`, `statsHtml`, `summaryTags`, `branchInfo`, `setSlots`, `explainReason`, `lineReplyOf`, `stageBanner`, `renderEvent`, `renderEventBody`, `renderStage`, `fmtMsLong`, `setSearch`, `escAttr`.
- Produces:
  - `stageOutcomeInfo(node) -> { tone: string, text: string } | null`, the data behind `stageOutcome`, which now wraps it and returns the same HTML as before.
  - `pipelineRows(events) -> Array<{ name: string, kind: "generation"|"span"|"decision"|"error"|"line", meta: string, outcome: string, t_ms: number, duration_ms: number|null, left: number, width: number, open: boolean, item: object }>`. `left` and `width` are percentages from 0 to 100.
  - `pipelineRowHtml(row, index: number) -> string`: the row head as a `<button class="step" data-step="<index>" aria-expanded="…">` with name, meta, outcome, bar and duration, followed by an empty `<div class="detail">` (hidden unless `row.open`).
  - `inspectorHeadHtml(events, nextEvents, convId, sessId) -> string`: id lines with `<button class="refill" data-kind="session|conversation" data-value="…">`, an `<h2>` headline, tags, `statsHtml`.
  - `renderInspector(i)`: fills `#inspector` with the head, the Pipeline panel (with `Expand all` / `Collapse all`), and the state panel from the existing `stateHtml(reply)` when the turn has a `line_reply`.

- [ ] **Step 1: Write the failing tests**

```js
describe("redesign 5: inspector and pipeline", () => {
  const v = loadViewer();
  const cards = sample("line-cards");
  const rows = v.pipelineRows(cards);
  const by = (n) => rows.find((r) => r.name === n);

  it("lists the flow in order, then the LINE reply", () => {
    assert.deepEqual(rows.map((r) => r.name),
      ["router", "router_decision", "tool.products", "branch", "main_answer", "turn_end", "line_reply"]);
    assert.deepEqual(rows.map((r) => r.kind),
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
    const odd = v.pipelineRows([
      { event: "stage_start", data: { name: "main_answer", kind: "generation" } },
      { event: "branch", data: { path: "made_up" } },
    ]);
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
```

- [ ] **Step 2: Run the tests.** Expected: FAIL, `v.pipelineRows is not a function`.

- [ ] **Step 3: Implement the data functions.**
  - `pipelineRows`: map `buildFlow(events)` in order, then append the `line_reply` row (its `t_ms` is the event's) when `lineReplyOf` is not null. `kind`: a stage's own kind (`generation`, else `span`); `error` for an `error` event; `decision` for every other route-level event; `line` for the reply. `meta`: a stage's kind plus ` · <model>` when it has one; `decision`; `error`; `sent to LINE`.
  - Outcomes follow the spec's table. `router`: `Intent: <x>` from its `output` event's `value.intent`, else empty. `router_decision`: `tools <joined by +, or —>`, then `product_line` when set, then `key value` for each entry of `setSlots(filters)`, joined by ` · `, with `fail-open` first when `explainReason(reason)` is not null. `turn_end`: `emitted` or `not emitted`, then ` · ` and the tags joined by `, ` when there are any. `line_reply`: status, error type and `N messages`, the set ones joined by ` · `.
  - Bars: `total = turnLatency(events)`. With `total <= 0`, or a non-numeric `t_ms`, `left` and `width` are 0. Otherwise `left = t_ms / total * 100` and `width = duration_ms / total * 100` (0 when the duration is null), both clamped so `left + width <= 100`.
  - `open` is true for `router_decision` and `error` rows only.
  - `pipelineRowHtml`: the duration cell is `fmtMsLong(duration_ms)` when the duration is a number, else `@<t_ms>` when `t_ms` is a number, else empty. The bar is a track with one absolutely placed fill using `left` and `width`, min width 3px, coloured by kind.

- [ ] **Step 4: Implement the DOM layer.** `renderInspector(i)` builds the panel from the strings above, then for each row fills its `.detail` lazily on first open: a stage gets `stageBanner` plus its child events through `renderEvent` / nested `renderStage`; a route event gets `renderEventBody`; the reply row gets its data in `<pre class="mono">`. One delegated click listener on `#inspector` toggles a row (`aria-expanded` and the detail's `hidden`), handles `Expand all` / `Collapse all`, and calls `setSearch(kind, value)` for `.refill`.

- [ ] **Step 5: Run the tests.** Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add index.html tests/viewer.test.mjs
git commit -m "feat: turn inspector with headline, stats and pipeline waterfall"
```

---

### Task 6: State change panel, README, sample pass

**Files:**
- Modify: `index.html` (`stateHtml`; delete CSS no rule uses any more)
- Modify: `README.md` ("Use" and "Tests" sections)
- Test: `tests/viewer.test.mjs` (add block; in "task 6: state before and after" change only assertions on markup that moved)

**Interfaces:**
- Consumes: `diffState(before, after)` (unchanged), `renderInspector` from Task 5.
- Produces: `sortStateRows(rows) -> rows` with every row whose `change` is not `"same"` first, original order kept inside each group; `stateHtml(reply) -> string`, still `""` for no reply.

- [ ] **Step 1: Write the failing tests**

```js
describe("redesign 6: state change panel", () => {
  const v = loadViewer();
  const reply = v.lineReplyOf(sample("line-cards"));

  it("puts changed rows first and keeps their order", () => {
    const rows = v.sortStateRows(v.diffState(reply.metadata_in, reply.metadata_out));
    const firstSame = rows.findIndex((r) => r.change === "same");
    assert.ok(firstSame > 0);
    assert.ok(rows.slice(firstSame).every((r) => r.change === "same"));
    assert.deepEqual(rows.slice(0, firstSame).map((r) => r.change), ["changed", "new", "new"]);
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
```

- [ ] **Step 2: Run the tests.** Expected: FAIL, `v.sortStateRows is not a function`.

- [ ] **Step 3: Implement.** `stateHtml` renders `sortStateRows(diffState(…))`. A row's `<tr>` class is its `change` value (`changed`, `new`, `removed`, `same`); the After cell ends with the change word for every non-`same` row. `changed` and `removed` rows use `--warn-fill` with `--warn` for the word; `new` rows `--new-fill` with `--new`; `same` rows muted text. The flags move into the panel header; the title is `LINE state: what this turn changed`. The table sits in a box with `overflow-x: auto`.

- [ ] **Step 4: Run the tests.** Expected: PASS, and no test in the file is skipped.

- [ ] **Step 5: Delete dead CSS and update the README.** Remove style rules whose class no function emits any more (`.qa*`, `.flow`, `.connector`, `.line-panel`, `.line-action`, `.turns`, `.fetch .or`, `.left`, `.right`). In `README.md` rewrite "Use": one id field with the `session | conversation` selector; **Paste events** opens a dialog; the conversation column with its `LINE / Chat` and `Code` tabs; clicking a turn marker selects the turn; clicking a pipeline step opens its detail.

- [ ] **Step 6: Check every sample by eye.** Paste each file in `samples/` in turn. Expected for each: no console error; a marker; a chat; a headline; a pipeline whose bars lie inside their track. Also: `line-failed.json` has a red marker and outline; `line-no-reply.json` shows `LINE reply not logged for this turn`; `old-row.json` draws as a web chat and its `filters_merged` row opens to the slot-memory chips; `request-build.json` highlights the hidden carrier inside the opened `request` row. Narrow the window below 900 px: the conversation stacks above the inspector and nothing scrolls sideways except a card carousel and the state table.

- [ ] **Step 7: Commit**

```bash
git add index.html tests/viewer.test.mjs README.md
git commit -m "feat: state change panel; docs: describe the redesigned viewer"
```
