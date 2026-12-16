# Supplier Exceptions

Everything that goes wrong while searching a supplier is thrown as a `SupplierError` subclass.
The class says **what** failed, the instance carries **where** (supplier, query, request,
response), and the code that catches it branches on the type instead of reading message text.

- Classes: `src/helpers/supplierErrors.ts`
- Normalizer (`toSupplierError`, `isChallengeResponse`, `logSupplierError`): `src/helpers/toSupplierError.ts`
- Codes (`SUPPLIER_ERROR_CODE`): `src/constants/common.ts`
- Thresholds and markers: `supplierErrors` in `config.json`

For where this sits in a search, see [Supplier Lifecycle](./supplier-lifecycle.md) and
[Search Flow](./search-flow.md).

## What every error carries

| Field | Meaning |
| --- | --- |
| `name` | The class name, written as a literal so it survives minification |
| `code` | A stable string from `SUPPLIER_ERROR_CODE`; use it for `switch`, stats and analytics |
| `level` | The severity to log at: `debug`, `warn` or `error` |
| `retryable` | Whether trying again could plausibly work |
| `message`, `stack`, `cause` | Native; `cause` keeps the original low-level error |
| `timestamp` | Epoch ms at construction (`toJSON()` also gives ISO time) |
| `supplier` | The supplier's display name |
| `query` | What the user searched for |
| `sentQuery` | The term actually sent to the supplier, which differs for a split-up advanced query |
| `url`, `method` | The request that failed |
| `status`, `responseSize` | HTTP status and body size in bytes, when a response arrived |

HTTP errors add `statusText`, `body` (truncated) and `headers`. `toString()` gives a one-line
summary and `toJSON()` a plain object for logs and bug reports. `withContext()` fills in only
the fields that are still unset, so a type guard deep in the stack can throw with just a
message and the boundaries above it add the rest.

## The hierarchy

```mermaid
classDiagram
    direction LR
    class SupplierError {
        <<abstract>>
        +code: SupplierErrorCode
        +level: debug | warn | error
        +retryable: boolean
        +timestamp: number
        +supplier, query, sentQuery
        +url, method, status, responseSize
        +withContext(context)
        +toString()
        +toJSON()
    }
    class SupplierHttpError {
        +statusText
        +body
        +headers
    }
    class SupplierRateLimitError {
        +retryAfterMs
    }
    class SearchAbortedError {
        +reason
    }

    SupplierError <|-- SupplierNetworkError
    SupplierNetworkError <|-- SupplierTimeoutError
    SupplierError <|-- SupplierHttpError
    SupplierHttpError <|-- SupplierRateLimitError
    SupplierHttpError <|-- SupplierChallengeError
    SupplierHttpError <|-- SupplierUnavailableError
    SupplierHttpError <|-- SupplierAuthError
    SupplierError <|-- SupplierResponseError
    SupplierResponseError <|-- SupplierEmptyResponseError
    SupplierResponseError <|-- SupplierParseError
    SupplierResponseError <|-- SupplierResponseFormatError
    SupplierError <|-- SupplierRequestLimitError
    SupplierError <|-- ProductUnavailableError
    SupplierError <|-- SearchAbortedError
    SupplierError <|-- SupplierUnexpectedError
```

| Class | `code` | Level | Retryable | When |
| --- | --- | --- | --- | --- |
| `SupplierNetworkError` | `network` | error | yes | The request never got an answer: DNS, offline, CORS, a failed background fetch |
| `SupplierTimeoutError` | `timeout` | warn | yes | The request timed out |
| `SupplierHttpError` | `http` | error | 5xx only | A non-2xx answer that is none of the narrower kinds below (a `500`, a plain `404`) |
| `SupplierRateLimitError` | `rate_limited` | warn | yes | `429`; `retryAfterMs` holds the `Retry-After` wait when the supplier sent one |
| `SupplierChallengeError` | `challenge` | warn | yes | A bot check or block: Cloudflare challenge or `error code: 10xx` page, captcha, Shopify `430` |
| `SupplierUnavailableError` | `unavailable` | warn | yes | The site itself is down or switched off: Cloudflare `52x`/`530`, Shopify `540`/`402`/`423` |
| `SupplierAuthError` | `auth` | error | no | `401`, or an API key or token the supplier no longer accepts |
| `SupplierResponseError` | `bad_response` | error | no | A 2xx answer that is unusable in a way the three below don't cover |
| `SupplierEmptyResponseError` | `empty_response` | error | no | Nothing usable in the body |
| `SupplierParseError` | `parse` | error | no | The body is not valid JSON or HTML |
| `SupplierResponseFormatError` | `unexpected_format` | error | no | It parsed, but a type guard rejected its shape |
| `SupplierRequestLimitError` | `request_limit` | warn | no | The supplier class made more requests than `httpRequestHardLimit` |
| `ProductUnavailableError` | `product_unavailable` | debug | no | A product being refetched is no longer listed |
| `SearchAbortedError` | `aborted` | debug | no | The user stopped the search, or its time budget ran out |
| `SupplierUnexpectedError` | `unexpected` | error | no | Anything else, usually a bug in the supplier class |

