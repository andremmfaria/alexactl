# T0.4 verdict: what alexa-remote2 remote.httpsGet can do per request

Date 2026-12-02. Source: `node_modules/alexa-remote2/alexa-remote.js`, version 8.1.1. Test: `<spike-scratch>/T0.4/httpsget-spike.cjs`, run with `dv -C ~/workspace/alexactl node ../.alexactl-spikes/T0.4/httpsget-spike.cjs`. It replaces `https.request` with a recording fake, so there is no network.

## Verdict

The ladder runs through the bridge, and `FetchTransport` stays off the schedule: T10.1 does not move to Phase 4 as T4.4. `httpsGet` accepts a per request `User-Agent` and arbitrary headers, so the user agent part of the D6 ladder works over the bridge. The bridge cannot see an HTTP status or response headers on a parsed body, so a 403 with a JSON body looks like success and only the HTML or non JSON trigger (D6 rule 5) fires over it, as Review 1 predicted. A 401 on a GET with `isRetry` set ends cleanly after one request and one callback. This matches the D5 verified facts without exception. The residual cost is that the ladder cannot see a bare 403 and the `httpsGet` call count differs from the wire count (hidden auth check), both already recorded in D5 and D6.

## Evidence

| Question | Source line | Test result |
|---|---|---|
| Per request headers | 1338-1340: `flags.headers` is applied over the defaults after they are built | Test 1: `User-Agent` override and `x-amzn-RequestId` reach `https.request`; `Accept-Language` comes from init options |
| Default user agent | 1301 and 13: `<officialUserAgent> <apiUserAgentPostfix>` | Test 1b: `AppleWebKit PitanguiBridge/2.2.595606.0-[HARDWARE=iPhone14_7][SOFTWARE=17.4.1][DEVICE=iPhone] Agent/alexactl` |
| User agent key case | defaults use `User-Agent` (1301); the override is a plain assignment | Test 1c: a lowercase `user-agent` key yields both `User-Agent` and `user-agent` in the options, so use the exact key `User-Agent` |
| Cookie and csrf | 1307-1308 injected from `this.cookie` and `this.csrf` (set at 157-165) | Test 1: both injected. Test 2: `flags.headers.Cookie` and `csrf` also override them, so "transport owns both" is a convention the bridge must enforce, not something alexa-remote2 enforces. Test 3: `cleanHeader` removes Cookie, csrf, User-Agent, Referer, Origin (1313-1319) |
| Status and response headers | 1229-1291: `handleResponse` passes only `(err, parsed)`; `res` is never forwarded | Test 4a: 403 with JSON body gives `[null, {message:"Forbidden"}]` (looks like success). Test 4c: 204 empty gives `{success:true}`. Test 4b: 403 HTML gives `Error('no JSON')` plus the raw body as second argument, so the body class is observable |
| 401 | 1230-1233 returns before any retry logic, regardless of `isRetry` | Test 5: one request, one callback, `Error('401 Unauthorized')`, second argument null |
| Hidden retry | 1235-1239 (503) and 1262-1269 and 1280-1287 (throttling bodies), all guarded by `!flags.isRetry`; these apply to GET too | Test 6a: 503 with `isRetry` sends one request. Test 6b: without `isRetry` it replays after about 0.5 to 1 s |
| Hidden auth check | 1188-1212: when `lastAuthCheck` is older than 30 minutes, `checkAuthentication` (1438-1451) sends `GET /api/customer-status` first, and may `init` | Test 7: stale state gives requests `/api/customer-status`, then `/api/x`. `isRetry` does not suppress it; only the 4 argument form `httpsGet(true, path, cb, flags)` (1180-1186) skips it |
| Path handling | 1320, 1329 | Test 9: spaces and newlines stripped, `%t` replaced by a timestamp |
| Flags mutation | 1237, 1268, 1286 | Test 8: the caller's flags object gets `isRetry: true` written into it on a retry, so the bridge should pass a fresh flags object per call |

Test output (last line `ALL DONE`, exit 0):

```
1 ok: UA and arbitrary header per request; Cookie and csrf injected; callback arity 2
1b default UA: AppleWebKit PitanguiBridge/2.2.595606.0-[HARDWARE=iPhone14_7][SOFTWARE=17.4.1][DEVICE=iPhone] Agent/alexactl
1c lowercase key keys: [ 'User-Agent', 'user-agent' ]
2 Cookie/csrf override: evil=1 zzz
3 cleanHeader has Cookie/csrf/UA: false false false
4a 403 JSON -> [null,{"message":"Forbidden"}]
4b 403 HTML -> no JSON | <html>blocked</html>
4c 204 empty -> [null,{"success":true}]
5 401 isRetry -> requests 1 callbacks 1 401 Unauthorized null
6a 503 isRetry -> requests 1 no body
6b 503 no isRetry -> requests after 1.2s 2
7 stale auth -> requests [ '/api/customer-status', '/api/x' ]
8 caller flags mutated: {"isRetry":true}
9 path: /api/abc?_=1796226217266
ALL DONE
```

## Open doubts

- The fake proves what reaches `https.request`, not what Amazon does with it (header order, HTTP/1.1 header casing on the wire). Live behaviour stays with T5.x.
- The hidden `customer-status` check is not covered by `isRetry`. For one request per call at the wire, the bridge would have to call `httpsGet(true, ...)` and take over freshness itself. D5 fact 4 currently accepts the extra request and counts at the port; the attempt log needs the wire count (D6 rule 5) from the `logger` or an `https.request` spy. Decide in T4.1.
- A 401 from the hidden auth check is handled differently from a 401 on the real call: it triggers `init` (cookie refresh) at 1202-1211, a side effect not exercised by this spike (it would need alexa-cookie2).
- Cookie and csrf can be overridden through `flags.headers`; the bridge must strip those two keys from library supplied headers, and a test in T4.1 should assert it.
- Lowercase `user-agent` gives a duplicate header; the bridge should normalize header names to the exact `User-Agent` key.
- The 4 argument form of `httpsGet` is not in the `RemoteLike` type of `src/gateway/adapters/remoteLib.ts`, which would need extending if the bridge uses it.
