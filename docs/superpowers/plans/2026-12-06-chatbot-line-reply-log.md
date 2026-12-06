# Chatbot: Log the LINE Reply and Use the Conversation Id as the Log Row Id Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make each `chat_logs` row findable by the `conversation_id` the chatbot returns, and record what a LINE turn actually sent as a `line_reply` event.

**Architecture:** `chatlog.flush()` accepts the row id and both routes pass `ctx.conversation_id`. `_run_turn` gains a `flush_log` switch; the LINE route turns it off, appends one `line_reply` event after rendering, and flushes in its own `finally`. A small pure function strips the quote token from logged URLs.

**Tech Stack:** Python, FastAPI, pytest (`asyncio_mode` as configured in the repo), Supabase PostgREST via `app/clients/supabase_rest.py`.

**Spec:** `docs/superpowers/specs/2026-12-06-line-channel-log-display-design.md` in the `chatbot-log-visualizer` repo (Part A). Copy it into this PR's description or link it; it is not in the chatbot repo.

**Where this runs:** a clone of `CTI-Carecub/smeprakanpai-chatbot`, on a branch `feat/line-reply-log` cut from `develop` (traced at `4cb17a2`). All paths below are in that repo.

## Global Constraints

- `/api/chat` output is unchanged. A web `chat_logs` row changes only in its `id`.
- The raw LINE `user_id` and any quote token value (`t=...`) never appear in a `chat_logs` row.
- No database migration and no new setting.
- Log writes stay best-effort: a failed or raised flush never changes the reply or its status code.
- With `CHAT_LOG_ENABLED` off, nothing is written and no helper raises.
- The event name is `line_reply`; its data keys are exactly `status`, `error_type`, `messages`, `metadata_in`, `metadata_out`. The redaction placeholder is the literal `REDACTED`. The viewer reads these names.
- `ruff check` and `mypy app` report no new errors in touched files.
- Three tests already fail on `develop` and are not part of this work: `tests/test_chatlog.py::test_disabled_is_noop`, `::test_route_disabled_writes_nothing`, `tests/test_health.py::test_health_ok`.

## Review Focus

Conditions the spec implies but does not spell out, most likely first. Each has a test in the task named.

1. A quote URL where `t` is not the first query parameter, or a `uri` action nested several boxes deep: every `t` value is still redacted (Task 2).
2. The response body returned to the caller still carries the real token after logging: redaction must not mutate the reply (Task 2).
3. `chatlog.flush` raising inside the LINE route (not just returning `False`): the caller still gets the 200 reply (Task 3).
4. A LINE request with `metadata` omitted: `metadata_in` is `null`, not `{}` or a default state (Task 3).
5. Requests rejected before the turn (401, 400, 413, 429): no row and no error, as today (Task 3).

## If PR #61 merged first

PR #61 (`feature/log-request-and-build`) makes `request_log` a required argument of `_run_turn`. If it is in `develop` when this branch is cut, the signature in Task 3 becomes `_run_turn(messages, ctx, request_log, *, flush_log=True)` and the LINE route passes:

```python
{"messages": [{"role": m.role, "content": m.content} for m in messages],
 "session_id_sent": parsed.session_id is not None}
```

`messages` there is the truncated history before `inject_state`. Never pass the raw payload: it holds `user_id`. Task 3's "user id nowhere in the row" test covers this.

## File Structure

| File | Change |
|---|---|
| `app/observability/chatlog.py` | `flush` takes `row_id` |
| `app/routes/chat.py` | `_run_turn` takes `flush_log`; passes the row id |
| `app/pipeline/line_render.py` | new `redact_quote_tokens` |
| `app/routes/chat_line.py` | emits `line_reply`, owns the flush |
| `tests/conftest.py` | `chat_log_on` fixture moves here from `tests/test_chatlog.py` |
| `tests/test_chatlog.py` | row id tests |
| `tests/test_line_render.py` | redaction tests |
| `tests/test_chat_line_log.py` | new: LINE row tests |
| `docs/chat-turn-flow/README.md`, `docs/line-chat-api/README.md`, `DEPLOY.md` | describe the id and the event |

---

### Task 1: The log row id is the conversation id (spec A1)