## From a failed request to a typed error

Every supplier request goes through `SupplierBase.fetch`, which is the one place that turns a
transport failure into a `SupplierError`, counts it, and decides whether the supplier should
stop for the rest of the search.

```mermaid
---
config:
  layout: elk
  htmlLabels: true
  markdownAutoWrap: true
  look: neo
  theme: dark
  elk:
    mergeEdges: true
    nodePlacementStrategy: BRANDES_KOEPF
  flowchart:
    curve: basis
---
flowchart TD
    linkStyle default stroke-width:3px;

    REQ["SupplierBase.fetch(request)"] --> HALTED{"Supplier already<br/>halted this search?"}
    HALTED -->|"Yes"| RETHROW["Throw the halting error again<br/>no request, nothing counted"]
    HALTED -->|"No"| LIMIT{"Over<br/>httpRequestHardLimit?"}
    LIMIT -->|"Yes"| RLE["SupplierRequestLimitError"]
    LIMIT -->|"No"| NET["fetchDecorator()<br/>the real network request"]
    NET -->|"2xx with a body"| OK["Return the response<br/>clears the network-failure run"]
    NET -->|"2xx, empty body"| EMPTY["SupplierEmptyResponseError"]
    NET -->|"rejects or non-2xx"| NORM["toSupplierError(error, context, 'request')"]

    NORM --> KIND{"What was thrown?"}
    KIND -->|"abort signal or reason"| ABORT["SearchAbortedError"]
    KIND -->|"TimeoutError"| TIMEOUT["SupplierTimeoutError"]
    KIND -->|"anything else, no response"| NETERR["SupplierNetworkError"]
    KIND -->|"HttpError (non-2xx)"| STATUS{"Status, headers, body"}

    STATUS -->|"429"| RATE["SupplierRateLimitError<br/>reads Retry-After"]
    STATUS -->|"cf-mitigated header, or 403/503<br/>with a challenge marker in the body"| CHAL["SupplierChallengeError"]
    STATUS -->|"Cloudflare 520-526, 530"| UNAVAIL["SupplierUnavailableError"]
    STATUS -->|"401"| AUTH["SupplierAuthError"]
    STATUS -->|"other"| HTTP["SupplierHttpError"]

    ABORT & TIMEOUT & NETERR & RATE & CHAL & UNAVAIL & AUTH & HTTP & EMPTY --> REFINE["refineError(error)<br/>platform hook, e.g. Shopify 430 / 540 / 402 / 423"]
    REFINE --> RETRY{"Opted-in supplier,<br/>403, retries left?"}
    RETRY -->|"Yes"| WAIT["Wait challengeRetryDelayMs"] --> NET
    RETRY -->|"No"| COUNT["countError()<br/>stats store + this search's tally,<br/>once per error, aborts skipped"]
    COUNT --> STRIKE{"noteHaltStrike()<br/>code reached its limit in<br/>supplierErrors.haltAfter?"}
    STRIKE -->|"Yes"| SETHALT["Halt this supplier<br/>for the rest of the search<br/>(one warning logged)"]
    STRIKE -->|"No"| THROW["Throw the SupplierError"]
    SETHALT --> THROW
    RLE --> THROW

    style REQ fill:#4a9eff,color:#fff
    style OK fill:#2ecc71,color:#fff
    style THROW fill:#e67e22,color:#fff
    style RETHROW fill:#e74c3c,color:#fff
    style SETHALT fill:#e74c3c,color:#fff
```

Errors that are not about a request are thrown by the supplier class itself, with just a
message: a failed type guard throws `SupplierResponseFormatError`, an unparseable body
`SupplierParseError`, and so on. `execute()` and the per-product handler run them through the
same `toSupplierError()` + `refineError()` + `countError()` steps, so they leave with the
supplier's context and are counted exactly once.

A request made through the service worker (`backgroundFetchOk()`) takes the same path as
`fetch()`, without the cookie-handshake retry. Plain `backgroundFetch()` hands back any status
for the caller to check.

When an advanced query is split into one search per term, a term that fails is logged and
counted, and the other terms' products are still shown. The results are then not cached. The
supplier only fails if no term found anything.

