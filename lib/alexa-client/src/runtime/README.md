# Runtime core

The runtime sends one request per call and never retries. It depends on zod and the generated modules only: no `graphql` import, no alexa-remote2, no Node-only imports. Everything outside the runtime plugs in through the ports below (plan D5, D6, D7).

## Ports

`HttpTransport.request(req)` takes `{method, host, path, headers, body?, timeoutMs?, idempotent}` and returns `{status?, headers?, body?, contentType?}`. `body` is parsed JSON when the transport could parse it, otherwise raw text; `undefined` is an empty body. `status`, `headers` and `contentType` are optional because the alexa-remote2 bridge cannot see them on a parsed body (T0.4 verdict), so any code that classifies must work without them. A transport may throw; the runtime turns that into a `transport` error and drops the thrown text.

`Credentials` supplies `host()`, `cookie()` and `csrf()` as opaque strings, plus optional `baseUserAgent()`, `locale()` and `timezoneId()`. The host is fixed by the session and must be a bare host name; anything else is refused before sending. Cookie and csrf are never put into a request, an error or a log by the runtime: the transport owns both headers (D5 fact 5, T0.4 doubt 4). A transport that talks HTTP itself can call `applyTransportHeaders(headers, creds)` to add `Cookie` and the `csrf` double submit header. A non-GET with an empty csrf value is refused with an `auth` error before sending.

`idempotent` is true only for GET. GraphQL calls are POST, so they are never idempotent, and REST PUT and DELETE are not either. The runtime never replays; the flag is for the transport (the bridge sets `isRetry` on every request regardless).

## Results and errors

Every client method returns `ApiResult<T>`: `{status: "ok", data}` or `{status: "error", error: LibError}`. `LibError` is plain data `{kind, message, operation?, status?, graphqlErrors?, issues?}` with the closed `kind` set from D7: `auth`, `retired`, `ambiguousForbidden`, `rateLimited`, `shape`, `graphqlErrors`, `transport`, `captcha` (exported as `LIB_ERROR_KINDS`). Validator `issues` hold paths and codes only, never values.

Classification is an injected function `ClassifyFn = (response, operation) => LibError | null`, passed as `classify` in the client deps. It runs on every response before the body is looked at, sees the parsed body, and a non-null result is returned as the failure. The default is `classifyResponse` (D7, `classify.ts`), a pure function over status, content type and body that also accepts an optional `message` (the alexa-remote2 error text) for status-less responses. 401 is `auth`, 429 or "too many requests" (also in a GraphQL errors list) is `rateLimited`, 404 with an HTML page is `retired`, a 403 or an HTML page where JSON was expected is `ambiguousForbidden` (never plain `auth`), a captcha page is `captcha`, other 4xx and 5xx and unrecognised failures are `transport`, a text body is `shape`. Plain GraphQL `errors` are left to the client, which produces `graphqlErrors`. Its behavior is pinned by the golden table `spec/golden/classify.json`, also run by alexactl's `src/gateway/__tests__/classifyGolden.test.ts`.

## GraphqlClient

`new GraphqlClient({transport, credentials, headerProvider?, classify?, newRequestId?, timeoutMs?})` and `run(document, variables?)`. The document is a generated `TypedDocumentString`. The operation name is read from the document text and looked up in `graphqlValidators` (derived from the generated `<Op>ResultSchema` exports), so a document without a validator is refused before any traffic. The body is exactly `JSON.stringify({query, variables})` (variables default to `{}`), POSTed to `/nexus/v1/graphql`, never an array, never `extensions`, never a persisted hash.

The envelope rules: a non-object body is `shape`; a non-null `errors` value that is not an empty array is `graphqlErrors` and the data is dropped, even when data is present; missing or null `data` is `shape`; `data` that fails the tolerant schema is `shape`. Each error item is reduced to `{message, code?, path?}` with the message cut at 300 characters. The typed result `TResult` comes from the generated types; the zod schema is the tolerant runtime check, so treat optional fields defensively. Per item errors inside `data` (for example `setEndpointFeatures` `errors` lists) are the typed wrapper's job (T3.7 and T3.8), not the core's.

## RestClient

`call(id, {params?, body?})` looks the id up in `restOperations` (deprecated state entries are absent and refused), builds the path with `buildRequestPath` (`params` holds both path placeholders and query values), and validates the body with `<id>ResponseSchema`. GET never sends a body. Routines operations (`/api/behaviors...`) get the routines scope headers.

## Identity hook

`HeaderProvider.headers(ctx)` returns identity headers for one request; `ctx` is `{protocol, operationId, write, scope: "all" | "routines", credentials}`. The default `p0HeaderProvider` is built from `P0_HEADER_RULES`, a typed copy of the `headers` block of `spec/profiles.yaml` that a test keeps in sync, and sends no `User-Agent` (alexa-remote2 builds it). `createHeaderProvider({rules, userAgent?})` is the factory T3.6 uses for other profiles: pass the full user agent (base plus the `Agent/alexactl` postfix) for a profile that overrides it. Constant rules, `session-locale` and `device-timezone` rules are applied; `cookie-copy` (csrf) and `random-uuid` (request id) rules are skipped because the transport and the runtime own them.

Whatever a provider returns is passed through `sanitizeHeaders`: `Cookie`, `csrf` and `x-amzn-RequestId` are dropped (any case) and a user agent key in any case is folded to the exact `User-Agent` key (T0.4 doubt 5). The runtime sets `x-amzn-RequestId` itself from `newRequestId` (a random UUID by default). Final header set for a GraphQL call: `Accept`, `Content-Type`, provider headers, `x-amzn-RequestId`.

## Extending

New typed wrappers (T3.7, T3.8) take a `GraphqlClient` and call `run`; they should not build bodies or touch transport. Share one `RuntimeDeps` between the GraphQL and REST clients. Add no retry, no sleeping and no second request inside these classes; ladders and retries belong above them and must count requests at the transport port.