**Files:**
- Modify: `app/observability/chatlog.py` (`flush`), `app/routes/chat.py` (the `chatlog.flush()` call in `_run_turn`'s `finally`), `tests/conftest.py`, `tests/test_chatlog.py`

**Interfaces:**
- Produces: `async def flush(row_id: str | None = None) -> bool`. The `chat_log_on` fixture, now in `tests/conftest.py`, for Task 3.

- [ ] **Step 1: Move the `chat_log_on` fixture from `tests/test_chatlog.py` to `tests/conftest.py` unchanged, and run `pytest tests/test_chatlog.py -q`**

Expected: same results as before the move (the two known failures listed above, everything else passing).

- [ ] **Step 2: Write the failing tests in `tests/test_chatlog.py`**

```python
async def test_flush_uses_given_row_id(chat_log_on: None) -> None:
    chatlog.begin_turn("s-id")
    mock_insert = AsyncMock(return_value={"id": 1})
    with patch("app.observability.chatlog.insert", mock_insert):
        assert await chatlog.flush("11111111-1111-4111-8111-111111111111") is True
    _, row = mock_insert.await_args.args
    assert row["id"] == "11111111-1111-4111-8111-111111111111"


async def test_flush_without_row_id_sends_no_id(chat_log_on: None) -> None:
    chatlog.begin_turn("s-noid")
    mock_insert = AsyncMock(return_value={"id": 1})
    with patch("app.observability.chatlog.insert", mock_insert):
        await chatlog.flush()
    _, row = mock_insert.await_args.args
    assert "id" not in row


def test_web_row_id_is_the_conversation_id(
    client: TestClient, api_key: str, chat_log_on: None
) -> None:
    mock_insert = AsyncMock(return_value={"id": 1})
    with patch("app.observability.chatlog.insert", mock_insert):
        resp = _post(client, api_key)
    _, row = mock_insert.await_args.args
    assert row["id"] == resp.headers["x-conversation-id"]
    assert set(row) == {"id", "session_id", "latency_ms", "events"}
```

- [ ] **Step 3: Run to verify failure**

Run: `pytest tests/test_chatlog.py -k "row_id or conversation_id" -v`
Expected: FAIL (`flush() takes 0 positional arguments`, and `KeyError: 'id'`).

- [ ] **Step 4: Implement `flush(row_id: str | None = None)` and pass `ctx.conversation_id` from `_run_turn`**

`"id"` is added to the row only when `row_id` is truthy.

- [ ] **Step 5: Run to verify pass**

Run: `pytest tests/test_chatlog.py -q`
Expected: the three new tests pass; only the two known failures remain.

- [ ] **Step 6: Commit**

```bash
git add app/observability/chatlog.py app/routes/chat.py tests/conftest.py tests/test_chatlog.py
git commit -m "feat(chatlog): chat_logs row id is the conversation id"
```

---

### Task 2: Redact quote tokens for logging (spec A3)

**Files:**
- Modify: `app/pipeline/line_render.py`, `tests/test_line_render.py`

**Interfaces:**
- Produces: `def redact_quote_tokens(messages: list[dict[str, Any]]) -> list[dict[str, Any]]`. Returns a deep copy in which, for every dict anywhere in the structure that has a string `uri`, the value of each `t` query parameter is replaced by `REDACTED`. The input is not modified.

- [ ] **Step 1: Write the failing tests in `tests/test_line_render.py`**

```python
from app.pipeline.line_render import redact_quote_tokens


def _flex(uri: str) -> dict[str, Any]:
    button = {"type": "button", "action": {"type": "uri", "label": "ขอใบเสนอราคา", "uri": uri}}
    footer = {"type": "box", "contents": [{"type": "box", "contents": [button]}]}
    return {"type": "flex", "altText": "x", "contents": {"type": "carousel", "contents": [
        {"type": "bubble", "footer": footer}]}}


def test_redact_replaces_only_the_token() -> None:
    uri = "https://example.test/th/quote?t=v1.SECRET&utm_source=lineoa&utm_medium=chatbot&utm_content=plan_card"
    out = redact_quote_tokens([{"type": "text", "text": "hi"}, _flex(uri)])
    assert out[0] == {"type": "text", "text": "hi"}
    logged = out[1]["contents"]["contents"][0]["footer"]["contents"][0]["contents"][0]["action"]["uri"]
    assert logged == (
        "https://example.test/th/quote?t=REDACTED&utm_source=lineoa&utm_medium=chatbot&utm_content=plan_card"
    )


def test_redact_token_in_any_position() -> None:
    out = redact_quote_tokens([_flex("https://example.test/en/quote?utm_source=lineoa&t=v1.SECRET")])
    assert "SECRET" not in json.dumps(out)
    assert "t=REDACTED" in json.dumps(out)


def test_redact_does_not_mutate_the_reply() -> None:
    msgs = [_flex("https://example.test/th/quote?t=v1.SECRET")]
    redact_quote_tokens(msgs)
    assert "v1.SECRET" in json.dumps(msgs)


def test_redact_leaves_other_uris_and_shapes_alone() -> None:
    msgs = [_flex("https://example.test/th/quote"), {"type": "text", "text": "t=keep"},
            {"quickReply": {"items": [{"action": {"type": "message", "text": "x"}}]}}]
    assert redact_quote_tokens(msgs) == msgs
    assert redact_quote_tokens([]) == []
```

Add `import json` and `from typing import Any` to the test file if they are missing.

- [ ] **Step 2: Run to verify failure**

Run: `pytest tests/test_line_render.py -k redact -v`
Expected: FAIL with `ImportError: cannot import name 'redact_quote_tokens'`.

- [ ] **Step 3: Implement `redact_quote_tokens` in `app/pipeline/line_render.py`**

Parse and rebuild the query with `urllib.parse` (`urlsplit`, `parse_qsl(keep_blank_values=True)`, `urlencode`, `urlunsplit`) so parameter order and the other values are preserved.

- [ ] **Step 4: Run to verify pass**

Run: `pytest tests/test_line_render.py -q`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add app/pipeline/line_render.py tests/test_line_render.py
git commit -m "feat(line): redact quote tokens for logging"
```

---

### Task 3: The LINE route logs `line_reply` and owns the flush (spec A2, A3, A4)

**Files:**
- Modify: `app/routes/chat.py` (`_run_turn` signature and `finally`), `app/routes/chat_line.py`
- Create: `tests/test_chat_line_log.py`

**Interfaces:**
- Consumes: `chatlog.flush(row_id)` (Task 1), `redact_quote_tokens` (Task 2), `chat_log_on` fixture.
- Produces: `async def _run_turn(messages, ctx, *, flush_log: bool = True)`. Event `line_reply` with data `{"status": "ok" | "failed", "error_type": str | None, "messages": list, "metadata_in": dict | None, "metadata_out": dict | None}`.

- [ ] **Step 1: Write the failing tests in `tests/test_chat_line_log.py`**

Reuse `HEADERS`, `PLAN_ID`, `_post`, `_body` and `_uris_in` by importing them from `tests.test_chat_line`. A local helper runs one request with the insert mocked and returns `(response, row)`:

```python
def _logged(client: TestClient, body: Any, **patches: Any) -> tuple[Response, dict[str, Any]]:
    mock_insert = AsyncMock(return_value={"id": 1})
    with ExitStack() as stack:
        stack.enter_context(patch("app.observability.chatlog.insert", mock_insert))
        for target, value in patches.items():
            stack.enter_context(patch(target.replace("__", "."), value))
        resp = _post(client, body)
    rows = [c.args[1] for c in mock_insert.await_args_list if c.args[0] == "chat_logs"]
    assert len(rows) == 1, "exactly one chat_logs row per LINE turn"
    return resp, rows[0]


def _reply_event(row: dict[str, Any]) -> dict[str, Any]:
    assert row["events"][-1]["event"] == "line_reply"
    assert row["events"][-1]["stage"] is None
    return row["events"][-1]["data"]
```

Tests (all take `client` and `chat_log_on`):

```python
def test_line_row_id_and_reply_event(client, chat_log_on) -> None:
    resp, row = _logged(client, _body("OPD คืออะไร"))
    body = resp.json()
    assert row["id"] == body["conversation_id"]
    assert row["session_id"] == body["session_id"]
    data = _reply_event(row)
    assert data == {"status": "ok", "error_type": None, "messages": body["messages"],
                    "metadata_in": None, "metadata_out": body["metadata"]}
    assert [e["data"]["value"] for e in row["events"] if e["event"] == "channel"] == ["line"]


def test_quote_token_is_redacted_in_the_row_only(client, chat_log_on, monkeypatch) -> None:
    monkeypatch.setattr(settings, "line_quote_url", "https://example.test/th/quote")
    md = {"product_line": "employee", "filters": {"headcount": 7},
          "plans": [{"ordinal": "1", "plan_id": PLAN_ID, "company": "AXA", "name": "แผน A"}]}
    body = {**_body("ขอใบเสนอราคา", metadata=md), "user_id": "Usecret-line-user-1"}
    resp, row = _logged(client, body, app__routes__chat__classify=AsyncMock(
        return_value=RouterOutput(intent=Intent.GET_QUOTE)))
    sent = [d["uri"] for m in resp.json()["messages"] if m["type"] == "flex" for d in _uris_in(m["contents"])]
    token = parse_qs(urlparse(sent[0]).query)["t"][0]
    assert token != "REDACTED"                       # the caller still gets the real link
    dumped = json.dumps(row, ensure_ascii=False)
    assert token not in dumped
    assert "t=REDACTED" in dumped
    assert "Usecret-line-user-1" not in dumped       # the LINE user id is never logged
    data = _reply_event(row)
    assert data["metadata_in"]["filters"]["headcount"] == 7
    assert "intent" not in data["metadata_in"]       # validated state, not the raw body
    assert data["metadata_out"]["is_get_quote"] is True


def test_partial_answer_logs_failed_reply(client, chat_log_on) -> None:
    async def _half(_m: object, **_kw: object) -> AsyncIterator[bytes]:
        yield b"half"
        raise RuntimeError("boom")
    resp, row = _logged(client, _body(), app__routes__chat__stream_answer=_half)
    data = _reply_event(row)
    assert (data["status"], data["error_type"]) == ("failed", "PartialAnswer")
    assert data["messages"] == resp.json()["messages"] == [{"type": "text", "text": canned.MAIN_FAILURE_MESSAGE}]


def test_render_crash_still_writes_the_row(client, chat_log_on) -> None:
    resp, row = _logged(client, _body(), app__routes__chat_line__render=Mock(side_effect=RuntimeError("boom")))
    assert resp.status_code == 200
    data = _reply_event(row)
    assert (data["status"], data["error_type"]) == ("failed", "RuntimeError")


def test_flush_error_never_changes_the_reply(client, chat_log_on) -> None:
    with patch("app.observability.chatlog.insert", AsyncMock(side_effect=RuntimeError("db down"))):
        r = _post(client, _body())
    assert r.status_code == 200 and r.json()["messages"][0]["text"] == "ok"


def test_rejected_requests_write_no_row(client, chat_log_on) -> None:
    mock_insert = AsyncMock(return_value={"id": 1})
    with patch("app.observability.chatlog.insert", mock_insert):
        assert client.post("/api/chat/line", json=_body()).status_code == 401
        assert _post(client, {"user_id": "U1"}).status_code == 400
    assert not [c for c in mock_insert.await_args_list if c.args[0] == "chat_logs"]


def test_disabled_chat_log_writes_nothing(client) -> None:
    mock_insert = AsyncMock(return_value={"id": 1})
    with patch("app.observability.chatlog.insert", mock_insert):
        assert _post(client, _body()).status_code == 200
    assert not [c for c in mock_insert.await_args_list if c.args[0] == "chat_logs"]


def test_web_route_still_flushes_inside_the_turn(client, api_key, chat_log_on) -> None:
    mock_insert = AsyncMock(return_value={"id": 1})
    with patch("app.observability.chatlog.insert", mock_insert):
        resp = client.post("/api/chat", headers={"X-API-Key": api_key},
                           json={"messages": [{"role": "user", "content": "x"}]})
    rows = [c.args[1] for c in mock_insert.await_args_list if c.args[0] == "chat_logs"]
    assert len(rows) == 1 and resp.status_code == 200
    assert "line_reply" not in [e["event"] for e in rows[0]["events"]]
    assert rows[0]["events"][-1]["event"] == "turn_end"
```

If `PERSIST_TRANSCRIPTS` is on in the test settings, the `conversations` insert goes through a different module path and is not counted by these filters; if it shares `app.observability.chatlog.insert`, the `c.args[0] == "chat_logs"` filter already excludes it.

- [ ] **Step 2: Run to verify failure**

Run: `pytest tests/test_chat_line_log.py -v`
Expected: FAIL. The LINE tests fail on `row["events"][-1]["event"] == "line_reply"` (last event is `turn_end`).

- [ ] **Step 3: Add `flush_log` to `_run_turn` in `app/routes/chat.py`**

Signature `async def _run_turn(messages, ctx, *, flush_log: bool = True)`. In the `finally` block the transcript persist is unchanged; the `chatlog.flush(ctx.conversation_id)` call runs only when `flush_log` is true.

- [ ] **Step 4: Restructure the tail of `chat_line` in `app/routes/chat_line.py`**

- Call `_run_turn(inject_state(messages, parsed.metadata), ctx, flush_log=False)`.
- Keep the existing computation of `line_messages`, `meta` and `error_type`. After it, settle the final reply in one place: on success `(line_messages, meta, "ok", None)`; on failure `([apology message], build_metadata(ctx, "", parsed.metadata), "failed", error_type)`.
- Then emit and flush, inside a `try`/`finally` that starts before `_run_turn` is drained so the flush runs on every path that built a `ctx`:

```python
chatlog.event(
    "line_reply",
    status=status,
    error_type=error_type_or_none,
    messages=redact_quote_tokens(final_messages),
    metadata_in=parsed.metadata.model_dump(mode="json") if parsed.metadata else None,
    metadata_out=final_metadata,
)
```

- The flush is `await chatlog.flush(ctx.conversation_id)` wrapped in `try/except Exception` that logs a warning with `extra={"op": "chat.line.logFlushFailed"}` and continues.
- If computing the failure metadata itself raises, log `metadata_out=None` and still return the apology with `metadata=None`.
- The existing `logger.error("LINE turn failed", ...)` line stays.

- [ ] **Step 5: Run to verify pass**

Run: `pytest tests/test_chat_line_log.py tests/test_chat_line.py tests/test_chat_line_ctx.py tests/test_chatlog.py -q`
Expected: all pass except the two known `test_chatlog.py` failures.

- [ ] **Step 6: Run the whole suite and the linters**

Run: `pytest -q`
Expected: 3 failed (the known ones), everything else passed.

Run: `ruff check app tests/test_chat_line_log.py tests/test_line_render.py tests/test_chatlog.py` and `mypy app`
Expected: no new errors compared with `develop` (51 and 7 before this branch, none in the files touched here).

- [ ] **Step 7: Commit**

```bash
git add app/routes/chat.py app/routes/chat_line.py tests/test_chat_line_log.py
git commit -m "feat(line): log the LINE reply and state as a line_reply event"
```

---

### Task 4: Docs and staging check

**Files:**
- Modify: `docs/chat-turn-flow/README.md` (step 16, "Flush the chat log"), `docs/line-chat-api/README.md` (add a short "What is logged" section before "Errors"), `DEPLOY.md` (the `CHAT_LOG_ENABLED` row and the post-deploy checklist line about `X-Conversation-Id`)

- [ ] **Step 1: Update the docs**

- Step 16: the row's `id` is the turn's `conversation_id`; LINE turns end with a `line_reply` event, flushed by the LINE route after rendering.
- LINE API doc: list the five `line_reply` keys; state that quote links are logged with `t=REDACTED` and that `user_id` is not logged; state that rejected requests (401, 400, 413, 429) write no row.
- `DEPLOY.md`: the row is keyed by `X-Session-Id` and its `id` equals `X-Conversation-Id`.

- [ ] **Step 2: Commit and open the PR against `develop`**

```bash
git add docs DEPLOY.md
git commit -m "docs: chat_logs row id and the line_reply event"
```

The PR description links the spec and repeats the Global Constraints.

- [ ] **Step 3: Check on staging before release**

After `develop` deploys to staging, send one `/api/chat` turn and one `/api/chat/line` turn. For each, paste the returned conversation id into the log viewer's conversation_id box with staging selected.
Expected: both turns load. The LINE turn's last event is `line_reply`, and any quote link in it reads `t=REDACTED`.
A turn that does not load means the insert is being rejected; do not release until it loads.
