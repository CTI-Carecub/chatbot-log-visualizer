# chatbot-log-visualizer

A single-page viewer for the chatbot's `chat_logs` rows. Each row is one chat
turn; the viewer shows the question and answer, a summary, and the pipeline
steps in order. For LINE turns it also shows the messages sent to LINE and the
conversation state before and after the turn.

## Use

Open `index.html` in a browser. There is no build step and nothing to install.

- **Fetch:** pick `staging` or `prod`, then enter one of:
  - `conversation_id`: one turn. Turns logged before the chatbot started using
    the conversation id as the row id are found by their `chat_logs` row id.
  - `session_id`: the newest 50 turns of the session, oldest first. `Load 50
    older` appears when the session has more.
- **Paste:** paste an `events` array (or several) into the text box and click
  **Render**.

## Samples

`samples/` holds synthetic event arrays, one per case. Paste one into the viewer
to see how that case renders. They are also the fixtures for the tests.

| File | Shows |
|---|---|
| `web-turn.json` | a normal website turn |
| `web-stages.json` | router fallback, a near-miss product search, plan focus, expert notes |
| `request-build.json` | the `request` and `build` events, with a hidden state carrier |
| `old-row.json` | a row from before the channel event, with slot memory |
| `line-cards.json` | a LINE turn with two plan cards, a quick reply and a state change |
| `line-quote.json` | a LINE quote card with no model answer |
| `line-failed.json` | a LINE turn where the apology replaced the answer |
| `line-no-reply.json` | a LINE turn logged without the `line_reply` event |

Keep `samples/` synthetic. Do not commit real log data: rows contain customer
messages.

## Tests

```
node --test tests/viewer.test.mjs
```

Needs Node 20 or newer and no install step. The tests load the script from
`index.html` into a stub page and check the functions that turn event data into
HTML. They do not open a browser, so check layout changes by eye with the
samples.

## Design notes

`docs/superpowers/specs/` and `docs/superpowers/plans/` hold the design and the
implementation plans, including the chatbot change that adds the `line_reply`
event.
