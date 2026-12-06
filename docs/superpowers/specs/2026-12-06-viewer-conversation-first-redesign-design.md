# Conversation-first redesign of the chat_logs viewer

**Date:** 2026-12-06
**Status:** direction chosen by the requester (A, light); details below are the author's and await review
**Mock:** https://claude.ai/artifact/JTeX61qFMko5L63wk96y3F (artboard "A · Conversation-first (light)")
**Plan:** `docs/superpowers/plans/2026-12-06-viewer-conversation-first-redesign.md`
**Repo touched:** `chatbot-log-visualizer` only (`index.html`, `tests/viewer.test.mjs`, `README.md`)

## Intent

The viewer shows everything a turn logged, but a person debugging has to open
turns one by one and read stacked cards to learn what happened. The redesign
shows the loaded session as the conversation the customer had, so the turn that
went wrong is visible at once, and puts one turn's pipeline beside it in a form
that reads at a glance.

LINE turns are drawn the way LINE draws them. A tab switches the conversation
to the logged code. Web turns are drawn as a plain chat.

## Goals

- A failed or degraded turn stands out in the conversation without opening it.
- One line at the top of a turn says which path it took.
- Each pipeline step shows its result in plain words and its share of the time
  before it is expanded.
- Everything the current viewer can show is still reachable.

## Non-goals

- No dark theme and no theme switch.
- No pixel-accurate LINE rendering. The preview is a readable likeness.
- No change to fetching, paging, parsing, or to what the chatbot logs.
- No build step, framework, dependency or web font. It stays one `index.html`
  that works from `file://`.

## Anti-goals

- A row that renders today throws or shows a blank page.
- A logged URL becomes a clickable link.
- Logged text reaches the page unescaped.

## Layout

Header across the top, then two columns. Below about 900 px wide the
conversation stacks above the inspector.

```
┌ chat_logs viewer  [staging|prod]  [session|conversation] [ id…… ] [Fetch] [Paste events] ┐
├───────────────────────────┬──────────────────────────────────────────────────────────────┤
│ Conversation  [LINE|Code] │ ids · headline · tags                                        │
│  [Load 50 older]          │ stats: total · first byte · tokens · retries                  │
│  ( Turn 1 · intent · 2.0s)│ Pipeline                                                      │
│        user bubble  ▐     │   step  outcome in words        ▇▇▇░░░░░░  400 ms             │
│  ▌ bot bubble             │   step  …                       ░░▇▇▇░░░░  498 ms             │
│  ▌ cards … quick reply    │ LINE state: what this turn changed   (LINE turns only)        │
│  ( Turn 2 · … )           │                                                               │
└───────────────────────────┴──────────────────────────────────────────────────────────────┘
```

### Header

- Environment toggle, as today.
- One id field with a `session | conversation` selector in front of it,
  replacing the two fields. Default `session`. The queries are unchanged.
- **Paste events** opens a `<dialog>` holding the textarea and **Render**.
- The fetch status line sits under the header and is red on error.

### Conversation column

All loaded turns, oldest first, in one panel that scrolls on its own and stays
in view while the inspector scrolls. `Load 50 older` sits at the top when the
session has more.

Each turn starts with a marker, which is a button that selects the turn:

`Turn n · <intent or reason> · <latency> · <local time>`

- Latency is `N ms` under one second, otherwise seconds to one decimal (`2.0 s`).
- Time is shown only when the row has `created_at`.
- The selected turn's marker is dark with a white ring; an error turn's marker
  is red. Status is always in the marker text too, never colour alone.

Status of a turn, first match wins:

| Status | When | Reason text |
|---|---|---|
| error | `line_reply.status` is `failed` | `apology sent`, then `· <error_type>` when set |
| error | an `error` event exists | its `message`, or `error` |
| error | a `branch` path has the `err` tone | the path |
| warn | a `branch` path has the `warn` tone | the path |
| warn | any `retry` event | `retried N×` |
| warn | the router failed open | `router failed open` |
| ok | otherwise | none |

An ok turn's marker shows the intent. A warn turn shows the intent and then the
reason. An error turn shows the reason in place of the intent.

Under the marker, in the **LINE / Chat** tab:

| Turn | Drawn as |
|---|---|
| LINE with `line_reply` | LINE chat background; the prompt as a right-hand green bubble; each message in send order: text as a left-hand white bubble, Flex as cards from the existing generic walker (a carousel scrolls sideways), quick replies as pills |
| LINE without `line_reply` | the line `LINE reply not logged for this turn`, then the answer bubble labelled `Answer before LINE rendering` |
| web, or no `channel` event | light grey background; prompt bubble right, answer bubble left |

- The tab reads `LINE` when any loaded turn is a LINE turn, otherwise `Chat`.
- A card button or quick reply shows its action (`uri: …` with `t=REDACTED`,
  or `message: …`) in the existing tooltip on hover and focus. Never a link.
- A failed LINE reply gets a red outline and the badge
  `apology sent, answer withheld`.
- A web answer is Markdown. It is escaped first, then a small subset is drawn:
  paragraphs and line breaks, `**bold**`, `-` and `1.` lists, headings as bold
  lines. Links stay as typed text. No answer shows `—`.