## Who handles it

There are three places that catch a `SupplierError`, and each branches on its type.

```mermaid
---
config:
  layout: elk
  htmlLabels: true
  markdownAutoWrap: true
  look: neo
  theme: dark
  flowchart:
    curve: basis
---
flowchart LR
    linkStyle default stroke-width:3px;

    ERR(["SupplierError thrown"]) --> WHERE{"Where was it thrown?"}

    WHERE -->|"fetching or finishing<br/>one product"| PROD["SupplierBase.handleProductError()"]
    PROD --> PKIND{"Type"}
    PKIND -->|"SearchAbortedError,<br/>ProductUnavailableError"| PQUIET["Log at debug<br/>product skipped"]
    PKIND -->|"SupplierRateLimitError"| PRATE["Debug log; the throttling is<br/>reported once per search"]
    PKIND -->|"the halting error,<br/>second time onward"| PHALT["Debug log only<br/>not counted again"]
    PKIND -->|"anything else"| PLOG["Log at error.level<br/>count a parse error<br/>product skipped"]

    WHERE -->|"the search request,<br/>or anything execute() can't absorb"| EXEC["SupplierBase.execute() rethrows<br/>with full context"]
    EXEC --> FACT["SupplierFactory.logSupplierFailure()<br/>message from error.code,<br/>logged at error.level"]
    FACT --> OUTCOME["Supplier outcome for this search:<br/>stopped / rate_limited / failed<br/>plus its request and error tally"]
    OUTCOME --> HEALTH["Supplier health<br/>3 failed searches in a row:<br/>skipped for a cool-down"]

    WHERE -->|"refetching saved products<br/>(price alerts)"| REFRESH["SupplierBase.queryProductsById()"]
    REFRESH -->|"ProductUnavailableError"| GONE["Mark the product unavailable"]
    REFRESH -->|"anything else"| RLOG["Log at error.level<br/>keep the last known price"]

    style ERR fill:#e67e22,color:#fff
    style PLOG fill:#5A7D8B,color:#fff
    style OUTCOME fill:#4a9eff,color:#fff
```

A product failing never fails the search, and one supplier failing never stops the others.

## Halting a supplier mid-search

Some errors mean every further request will fail the same way, or make things worse. Once an
error code reaches its limit, that supplier's remaining requests in the search fail immediately
with the same error, without being sent. Requests that were never sent are not counted in the
stats, the tally or the request count.

The supplier's queue is cleared at the same time, so products still waiting for their details
are not dropped: they show with the data the search returned, or with their cached details if
there are any.

| Error | Halts after | Why |
| --- | --- | --- |
| `challenge` | 1 | More requests only deepen a block |
| `unavailable` | 1 | The site is down; nothing will answer |
| `auth` | 2 | Leaves room for one token refresh and retry |
| `rate_limited` | 3 in the search | A single `429` is often a blip |
| `network`, `timeout` | 3 in a row | A successful request resets the run |
| everything else | never | Parse, format and plain HTTP errors are about one product |

The limits are `supplierErrors.haltAfter` in `config.json`. The halt lives on the supplier
instance, and every search builds a fresh instance of each supplier, so it never crosses over
to another supplier or into the next search. Suppliers that opted into the cookie-handshake
retry (`challengeRetryLimit`) use up those retries first; only the final failure counts.

Stopping a supplier across searches is a separate mechanism: supplier health (`supplierHealth`
in `config.json`) skips a supplier for a cool-down after three failed searches in a row.

## CDN and platform status codes

Some status codes are not in the HTTP standard. They are documented by the vendor that sends
them, and mean something specific.

| Sent by | Status | Meaning | Becomes |
| --- | --- | --- | --- |
| Cloudflare | `520` | The origin sent an unknown or empty response | `SupplierUnavailableError` |
| Cloudflare | `521` | The origin refused the connection | `SupplierUnavailableError` |
| Cloudflare | `522` | Timed out connecting to the origin | `SupplierUnavailableError` |
| Cloudflare | `523` | The origin is unreachable | `SupplierUnavailableError` |
| Cloudflare | `524` | Connected, but the origin did not answer in time | `SupplierUnavailableError` |
| Cloudflare | `525` | TLS handshake with the origin failed | `SupplierUnavailableError` |
| Cloudflare | `526` | The origin's TLS certificate is invalid | `SupplierUnavailableError` |
| Cloudflare | `530` | Could not resolve the origin's hostname | `SupplierUnavailableError` |
| Cloudflare | `403` with `error code: 10xx` in the body | Banned IP, access denied and similar | `SupplierChallengeError` |
| Cloudflare | `cf-mitigated: challenge` header | A managed challenge | `SupplierChallengeError` |
| Shopify | `430` | Request rejected as possibly malicious | `SupplierChallengeError` |
| Shopify | `540` | Endpoint temporarily disabled | `SupplierUnavailableError` |
| Shopify | `402` | The shop is frozen | `SupplierUnavailableError` (not retryable) |
| Shopify | `423` | The shop is locked | `SupplierUnavailableError` (not retryable) |

