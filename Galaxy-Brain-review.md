# GitHub Discussions review for [akashjha18](https://github.com/akashjha18)

Checked 23 December 2026 at 14:05 IST. All 15 public Q&A pages showed Unanswered. That means nobody had marked an answer. Every question already had replies. Counts below include nested replies. No posts, reactions or other public changes were made.

The GitHub connector authenticated as akashjha18. The public profile lists ten repositories. [Local RAG](https://github.com/akashjha18/-local-rag), Spendly and Folio show experience with Python, FastAPI and JavaScript. The library project lists PHP and MySQL. I prioritized reproducible Python, Node and database problems. The public sample gives less evidence of production AWS or Kubernetes expertise. I also screened Docker, K3s, Argo CD, Actions runner, AWS CDK, pnpm, Airflow and Next.js boards. Older, vendor-only and already resolved topics were less promising.

## Progress

The [achievement page](https://github.com/akashjha18?tab=achievements) shows Pull Shark ×2, YOLO and Quickdraw. Galaxy Brain was absent. A [public search](https://github.com/search?q=commenter%3Aakashjha18+is%3Aanswered&type=discussions) returned zero matches. Search indexing and profile visibility limit that evidence. There is no verified lifetime counter here. This review produced zero submissions and zero accepted answers. Plan for two qualifying acceptances for the base badge, assuming no earlier credit. See the [GitHub Community clarification](https://github.com/orgs/community/discussions/18796). GitHub Community itself was excluded.

Supabase’s repository links resolve to its organization board. [GitHub explains how both views share a source repository](https://docs.github.com/en/discussions/quickstart). These are candidates based on public visibility and answer support. GitHub does not confirm individual badge credit in advance.

## Review notes

| Draft | Posted | Replies | Local verification |
|---|---|---:|---|
| 1 | Dec 23 | 1 | PGlite 0.6.4, PostgreSQL 19.0. Synthetic table and audit trigger. Stale retry returned no row, current 101, history count 1. |
| 2 | Nov 12 | 3 | Python 3.12 and Textual 8.2.8 headless. Observed `[(1, False)]`. Queued callback only. No real thread or run_test trial. Author already thanked a responder. Use only if the cancellation gap still matters. |
| 3 | Dec 21 | 3 | Node 24.12.0 with mocked fetch returned `200 4`, `200 0`, `401 42501`. No live credentials, Next.js instance or confirmed cause. |
| 4 | Dec 22 | 2 | PGlite fixture with the proposed keys. Two add-ons succeeded. Duplicate size and incorrect kind failed with 23505 and 23503. No Prisma client generation or deployment. |
| 5 | Dec 22 | 3 | PGlite returned 8, −2 and 20 for adjacent, overlapping and empty cases. No concurrent reservation test. |

## Contribution rules

- [Supabase](https://github.com/supabase/supabase/blob/master/CONTRIBUTING.md) links a [conduct code](https://github.com/supabase/.github/blob/main/CODE_OF_CONDUCT.md) and [agent guidance for docs](https://github.com/supabase/supabase/blob/master/apps/docs/CONTRIBUTING.md). I found no separate AI rule for Q&A replies there. Keep each follow-up specific and disclose assistance.
- [Prisma ORM](https://github.com/prisma/orm/blob/main/CONTRIBUTING.md) emphasizes verification and has agent instructions for PRs. No separate Q&A ban found. Draft 4 assumes PostgreSQL and the earlier model names.
- [Textual contribution guide](https://github.com/Textualize/textual/blob/main/CONTRIBUTING.md) and [current AI policy](https://github.com/Textualize/textual/blob/main/AI_POLICY.md) require human-written text before assisted reply text. **Draft 2 needs your own opening before it can be posted.** Approval alone will not supply it.
- [FastAPI](https://fastapi.tiangolo.com/contributing/) links the [maintainer’s policy](https://tiangolo.com/open-source/contributing/#automated-code-and-ai) against pasting generated comments. All five FastAPI threads below also have substantive replies. Skip them.

## Ten additional questions screened

| Discussion | Date | Replies | Why hold off |
|---|---|---:|---|
| [Supabase #55759](https://github.com/orgs/supabase/discussions/55759) | Dec 23 | 3 | Native backup scope, managed schemas and the TLS follow-up already covered. |
| [Supabase #55717](https://github.com/orgs/supabase/discussions/55717) | Dec 22 | 4 | Disk usage differs from relation size. Only the provider can confirm the missing allocation. |
| [Supabase #55676](https://github.com/orgs/supabase/discussions/55676) | Dec 22 | 3 | A support ticket already covers the unexplained size gap. A local theory cannot establish the hosted cause. |
| [Supabase #55705](https://github.com/orgs/supabase/discussions/55705) | Dec 22 | 6 | Existing replies distinguish project transfer from a clean export for production. |
| [Supabase #55710](https://github.com/orgs/supabase/discussions/55710) | Dec 22 | 7 | Author is testing the moderation and ownership solution. Cross-device identity already addressed. |
| [FastAPI #16995](https://github.com/fastapi/fastapi/discussions/16995) | Dec 21 | 3 | [Encoder](https://github.com/fastapi/fastapi/blob/master/fastapi/encoders.py) returns the raw regex pattern. Bytes and workarounds already discussed. |
| [FastAPI #16994](https://github.com/fastapi/fastapi/discussions/16994) | Dec 21 | 4 | [SSE producer ordering](https://github.com/fastapi/fastapi/blob/master/fastapi/routing.py) has timing-dependent reports. Another unmeasured claim would add little. |
| [FastAPI #16989](https://github.com/fastapi/fastapi/discussions/16989) | Dec 20 | 3 | Router lifespan merging, nesting and lifespan migration already explained. |
| [FastAPI #16987](https://github.com/fastapi/fastapi/discussions/16987) | Dec 20 | 5 | [Dependency cache](https://github.com/fastapi/fastapi/blob/master/fastapi/dependencies/utils.py) keys need hashable components. Replies address mutable dataclasses. |
| [FastAPI #16981](https://github.com/fastapi/fastapi/discussions/16981) | Dec 19 | 5 | Separate Query instances and both route registration orders already discussed with the author. |

## Proposed replies

Review individually and recheck for new answers before posting. The following drafts include AI disclosure. No publishing permission has been given.

## 1 · [Supabase #55767 — Corrections to daily values](https://github.com/orgs/supabase/discussions/55767)

One retry case I’d add to the trigger design above is a job that finishes out of order. Job A fetches 100, job B fetches a correction to 101 and commits first, then A retries its write. An unconditional upsert brings 100 back and creates a misleading second correction.

If the source has a monotonic revision number, use that for ordering. Otherwise, if you trust retrieval order, capture `retrieved_at` when you fetch and reuse it on retries. Here’s a test with the table and history trigger from the earlier reply, in an empty test database. Run the statement three times, changing the value and UTC hour from `(100, 10)` to `(101, 11)` and back to `(100, 10)`.

```sql
INSERT INTO official_values AS v
  (country_code, indicator_code, effective_date, value,
   source_name, source_url, retrieved_at)
VALUES ('CL','UF','2026-12-23',100,'test','https://example.org',
        '2026-12-23 10:00:00+00')
ON CONFLICT (country_code, indicator_code, effective_date)
DO UPDATE SET value = excluded.value,
              source_name = excluded.source_name,
              source_url = excluded.source_url,
              retrieved_at = excluded.retrieved_at
WHERE excluded.retrieved_at > v.retrieved_at
RETURNING value;
```

Expect 100, 101, then zero rows returned. The current row should still be 101 with one history entry. Advance the timestamp even on a newer observation of the same value so an intermediate retry cannot slip in. If timestamps can tie with different values, flag those for reconciliation. Retrieval time alone can’t detect a stale upstream cache.

[PostgreSQL documents the condition and RETURNING behavior here.](https://www.postgresql.org/docs/current/sql-insert.html)


*AI-assisted with Codex.*

## 2 · [Textual #6760 — Cancellation before worker cleanup](https://github.com/Textualize/textual/discussions/6760)

There’s a timing gap worth testing in your direct cancellation case. A result callback can already be queued when you call `task.cancel()`. It can run before Textual reaches `workers.cancel_all()`, while the worker still looks live.

If you own the task running `run_async()`, you can check that task in the final synchronous UI callback. Here’s a small reproducer for Python 3.11+ and Textual 8.2.8. Save it as `gate.py` and run `python gate.py`.

```python
import asyncio
from textual.app import App

async def main():
    ready = asyncio.Event()

    class Demo(App):
        def on_mount(self):
            self.worker_ref = self.run_worker(asyncio.sleep(60))
            self.call_after_refresh(ready.set)

    app = Demo()
    owner = asyncio.create_task(app.run_async(headless=True))
    await ready.wait()
    worker = app.worker_ref

    log = []
    def apply():
        log.append((owner.cancelling(), worker.is_cancelled))
        if owner.cancelling() or owner.done() or worker.is_cancelled:
            return
        log.append("published")

    asyncio.get_running_loop().call_soon(apply)
    owner.cancel()
    try:
        await owner
    except asyncio.CancelledError:
        pass
    print(log)

asyncio.run(main())
```

In a headless test with Textual 8.2.8 the result was `[(1, False)]` and no `published`. If you see `[(1, True)]`, cleanup has already reached the worker. Keep the normal exit checks from above. This only addresses cancellation of the particular task you hold. With `run_test()`, the context manager runs a separate message task, so checking the test task won’t give the same guarantee. For that case, revoke an application-owned flag synchronously wherever you initiate shutdown. This doesn’t provide a hook for cancellation initiated elsewhere.

[Task.cancelling()](https://docs.python.org/3/library/asyncio-task.html#asyncio.Task.cancelling) · [Textual 8.2.8 lifecycle](https://github.com/Textualize/textual/blob/v8.2.8/src/textual/app.py#L3465)


*AI-assisted with Codex.*

## 3 · [Supabase #55662 — Next.js pricing page returns 401](https://github.com/orgs/supabase/discussions/55662)

Before changing the table grants, I’d try one request without Next.js or a saved user session. That will tell you whether the public pricing page can load with just the project’s publishable key.

On Windows with Node 22+, save this as `probe.mjs` in the project root. Use the variable names from your own client and a hosted project URL. Keep the key local.

```js
const url = new URL(process.env.NEXT_PUBLIC_SUPABASE_URL)
const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY
if (!key?.startsWith('sb_publishable_') || url.protocol !== 'https:') {
  throw Error('Check the project URL and publishable key')
}
const res = await fetch(new URL('/rest/v1/plans?select=plan_code', url), {
  headers: { apikey: key }, redirect: 'error'
})
const body = await res.json()
console.log(res.status, Array.isArray(body) ? body.length : body.code ?? body.message)
```

Run `node --env-file=.env.local probe.mjs`. For your four public plans the expected result is `200 4`. If that works, compare the failing browser request’s host and path, then try a private window. A stored session can make the app use the authenticated role even when this probe uses anon. Check whether the failing URL is actually a Next.js route.

If you get `200 0`, check anonymous row visibility. For `42501`, follow the grant checks above. An invalid key response points back to the URL/key pair. This probe deliberately expects a new publishable key, so a legacy anon JWT will fail the local check.

[Supabase API keys](https://supabase.com/docs/guides/api/api-keys) · [Data API](https://supabase.com/docs/guides/api) · [Node environment files](https://nodejs.org/api/cli.html#--env-filefile)


*AI-assisted with Codex.*

## 4 · [Prisma #31567 — Enforcing layout choices](https://github.com/prisma/orm/discussions/31567)

One constraint I’d add if each booking can have only one stage size and one backdrop is uniqueness per layout category. The proposed `(bookingId, optionId)` key still allows two different stage sizes on one booking.

For PostgreSQL, here’s a migration example using the quoted table names in the earlier reply. It assumes the existing composite primary key and an `OptionKind` enum. Try it on a test copy first.

```sql
ALTER TABLE "BookingOption" ADD COLUMN kind "OptionKind";
UPDATE "BookingOption" b SET kind = o.kind
FROM "Option" o WHERE o.id = b."optionId";
ALTER TABLE "BookingOption" ALTER COLUMN kind SET NOT NULL;
ALTER TABLE "Option" ADD UNIQUE (id, kind);
ALTER TABLE "BookingOption" ADD CONSTRAINT choice_matches_catalog
  FOREIGN KEY ("optionId", kind) REFERENCES "Option"(id, kind);
CREATE UNIQUE INDEX one_choice_per_kind
  ON "BookingOption" ("bookingId", kind)
  WHERE kind IN ('STAGE_SIZE', 'BACKDROP');
```

The composite foreign key prevents a client from labelling a stage size as an add-on. Mirror `kind` and `@@unique([id, kind])` on the appropriate Prisma models, use `fields: [optionId, kind], references: [id, kind]` for the relation, and review the generated migration to avoid creating the constraints twice. Supply the catalog kind on insert.

Try two distinct stage sizes for one booking. The second should fail with `23505`, while two different add-ons should succeed. If index creation fails, group existing choices by booking and kind and resolve duplicates first. This enforces at most one. Check required selections when confirming the booking.

[PostgreSQL partial indexes](https://www.postgresql.org/docs/current/indexes-partial.html) · [Prisma indexes](https://www.prisma.io/docs/orm/prisma-schema/data-model/indexes)


*AI-assisted with Codex.*

## 5 · [Supabase #55728 — Peak stock for overlapping rentals](https://github.com/orgs/supabase/discussions/55728)

If you have long bookings, you can calculate the peak from just the dates when stock changes. This avoids generating a row for each day of every rental. Keep the item lock and reservation transaction described above.

Here’s a runnable example for one item with 20 units. Both reservations are confirmed. The requested period covers January 1 through 4 inclusive.

```sql
WITH request AS (
  SELECT daterange('2027-01-01','2027-01-05','[)') AS span
), booked(period, qty) AS (
  VALUES (daterange('2026-12-30','2027-01-03','[)'), 10),
         (daterange('2027-01-03','2027-01-05','[)'), 12)
), clipped AS (
  SELECT period * span AS r, qty
  FROM booked CROSS JOIN request WHERE period && span
), changes AS (
  SELECT lower(r) AS day, qty AS delta FROM clipped
  UNION ALL
  SELECT upper(r), -qty FROM clipped
), usage_by_day AS (
  SELECT day, sum(sum(delta)) OVER (ORDER BY day) AS used
  FROM changes GROUP BY day
)
SELECT 20 - coalesce(max(used), 0) AS available FROM usage_by_day;
```

Run that in the SQL editor. You should get 8. Move the second start to January 2 and you’ll get -2, a shortage of two. Grouping by day before the running sum handles a return and a pickup on January 3 together.

Replace `booked` with the confirmed lines for one item. Use the actual stock count in place of 20 and compare availability with the requested quantity before inserting. If pickup and return on the same date both consume stock, include the return day in the occupied range.

[Range operators](https://www.postgresql.org/docs/current/functions-range.html) · [Window functions](https://www.postgresql.org/docs/current/tutorial-window.html)

*AI-assisted with Codex.*