In the **Code** tab each turn keeps its marker and shows, in monospace: the
`line_reply` data pretty-printed (LINE with a reply), otherwise the answer text
exactly as logged.

The chosen tab is kept when another turn is selected or older turns load.

### Inspector column

For the selected turn.

- **Ids:** `session_id` and `conversation_id` when known, each with the "use in
  search" button, which sets the selector and the field.
- **Headline:** the parts that exist, joined by ` → `: intent, the last `branch`
  path, `N plans` when that branch logged a `plan_count`, then `apology sent`,
  `answered` or `no answer`. Example: `recommendation → products → 2 plans → answered`.
- **Tags:** the existing summary tags.
- **Stats:** four tiles: total latency, first byte, tokens in / cache / out,
  retries. Milliseconds use a thousands separator (`2,010 ms`).

**Pipeline.** One row per item of today's flow, in order, then a `line_reply`
row when the turn has one. `channel` and `variant` stay out, as today.

Each row: a square coloured by kind, the name, a muted meta (`generation ·
<model>`, `span`, `decision`, `error`, `sent to LINE`), an outcome line, a
waterfall bar and the duration. The bar starts at the step's `t_ms` and is as
wide as its duration, both as a share of the turn's total latency. A step with
no duration shows a tick at its time and `@<t_ms>` in place of a duration.

| Step | Outcome line |
|---|---|
| `router` | `Intent: <intent>` from its output |
| `router_decision` | `tools <a+b>`, product line, then each set filter slot as `key value`, joined by ` · `; prefixed `fail-open` when the router failed open |
| `branch` | `<path>: <meaning>` from the existing path table; the path alone when unknown |
| `tool.*`, `plan_focus.resolve`, `expert_insight.fetch` | the existing stage outcome text |
| any other generation stage | `Answered`, plus `, first byte at N ms` when logged; `No output` otherwise |
| `error` | the message |
| `turn_end` | `emitted` or `not emitted`, then its tags |
| `line_reply` | status, error type, `N messages` |
| anything else | empty |

Clicking a row opens today's detail under it: banners, chips, nested stages,
and the `input` / `output` / `retrieval` / `request` rows, which start
collapsed. `router_decision` and `error` rows start open; all others closed.
**Expand all** and **Collapse all** stay, in the Pipeline header.

**LINE state: what this turn changed.** Only for a turn with `line_reply`. The
existing before / after table, with changed, new and removed rows first and
highlighted, and unchanged rows after them in muted text. The `intent`,
`is_escalate` and `is_get_quote` flags sit in the panel header.
`metadata_in: null` shows `no state sent`.

## Look

Light only. System fonts as today, monospace for ids, names and times.

| Token | Value | Use |
|---|---|---|
| ground | `#F6F7F9` | page |
| surface | `#FFFFFF` | panels |
| sunken | `#F0F2F5` | chips, tab track, bar track, web chat ground |
| border | `#E3E6EB` | |
| text | `#16181D` | |
| muted | `#5B6472` | secondary text |
| accent / generation | `#2456E6` | primary button, generation kind, web user bubble |
| span | `#0E7C66` | span kind, ok |
| decision | `#6B3FD4` | route-level events |
| warn | `#8A4B00` | text; `#FFF4E0` fill for changed rows |
| new | `#066B2E` | text; `#E8F6EE` fill for new rows |
| error | `#C4262E` | |
| LINE | `#8FA9CF` chat ground, `#8DE055` user bubble, `#06893A` button | preview only |

All text meets 4.5:1 against its background. Controls are real `<button>`,
`<input>` and `<dialog>` elements and work from the keyboard.

## Compatibility and safety

- Every sample in `samples/` renders, including `old-row.json` and
  `line-no-reply.json`.
- An unknown event keeps the raw JSON fallback inside its opened row.
- A missing field never throws; the part that needs it is left out.
- `esc()` for text and `escAttr()` for attributes, as today.

## Verification

- `node --test tests/viewer.test.mjs` passes, with tests added for the new
  functions and existing tests changed only where the markup they assert has
  changed.
- Each sample is pasted into the viewer and checked by eye against the mock.
- `README.md` is updated for the single id field, the paste dialog and the
  conversation column.

## Calls made by the author (not decided by the requester)

- System fonts, not the web fonts used in the mock, so the file works offline.
- One id field with a selector, and the paste box moved into a dialog.
- The turn status rules, the marker text and the headline format. The mock's
  headline is a sentence; the viewer builds the arrow form instead.
- `router_decision` and `error` rows start open; everything else closed.
- Button actions appear in a tooltip rather than under each button.
- The web answer is drawn from a small Markdown subset written in the file.
- The Code tab shows every turn, not only the selected one.
- Unchanged state rows stay visible, muted, below the changed ones.
- The LINE button green is darker than LINE's own, so white text is readable.

## Left to the builder

- Exact spacing, radii and the breakpoint where the columns stack.
- CSS class names other than the ones the plan's tests name.
- Whether selecting a turn scrolls its marker into view.