Any site can sit behind Cloudflare, so its codes are handled for every supplier in
`toSupplierError` (`CloudflareStatus` in `src/constants/httpStatus.ts`). A platform's own codes
belong to its base class: `SupplierBaseShopify` overrides `refineError`, and another platform
base can do the same.

Sources: [Cloudflare 5xx errors](https://developers.cloudflare.com/support/troubleshooting/http-status-codes/cloudflare-5xx-errors/),
[Cloudflare 1xxx errors](https://developers.cloudflare.com/support/troubleshooting/http-status-codes/cloudflare-1xxx-errors/),
[Shopify response codes](https://shopify.dev/docs/api/usage/response-codes).

## Where the counts go

```mermaid
flowchart LR
    COUNT["countError(error)<br/>once per error, aborts skipped"]
    COUNT -->|"emitSupplierEvent(ERROR)"| BUS{{"supplierEvents<br/>typed in-process emitter"}}
    BUS -->|"only after<br/>startStatsRecording()"| REC["statsRecorder<br/>maps events to counters"]
    REC --> STORE["SupplierStatsStore<br/>incrementException()"]
    STORE --> DAY[("supplier_stats<br/>per day and supplier:<br/>exceptionCounts by code")]
    STORE --> RUN[("supplier_stats 'recent' row<br/>per search run, kept<br/>stats.recentWindowMinutes")]
    COUNT --> TALLY["This search's tally<br/>searchTally.exceptions"]
    DAY --> TAB["Stats panel, Exceptions tab<br/>chart + sortable table,<br/>filter by type and supplier"]
    RUN --> TAB
    TALLY --> OUTCOME["Supplier outcome"]
    OUTCOME --> PH["PostHog search_results /<br/>search_terminated:<br/>exception_count,<br/>exceptions_by_type,<br/>exceptions_by_supplier"]
```

Supplier classes never call the stats store. They emit typed events from
`src/events/supplierEvents.ts` (`search_started`, `request_succeeded`, `request_failed`,
`product_fetched`, `parse_failed`, `error`). `src/utils/statsRecorder.ts` is the one file that
connects those events to the store's counters, and it subscribes when `startStatsRecording()` is
called, which `src/main.tsx` does at startup. The service worker never
calls it, so scheduled price checks are not counted. Removing or disabling stats is that one
call; anything else that wants these signals can subscribe with `onSupplierEvent`.

The Exceptions tab follows the panel's time range, including **Last hour** and **Last search**,
which read the per-run records because the day buckets are too coarse for them.

## Throwing and catching

Throw the most specific class with just a message; the base class and the boundaries add the
supplier, query and request.

```typescript
// In a supplier class
if (!isSearchResponse(data)) {
  throw new SupplierResponseFormatError('Invalid search response');
}

// Handling one by type
try {
  await this.httpGetJson({ path: '/api/products' });
} catch (error) {
  if (error instanceof SupplierAuthError) {
    await this.refreshToken();
    return this.httpGetJson({ path: '/api/products' });
  }
  throw error;
}

// Or by code, when subclasses should share a case
switch (error.code) {
  case SUPPLIER_ERROR_CODE.NETWORK:
  case SUPPLIER_ERROR_CODE.TIMEOUT:
    return 'Supplier could not be reached';
  default:
    return 'Error executing supplier';
}
```

| Situation | Throw |
| --- | --- |
| A type guard rejected the response's shape | `SupplierResponseFormatError` |
| Nothing usable in the body | `SupplierEmptyResponseError` |
| The body is not valid JSON or HTML | `SupplierParseError` |
| The supplier rejected a key or token in a non-`401` answer | `SupplierAuthError` |
| A refetched product is no longer listed | `ProductUnavailableError` |
| A bug or bad internal input | `SupplierUnexpectedError` |

Network, timeout, HTTP status, rate-limit, bot-check, site-down and abort errors come out of
`SupplierBase.fetch`; don't construct them. The `httpGet*` helpers always throw on failure and
never return `undefined`. Log with `logSupplierError(logger, message, error)`, which logs at the
error's own level and attaches its request and response details.
