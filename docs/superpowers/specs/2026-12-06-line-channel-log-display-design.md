# LINE channel and develop-branch events in the chat_logs viewer

**Date:** 2026-12-06
**Status:** reviewed by a builder check; planning requested by the requester on 2026-12-06
**Plans:** `docs/superpowers/plans/2026-12-06-viewer-line-and-develop-events.md` (Part B), `docs/superpowers/plans/2026-12-06-chatbot-line-reply-log.md` (Part A)
**Repos touched:** `chatbot-log-visualizer` (this repo) and `smeprakanpai-chatbot` (one small PR against `develop`)
**Traced against:** `smeprakanpai-chatbot` `develop` at `4cb17a2` (PR #62 merged), viewer at `6467ba4`

## Intent

The viewer (`index.html`) was last updated on 2026-07-16. Since then the chatbot's
`develop` branch gained the property product line, group health coverage chips,
plan focus, expert insight, a quote button, and (PR #62) a LINE endpoint,
`POST /api/chat/line`. The viewer should show all of it, so that someone
debugging a turn can see what the pipeline did and, for LINE, what the customer
actually received.

Two facts make this more than a viewer change:

1. PR #62 adds one thing to `chat_logs`: a `channel` event. The LINE messages
   (text and Flex cards), the `metadata` state in and out, `is_escalate`,
   `is_get_quote` and the quote link are never logged. The logged `output` is the
   Markdown answer before LINE rendering.
2. The `conversation_id` the chatbot returns (LINE response body,
   `X-Conversation-Id` header on web) is `conversations.id`. The `chat_logs` row
   gets a different, database-generated id, because `chatlog.flush()` sends no
   `id` and the column defaults to `gen_random_uuid()`. The viewer's
   "conversation_id" box queries `chat_logs.id`, so a returned conversation id
   finds nothing.

## Goals

- A LINE turn is recognisable at a glance in the turn list and the summary.
- For a LINE turn, the viewer shows the messages sent to LINE, the state before
  and after, and whether the answer was replaced by the apology.
- Every event and stage `develop` logs today has a readable display, not raw
  JSON on one line.
- A `conversation_id` returned by the chatbot loads its turn in the viewer.
- A long LINE session loads quickly.
- Rows written before any of this still render as they do today.

## Non-goals

- No database migration. `chat_logs` keeps its five columns.
- No logging for requests rejected before the turn starts (401, 413, 400, 429).
  They write no `chat_logs` row today and still will not.
- No pixel-accurate LINE Flex rendering. The cards are a readable approximation.
- No build step, framework or dependency in the viewer. It stays one static
  `index.html`.
- Open PR #53 (plan brochure grounding) is not covered. It is not in `develop`.
- No change to who can read `chat_logs`.

## Anti-goals

These would make the work a failure even if it runs:

- The raw LINE user id, or a usable quote token, lands in `chat_logs`. The
  chatbot deliberately never stores the user id, and the token `t` contains it.
- `/api/chat` output changes, or a web `chat_logs` row changes in any way other
  than its `id`.
- The viewer throws or shows a blank page on an old row or an unknown event.

## Constraints

- `chatlog.flush()` runs in `_run_turn`'s `finally` block, before the LINE route
  renders the reply. A `line_reply` event added after `_run_turn` returns would
  be lost unless the flush is moved for LINE turns.
- `_run_turn` is shared with the web route.
- `chat_logs.id` is `uuid PRIMARY KEY DEFAULT gen_random_uuid()`
  (`smeprakanpai-database`, `20260610120000_create_chat_logs_table.sql`).
- The back office reads `chat_logs.events` through SQL functions
  (`20261124000001_chat_history.sql`) that look for `input@router`,
  `router_decision` and `output@main_answer`. New events must not change those.
- The viewer reads Supabase with a publishable key that can read `chat_logs`
  but not `conversations`.
- `esc()` in the viewer escapes `&`, `<`, `>` only. It is not safe inside an
  HTML attribute.

## Approaches

How the LINE reply gets into the log. Chosen in conversation: **approach 1**.

1. **The LINE route finishes the row (chosen).** `_run_turn` can leave the log
   open; the LINE route appends one `line_reply` event after rendering, then
   flushes. Logs exactly what was sent. Costs a small change to `_run_turn`'s
   `finally` block.
2. **Log facts inside `_run_turn`, viewer rebuilds the cards.** No change to
   when the row is written, but the viewer would show a reconstruction. Text
   splitting, the card cap and a hidden quote button would be guessed, and those
   are the things being debugged.
3. **Separate row or table for the LINE reply.** Leaves `_run_turn` alone, but
   needs a migration in the database repo and a second fetch and join in the
   viewer.

Approach 1 was picked because it is the only one that shows the real reply
without a migration.

## Part A: chatbot change (`smeprakanpai-chatbot`, one PR against `develop`)

This part is written as a change request for the chatbot repo. The viewer in
Part B works with or without it.

### A1. The log row id is the conversation id

`chatlog.flush()` takes an optional row id and includes it in the insert:

```python
async def flush(row_id: str | None = None) -> bool:
    ...
    row = {"session_id": ..., "latency_ms": ..., "events": ...}
    if row_id:
        row["id"] = row_id
```

Both callers pass `ctx.conversation_id`. After this, `chat_logs.id`,
`conversations.id`, `escalations.conversation_id`, the `X-Conversation-Id`
header and the LINE response's `conversation_id` are the same value for a turn.
Rows written earlier keep their random ids.

Nothing depends on the id being database-generated (checked 2026-12-06 across
the organisation's repos). The back office functions `chat_sessions` and
`chat_session_turns` use `chat_logs.id` only as a search key
(`c.id::text = btrim(p_search)`) and as an ordering tie-break. No table has a
foreign key to it. The chatbot writes with the service key, which may set `id`.
Because a failed log write is silent, the PR is checked on staging by loading
one new turn in the viewer before it is released.

### A2. The LINE route owns the flush

`_run_turn` gains a keyword argument, default unchanged:

```python
async def _run_turn(messages, ctx, *, flush_log: bool = True): ...
```

When `flush_log` is false, the `finally` block still persists the transcript but
does not flush the chat log. The web route does not pass it. The LINE route
passes `flush_log=False`, and flushes itself in a `finally` that covers
rendering, so the row is written on every path that started a turn, including an
exception in `render` or `build_metadata`. The flush stays best-effort: a failed
write is logged and never changes the reply.

`chatlog` keeps its buffer in a `ContextVar` set inside `_run_turn`, an async
generator the LINE route drains in the same task. The builder confirms with a
test that the buffer is still visible to the route after the generator ends.

### A3. The `line_reply` event

Emitted once by the LINE route, after rendering and before the flush, at route
level (no stage):

```json
{
  "event": "line_reply",
  "data": {
    "status": "ok",
    "error_type": null,
    "messages": [ ...LINE message objects as returned... ],
    "metadata_in": { ...the request's metadata, or null... },
    "metadata_out": { ...the response's metadata... }
  }
}
```

- `status` is `"ok"` when the rendered reply was sent, `"failed"` when the
  canned apology replaced it. `error_type` is set only on failure and uses the
  value the route already computes (`PartialAnswer`, `EmptyTurn`, or the
  exception class name).
- `messages` is what the response body carries, with one change: in every
  action `uri`, the value of the `t` query parameter is replaced by the literal
  `REDACTED`. Everything else in the URL (path with locale, `utm_source`,
  `utm_medium`, `utm_content`) stays. On failure, `messages` is the apology
  message.
- `metadata_in` is the validated request state (`LineState` dump), not the raw
  body, so unknown keys are not logged.
- `user_id` is not logged, as today.

A reply with ten plan cards is roughly tens of kilobytes of JSON. That is
smaller than the system prompt each row already stores twice.

### A4. Tests and docs in the chatbot repo

- A web turn's `chat_logs` row is unchanged except that `id` equals the
  `X-Conversation-Id` header.
- A LINE turn writes exactly one row, with `id` equal to the response's
  `conversation_id`, and the row ends with a `line_reply` event whose `messages`
  match the response apart from the redaction.
- No `t=` value from the response appears anywhere in the logged row.
- The request's `user_id` appears nowhere in the logged row.
- A failed LINE turn (partial answer; both models failing; an exception in
  `render`) still writes one row, with `status: "failed"`.
- With `CHAT_LOG_ENABLED` off, nothing is written.
- `docs/chat-turn-flow/README.md` step 16 and `docs/line-chat-api/README.md`
  describe the new event and the id.

### A5. Relation to open PR #61

PR #61 adds `request` and `build` events at the top of every `/api/chat` row and
changes `_run_turn`'s signature (a required `request_log` argument). Part A is
planned against `develop` as it is today. Whichever of #61 and this PR merges
second rebases on the other; the combined signature is
`_run_turn(messages, ctx, request_log, *, flush_log=True)`.

If #61 is in `develop` when the LINE route has to pass a `request_log`, it
passes the truncated history only: `{"messages": [...role/content...],
"session_id_sent": ...}`. It never passes the raw body, because that holds
`user_id`. State is not repeated there; it is in `line_reply.metadata_in`. A
LINE row's `request` event therefore has no hidden carriers to highlight.

The viewer (Part B) displays `request` and `build` when they are present and
does not depend on them.

## Part B: viewer change (this repo, `index.html`)

### B1. Channel and prompt language

- `channel` event: `line` shows a green **LINE** badge on the turn button and in
  the summary tags; `web` shows a muted **web** tag. No `channel` event (rows
  before PR #62) shows nothing.
- `variant` event: a summary tag, for example `prompt: th`.
- Both events are left out of the flow as cards, since the summary shows them.

Turn list sketch:

```
Turn 1 · LINE · recommendation · 34 events
Turn 2 · LINE · get_quote · 12 events
Turn 3 · general_question · 41 events
```

### B2. "What LINE received" panel

Shown under the question and answer block when the turn has a `line_reply`
event.

```
┌ What LINE received ──────────────────────── [ok] [raw JSON] ┐
│ 1 text   เรามีแผนที่เหมาะกับธุรกิจของคุณ 3 แผนครับ ...          │
│ 2 flex   altText: แผนประกันที่แนะนำ 3 แผน                    │
│   ┌ card 1 ───────┐ ┌ card 2 ───────┐ ┌ card 3 ───────┐    │
│   │ AXA            │ │ Chubb          │ │ BKI            │    │
│   │ Plan A         │ │ Plan B         │ │ Plan C         │    │
│   │ 1,200 บาท/คน/ปี │ │ ...            │ │ ...            │    │
│   │ [ขอใบเสนอราคา]  │ │ [ขอใบเสนอราคา]  │ │ [ขอใบเสนอราคา]  │    │
│   │ [ถามรายละเอียด] │ │ [ถามรายละเอียด] │ │ [ถามรายละเอียด] │    │
│   └────────────────┘ └────────────────┘ └────────────────┘    │
│ quick reply: [ตามที่แนะนำ]                                    │
└──────────────────────────────────────────────────────────────┘
```

- Messages are numbered in the order sent. A text message shows its text.
- A Flex message shows its `altText` and its bubbles side by side (a carousel
  scrolls sideways). Bubbles are drawn by walking the Flex JSON generically:
  `box` becomes a stacked or side-by-side group, `text` a line, `separator` a
  rule, `button` a button showing its label. Unknown node types show their type
  name. This keeps working when the chatbot changes a card's layout.
- A button's action is shown under its label in muted text: for `uri`, the URL
  (with `t=REDACTED`), not clickable; for `message`, the text it sends.
- `quickReply` items show as chips under the message that carries them.
- `status: "failed"` shows a red badge, `apology sent, answer withheld`, with
  `error_type`.
- A `raw JSON` toggle shows the event data as logged.

When `channel` is `line` and there is no `line_reply` (rows written before
Part A ships), the panel is replaced by one muted line: `LINE reply not logged
for this turn`. In both cases the existing "Chatbot answer" label reads
`Answer before LINE rendering` for LINE turns.

For a LINE turn with no model output (a clarify question, the quote card), the
answer shown is the text messages from `line_reply`, instead of waiting for the
next turn's history.

### B3. State before and after

Shown next to the LINE panel, from `metadata_in` and `metadata_out`.

```
State            before            after
product_line     employee          employee
filters          headcount 20      headcount 20
                 goal Health First goal Health First
                 budget —          budget 1500        ● changed
plans            (none)            1 AXA Plan A ★
                                   2 Chubb Plan B      ● new
flags                              intent recommendation · is_escalate no · is_get_quote no
```

- Null filter slots are hidden unless they changed.
- A changed, new or removed value is marked.
- A plan row shows ordinal, company, name, and a star when `active`; riders are
  listed when present.
- `is_escalate: true` and `is_get_quote: true` show as coloured badges, and are
  also added to the summary tags.
- `metadata_in: null` (first turn) shows `no state sent`.

### B4. Router decision

- Adds `product_line` and `change_coverage` chips.
- `filters`: null slots hidden; `coverage` shown as its codes.
- New `property_filters` group, shown only when any slot is set.
- The fail-open tooltip stays.

### B5. Router fallback

When a `router_fallback` event is present, the router stage banner uses its
`primary`, `fallback` and `reason` values. The current guess (two
`model_parameters` events, hardcoded `gemini-2.5-flash`) and the legacy OpenAI
shape stay as fallbacks for older rows.

### B6. Branch events

`branch` shows its `path` as a badge with a one-line explanation on hover, and
the remaining fields as chips. Paths known today:

| Path | Badge colour | Meaning |
|---|---|---|
| `out_of_scope_canned` | muted | fixed refusal, no model answer |
| `escalation_handoff` | warn | handed to staff, fixed handoff message |
| `escalation_soft` | warn | answered, then handoff offer appended |
| `get_quote` | ok | quote button sent for plans already shown |
| `product_line_clarify` | muted | asked which product family |
| `clarify`, `property_clarify` | muted | asked for the `missing` slots |
| `coverage_change` | muted | coverage chips offered |
| `products`, `property_products` | ok | backend returned plans |
| `products.near_miss` | warn | no exact match, nearest plans shown |
| `products.none` | warn | no plans at all |
| `products.backend_error` | err | pricing backend failed |
| `fallback` | warn | main model failed, fallback model answered |
| `failure_message` | err | both models failed, apology sent |

An unknown path shows as a muted badge with no tooltip.

### B7. Stages and span attributes

- `span_attrs` values that are objects or long arrays (`backend_payload`,
  `plan_ids`, `scoped_doc_ids`, `insight_plan_ids`) render as collapsed, pretty
  JSON instead of a one-line chip.
- Stage banners, in the style of the existing backend retry banner:
  - `plan_focus.resolve`: `scoped to N plan documents`, or `whole store` when
    `scoped_doc_count` is 0.
  - `expert_insight.fetch`: `expert notes added` or `no expert notes`, from
    `has_insight`.
  - `tool.occ_class`: `occupation class N` or `not resolved`.
  - `tool.property.business_match`: the `business_match` result, with
    `top_code` and `top_score` when present.
  - `tool.products`, `tool.property`: `endpoint` and `plan_count`; a `reason`
    of `backend_unavailable` or `bad_response_shape` in red.
- The existing backend retry banner also applies to `tool.property` and
  `tool.products.relaxed`.

### B8. `request` and `build` (PR #61, when present)

- `request`: collapsed by default. Each message shown with its role; hidden
  `<!--carecub:...-->` carriers are highlighted so state is easy to spot.
  `session_id_sent` as a chip.
- `build`: `version` and short `commit` become a summary tag; the full event
  shows as chips.

### B9. Fetching

- **By conversation id:** the query stays `chat_logs?id=eq.<value>`. The
  placeholder and a short hint say that turns logged before Part A are found by
  their `chat_logs` row id only.
- **By session id:** loads the newest 50 turns
  (`order=created_at.desc&limit=50`, then reversed for display) and shows
  `Load 50 older` when the page was full, using `created_at=lt.<oldest loaded>`.
  The status line says how many are loaded.
- `created_at` is shown on each turn button (local time), since a LINE session
  can span days.

### B10. Safety and old rows

- Add an attribute-safe escape (also escaping `"` and `'`) and use it wherever
  logged text goes into an attribute such as `title`.
- Logged URLs are never rendered as links.
- Every new renderer tolerates missing fields. Unknown events keep the current
  raw JSON fallback.
- The `filters_merged` renderer stays for old rows; `develop` no longer emits
  that event.

## Order of work

Part B does not wait for Part A. The viewer can ship first and will show the
LINE badge plus `LINE reply not logged`; the panel and state view light up once
Part A is deployed. Part A needs no deploy ordering with the database or the
website.

## Verification

- Chatbot: the tests in A4, plus the existing suite.
- Viewer: there is no test setup in this repo. Add a `samples/` folder of
  synthetic event arrays (no customer data), one per case: web turn, LINE turn
  with cards, LINE quote turn, LINE failed turn, LINE turn without
  `line_reply`, a pre-July old row, a row with `request` and `build`. Each is
  pasted into the viewer and checked by eye. After Part A deploys to staging,
  one real LINE turn is loaded by its returned `conversation_id`.

## Calls made by the author (not decided by the requester)

- The quote token is logged as `t=REDACTED` rather than kept or dropped with
  the whole URL.
- `metadata_in` is the validated state, not the raw request body.
- The Flex cards are drawn by a generic walker, not by templates per card type.
- Session fetches load the newest 50 turns with a "load older" button.
- `channel` and `variant` are shown in the summary and removed from the flow.
- Synthetic sample files are the viewer's fixtures. The plan adds tests on top
  of them with Node's built-in test runner, which adds no dependency and leaves
  `index.html` a single file.
- The viewer stays a single file with no dependencies.
- Part A and Part B each get their own plan. Part A's plan is written for
  whoever makes the chatbot PR and is kept in this repo next to this spec.
- The LINE route's `request_log`, if PR #61 lands first, is the truncated
  history without `user_id` or `metadata` (see A5).

## Left to the builder

- Exact colours, spacing and wording of badges and hints, within the existing
  dark theme.
- How the before/after state view is laid out on a narrow window.
- Function and CSS class names; whether `index.html` gains internal sections.
- The exact redaction helper in the chatbot, as long as no `t` value survives
  anywhere in the logged event.
