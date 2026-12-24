# Galaxy Brain · Phase 2 review

Checked 23 December 2026 with GitHub GraphQL as [akashjha18](https://github.com/akashjha18). No Phase 2 replies published. The earlier Prisma draft remains on hold.

Both published Supabase comments are visible. [Historical corrections](https://github.com/supabase/supabase/discussions/55767#discussioncomment-20654694) and [rental inventory](https://github.com/supabase/supabase/discussions/55728#discussioncomment-20654697) each had zero replies and neither was marked as an answer. [Galaxy Brain](https://github.com/akashjha18?tab=achievements) was not displayed. Two qualifying marks remain if there is no earlier credit. Public data does not provide a definitive lifetime counter.

## 20 new questions

I searched from November 15 onward. All 20 are public, open, unlocked, answerable and have no marked answer. Comments count top-level replies. Some already contain useful partial or complete advice, so only the first five have drafts. The rest are held to avoid repeating work. No GitHub Community threads or previous shortlist entries are included.

The sample column counts marked answers among eligible discussion categories in each repository’s 50 newest discussions, restricted to posts since October 1. These counts include open and closed threads. They measure activity, not the chances of credit or who marked an answer. Some samples are small. No individual achievement credit is guaranteed.

| ID | Discussion | Posted (MM-DD) | Comments | Sample | Topic and disposition |
|---|---|---|---:|---:|---|
| P2-1 | [ServiceNow/sdk #160](https://github.com/ServiceNow/sdk/discussions/160) | 12-09 | 0 | 8/17 | Claims metadata round trip |
| P2-2 | [Kludex/starlette #3805](https://github.com/Kludex/starlette/discussions/3805) | 11-28 | 1 | 6/50 | WebSocket URL prefixes |
| P2-3 | [SkillBridge-Education/skillbridge-backend #57](https://github.com/SkillBridge-Education/skillbridge-backend/discussions/57) | 11-28 | 3 | 2/5 | Stale retries deleting a newer claim |
| P2-4 | [vuejs/core #16751](https://github.com/orgs/vuejs/discussions/16751) | 12-20 | 2 | 1/4 | Back navigation and ad attribution |
| P2-5 | [encode/httpx #3953](https://github.com/encode/httpx/discussions/3953) | 12-18 | 4 | 1/46 | Multipart body longer than declared |
| 6 | [SkillBridge-Education/skillbridge-backend #58](https://github.com/SkillBridge-Education/skillbridge-backend/discussions/58) | 11-28 | 2 | 2/5 | Prisma session settlement. Conditional writes and retries already covered. |
| 7 | [ServiceNow/sdk #158](https://github.com/ServiceNow/sdk/discussions/158) | 12-03 | 1 | 8/17 | SDK auth alias ignored. Needs an instance to validate the source pull. |
| 8 | [ServiceNow/sdk #163](https://github.com/ServiceNow/sdk/discussions/163) | 12-21 | 1 | 8/17 | Widget TS213. The current reply traces the parser check. |
| 9 | [renovatebot/renovate #49121](https://github.com/renovatebot/renovate/discussions/49121) | 12-21 | 1 | 10/38 | Docker digest stability. Author wants maintainer confirmation. |
| 10 | [renovatebot/renovate #48751](https://github.com/renovatebot/renovate/discussions/48751) | 12-09 | 2 | 10/38 | Python lockfile regeneration. Wait for the exact failing header. |
| 11 | [cybertec-postgresql/pgwatch #1710](https://github.com/cybertec-postgresql/pgwatch/discussions/1710) | 12-21 | 2 | 2/4 | Docker Compose and PL/Python. Await package policy output. |
| 12 | [ServiceNow/sdk #157](https://github.com/ServiceNow/sdk/discussions/157) | 12-03 | 1 | 8/17 | SSO in the dev server. Needs a matching identity provider setup. |
| 13 | [supabase/supabase #55554](https://github.com/orgs/supabase/discussions/55554) | 12-19 | 3 | 3/36 | PostgreSQL function ownership. The current role and schema grants need verification. |
| 14 | [encode/httpcore #1133](https://github.com/encode/httpcore/discussions/1133) | 12-10 | 1 | 1/14 | TLS cancellation cleanup. An independent reproduction is already posted. |
| 15 | [pydantic/httpx2 #1422](https://github.com/pydantic/httpx2/discussions/1422) | 12-17 | 2 | 16/36 | Cancelled HTTP connection. Existing tests cover additional backends. |
| 16 | [pydantic/httpx2 #1364](https://github.com/pydantic/httpx2/discussions/1364) | 11-25 | 2 | 16/36 | One-shot upload replay. A draft PR is under discussion. |
| 17 | [pydantic/httpx2 #1398](https://github.com/pydantic/httpx2/discussions/1398) | 12-06 | 1 | 16/36 | HTTP/2 stream allocation. Existing reply covers the locking diagnosis. |
| 18 | [pydantic/httpx2 #1426](https://github.com/pydantic/httpx2/discussions/1426) | 12-22 | 2 | 16/36 | IDNA hostname decoding. Current code already tested in replies. |
| 19 | [withastro/community-support #16](https://github.com/withastro/community-support/discussions/16) | 11-19 | 2 | 4/8 | Astro remark pipeline. Shared configuration and integration alternatives covered. |
| 20 | [Kludex/uvicorn #3277](https://github.com/Kludex/uvicorn/discussions/3277) | 12-04 | 1 | 3/26 | Uvicorn h11 state error. A code trace is already present. |

## Review and test notes

- **P2-1** has no replies. Node 24.12.0 ran the published 4.14.4 plugin’s toShape and toRecord functions with stubbed SDK dependencies. No live install, plugin upgrade or platform claim was tested.
- **P2-2** adds the missing combination of a base path and a leading slash. Tested the released client and the [proposed join expression](https://github.com/ibondarenko1/starlette/commit/febf99e91eb6ef968bd1c9af27fe518e4db8e822) on Python 3.12.3. The full patch was not installed.
- **P2-3** addresses the lease proposal in a reply. The original endpoint was not deployed. PostgreSQL 19 in PGlite ran the cleanup and completion predicates sequentially after simulating takeover. A stale attempt affected zero rows with the guard. The current owner could still complete.
- **P2-4** uses Vue Router 4.6.5 memory history. The naive guard rewrote B to A. A plain object retained B on an untagged route and dropped the old click ID on a new UTM-only entry. No real browser storage, Pinia persistence or ad platform was tested.
- **P2-5** reproduces the opposite length discrepancy from the newline example on Windows. Lowest priority given the existing replies and HTTPX’s maintenance status. No HTTP request was sent.

## Project rules

I screened the published contribution and AI guidance. The shortlisted projects had no identified blanket ban on AI-assisted replies. Human review is still needed, and all drafts name Codex. FastAPI was excluded from the drafts because its [maintainer guidance](https://tiangolo.com/open-source/contributing/#automated-code-and-ai) asks people to avoid pasting generated comments. GitHub’s [organization discussion model](https://docs.github.com/en/discussions/quickstart) explains the shared Vue and Supabase repository boards.

- [ServiceNow SDK](https://github.com/ServiceNow/sdk) and [Vue](https://github.com/vuejs/core) had no separate reply-specific disclosure rule in the materials found. [SkillBridge](https://github.com/SkillBridge-Education/skillbridge-backend/blob/HEAD/CONTRIBUTING.md) also publishes [agent guidance](https://github.com/SkillBridge-Education/skillbridge-backend/blob/HEAD/AGENTS.md).
- [Starlette](https://github.com/Kludex/starlette/blob/HEAD/AI_POLICY.md) and [Uvicorn](https://github.com/Kludex/uvicorn/blob/HEAD/AI_POLICY.md) permit assisted contributions and discourage duplicate PRs. [HTTPX](https://github.com/encode/httpx/blob/HEAD/.github/CONTRIBUTING.md) requests small reproductions and warns of limited support.
- [pgwatch](https://github.com/cybertec-postgresql/pgwatch/blob/HEAD/AI_POLICY.md) explicitly requires naming the tool in each assisted interaction. Also screened [Renovate](https://github.com/renovatebot/renovate/blob/main/.github/contributing.md), [Supabase](https://github.com/supabase/supabase/blob/master/CONTRIBUTING.md), [HTTPcore](https://github.com/encode/httpcore), [HTTPX2](https://github.com/pydantic/httpx2/blob/HEAD/AGENTS.md) and [Astro community support](https://github.com/withastro/community-support). No reply is proposed for those threads.

## Five proposed replies

### [P2-1 · ServiceNow/sdk #160](https://github.com/ServiceNow/sdk/discussions/160)

One detail for the repro in 4.14.4: if the first two slots in `;;com.snc.best_practice.incident.j;` are redacted, keep them populated in the test fixture. The reader checks timestamp and owner scope before it builds the record.

I exercised the published [claims plugin](https://www.npmjs.com/package/@servicenow/sdk-build-plugins/v/4.14.4) with a stubbed SDK context. With a valid four-field fixture, appending a fifth field by hand still produced the same record properties. The reader splits the string and only binds four values.

I’d test the compatibility change with these two inputs:

```text
12345;global;com.snc.best_practice.incident.j;
12345;global;com.snc.best_practice.incident.j;;com.snc.best_practice.incident.jakarta
```

The first should remain readable. For the second, assert that the version stays empty and the full name survives both transform and build. The double semicolon matters here. I couldn’t verify how an instance uses the field during upgrades.

*AI-assisted with Codex. Tested the plugin locally with stubs.*

### [P2-2 · Kludex/starlette #3805](https://github.com/Kludex/starlette/discussions/3805)

One more case for the [patch](https://github.com/ibondarenko1/starlette/commit/febf99e91eb6ef968bd1c9af27fe518e4db8e822) is a base URL with a path **and** a leading slash on the request. HTTPX2 and `urljoin` treat that combination differently.

On Starlette 1.10.0 with HTTPX2 2.16.2, using your app with the WebSocket route changed to `/base/room`, I got:

```python
from urllib.parse import urljoin

with TestClient(app, base_url="https://app.example.org:8443/base/") as client:
    base = client.base_url.copy_with(scheme="wss")
    print(urljoin(str(base), "/room"))  # wss://app.example.org:8443/room
    url = client.build_request("GET", "/room").url.copy_with(scheme="wss")
    with client.websocket_connect(str(url)) as ws:
        print(ws.receive_text())  # wss://app.example.org:8443/base/room
```

If the goal is parity with `client.get("/room")`, I’d add this case next to the existing `room?page=2` test. If a leading slash should reset to the origin root, the [join behavior](https://docs.python.org/3/library/urllib.parse.html#urllib.parse.urljoin) deserves an explicit test too.

*AI-assisted with Codex. Tested locally against the released client and the patch’s URL expression.*

### [P2-3 · SkillBridge-Education/skillbridge-backend #57](https://github.com/SkillBridge-Education/skillbridge-backend/discussions/57)

There’s a race in the lease-based example above. A claims the key, pauses, and B reclaims it after the timeout. If A then fails, its cleanup can delete B’s `IN_PROGRESS` row.

Give each successful claim a fresh owner token. Replace it atomically on takeover. Here’s the database test I’d add, using A and B as stand-ins for unique attempt IDs:

```sql
CREATE TEMP TABLE job (id int PRIMARY KEY, owner text, status text);
INSERT INTO job VALUES (1, 'A', 'IN_PROGRESS');
-- Simulate a successful takeover after the lease expires.
UPDATE job SET owner = 'B' WHERE id = 1 AND owner = 'A';

DELETE FROM job
WHERE id = 1 AND status = 'IN_PROGRESS' AND owner = 'A'
RETURNING id;
```

That returns zero rows. Without the owner condition, it deletes B’s claim. Apply the same condition to the completion update. If that update affects zero rows, throw inside the transaction that created the organization so the stale worker’s changes roll back.

This is specific to reclaimable leases. The single-transaction approach earlier in the thread avoids the separate takeover step.

[PostgreSQL DELETE and RETURNING](https://www.postgresql.org/docs/current/sql-delete.html)

*AI-assisted with Codex. Tested the interleaved statements in PGlite, without concurrent Prisma clients.*

### [P2-4 · vuejs/core #16751](https://github.com/orgs/vuejs/discussions/16751)

I’d test the Back button before putting capture in a global router guard. With Vue Router 4.6.5 memory history, I navigated from `/?gclid=A` to `/privacy` to `/?gclid=B`, then went back two entries. A guard that saves every nonempty click ID changed B back to A, even though there was no new ad click.

If ads open a fresh document, capture once at startup after the router is ready. For example, with a Pinia store whose `lastTouch` is already restored:

```js
await router.isReady()
const q = router.currentRoute.value.query
const touch = {}
for (const k of ['utm_source', 'utm_medium', 'utm_campaign', 'gclid']) {
  if (typeof q[k] === 'string' && q[k].trim()) touch[k] = q[k].trim()
}
if (Object.keys(touch).length) store.lastTouch = touch
```

A new campaign replaces the whole object so a UTM-only visit can’t inherit an old click ID. An untagged visit leaves the restored record alone. For real campaign entries within the SPA, call the same capture logic explicitly at that entry point. Reloading an old tagged URL can still recapture it.

[Vue Router navigation guards](https://router.vuejs.org/guide/advanced/navigation-guards.html)

*AI-assisted with Codex. Tested with memory history and a plain store object.*

### [P2-5 · encode/httpx #3953](https://github.com/encode/httpx/discussions/3953)

There’s a second way to reproduce this without CRLF or a platform-specific newline setting. A text wrapper can decode the file using one encoding before HTTPX encodes the resulting string as UTF-8.

```python
import tempfile
import httpx

with tempfile.NamedTemporaryFile(mode="w+", encoding="latin-1", newline="") as f:
    f.write("caf\xe9")
    f.flush()
    f.seek(0)
    req = httpx.Request("POST", "https://example.org",
                        files={"file": ("t.txt", f, "text/plain")})
    body = b"".join(req.stream)
    print(len(body) - int(req.headers["Content-Length"]))
```

On Python 3.12 and HTTPX 0.29.0 this printed `1`. The streamed body was **longer** than declared. Using `mode="w+b"` and writing `b"caf\xe9"` gave `0` and preserved the original bytes.

I’d include this alongside the shorter-body test so a newline-only fix can’t pass both. No network request is needed.

[HTTPX multipart implementation](https://github.com/encode/httpx/blob/HEAD/httpx/_multipart.py)

*AI-assisted with Codex. Tested locally on Windows.*
