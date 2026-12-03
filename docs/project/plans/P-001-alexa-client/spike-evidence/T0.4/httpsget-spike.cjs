// T0.4 spike: recording fake of https.request under alexa-remote2 8.1.1 httpsGet. No network.
const assert = require("node:assert");
const https = require("node:https");
const EventEmitter = require("node:events");
const AlexaRemote = require("<repo-checkout>/node_modules/alexa-remote2");

const sent = [];
let script = [];
https.request = (options, onRes) => {
  const step = script.shift();
  sent.push({ options, data: [] });
  const req = new EventEmitter();
  req.write = (d) => sent[sent.length - 1].data.push(d);
  req.end = () => {
    const res = new EventEmitter();
    res.statusCode = step.status;
    res.headers = { "x-amzn-requestid": "fake", "content-type": step.ct || "application/json" };
    onRes(res);
    if (step.body) res.emit("data", Buffer.from(step.body));
    res.emit("end");
  };
  return req;
};

function make() {
  const r = new AlexaRemote();
  r._options = { apiUserAgentPostfix: "Agent/alexactl", acceptLanguage: "en-GB", amazonPage: "amazon.co.uk" };
  r.baseUrl = "alexa.amazon.co.uk";
  r.cookie = "session=abc; csrf=tok123";
  r.csrf = "tok123";
  r.lastAuthCheck = Date.now(); // fresh: no hidden checkAuthentication
  return r;
}
const call = (r, path, flags, steps) =>
  new Promise((resolve) => {
    sent.length = 0;
    script = steps.slice();
    let n = 0;
    r.httpsGet(path, (...args) => { n++; setTimeout(() => resolve({ args, n, reqs: sent.slice() }), 50); }, flags);
  });

(async () => {
  const UA = "AmazonWebView/Amazon Alexa/2.2.0/iOS/17.4/iPhone Agent/alexactl";
  // 1. per request UA and headers, default Cookie and csrf injected
  let r = await call(make(), "/api/x", { isRetry: true, headers: { "User-Agent": UA, "x-amzn-RequestId": "u-1" } }, [{ status: 200, body: '{"ok":1}' }]);
  let h = r.reqs[0].options.headers;
  assert.equal(h["User-Agent"], UA); assert.equal(h["x-amzn-RequestId"], "u-1");
  assert.equal(h.Cookie, "session=abc; csrf=tok123"); assert.equal(h.csrf, "tok123");
  assert.equal(h["Accept-Language"], "en-GB"); assert.equal(r.args.length, 2);
  console.log("1 ok: UA and arbitrary header per request; Cookie and csrf injected; callback arity", r.args.length);
  // 1b. default UA without override; lowercase 'user-agent' key duplicates instead of replacing
  r = await call(make(), "/api/x", { isRetry: true }, [{ status: 200, body: "{}" }]);
  console.log("1b default UA:", r.reqs[0].options.headers["User-Agent"]);
  r = await call(make(), "/api/x", { isRetry: true, headers: { "user-agent": "lower" } }, [{ status: 200, body: "{}" }]);
  console.log("1c lowercase key keys:", Object.keys(r.reqs[0].options.headers).filter((k) => /user-agent/i.test(k)));
  // 2. Cookie and csrf overridable via flags.headers (transport-owned by convention only)
  r = await call(make(), "/api/x", { isRetry: true, headers: { Cookie: "evil=1", csrf: "zzz" } }, [{ status: 200, body: "{}" }]);
  console.log("2 Cookie/csrf override:", r.reqs[0].options.headers.Cookie, r.reqs[0].options.headers.csrf);
  // 3. cleanHeader drops Cookie, csrf, UA
  r = await call(make(), "/api/x", { isRetry: true, cleanHeader: true }, [{ status: 200, body: "{}" }]);
  h = r.reqs[0].options.headers;
  console.log("3 cleanHeader has Cookie/csrf/UA:", "Cookie" in h, "csrf" in h, "User-Agent" in h);
  // 4. status and response headers invisible: 403 JSON looks like success; 403 HTML is 'no JSON'
  r = await call(make(), "/api/x", { isRetry: true }, [{ status: 403, body: '{"message":"Forbidden"}' }]);
  console.log("4a 403 JSON ->", JSON.stringify(r.args));
  r = await call(make(), "/api/x", { isRetry: true }, [{ status: 403, ct: "text/html", body: "<html>blocked</html>" }]);
  console.log("4b 403 HTML ->", r.args[0].message, "|", r.args[1]);
  r = await call(make(), "/api/x", { isRetry: true }, [{ status: 204 }]);
  console.log("4c 204 empty ->", JSON.stringify(r.args));
  // 5. 401 on GET with isRetry: one request, one callback, clean error
  r = await call(make(), "/api/x", { isRetry: true }, [{ status: 401, body: "{}" }]);
  assert.equal(r.reqs.length, 1); assert.equal(r.n, 1); assert.equal(r.args[0].message, "401 Unauthorized");
  console.log("5 401 isRetry -> requests", r.reqs.length, "callbacks", r.n, r.args[0].message, r.args[1]);
  // 6. 503 with isRetry: no replay; without isRetry: replays
  r = await call(make(), "/api/x", { isRetry: true }, [{ status: 503 }, { status: 200, body: "{}" }]);
  console.log("6a 503 isRetry -> requests", r.reqs.length, r.args[0] && r.args[0].message);
  r = await call(make(), "/api/x", {}, [{ status: 503 }, { status: 200, body: '{"a":1}' }]);
  await new Promise((s) => setTimeout(s, 1200));
  console.log("6b 503 no isRetry -> requests after 1.2s", sent.length);
  // 7. hidden auth check when lastAuthCheck is stale
  const stale = make(); stale.lastAuthCheck = null;
  r = await call(stale, "/api/x", { isRetry: true }, [{ status: 200, body: '{"authentication":{}}' }, { status: 200, body: '{"ok":1}' }]);
  console.log("7 stale auth -> requests", r.reqs.map((q) => q.options.path));
  // 8. flags object is mutated by retry logic
  const f = {}; await call(make(), "/api/x", f, [{ status: 503 }, { status: 200, body: "{}" }]);
  await new Promise((s) => setTimeout(s, 1200));
  console.log("8 caller flags mutated:", JSON.stringify(f));
  // 9. path whitespace stripped, %t replaced
  r = await call(make(), "/api/a b\n c?_=%t", { isRetry: true }, [{ status: 200, body: "{}" }]);
  console.log("9 path:", r.reqs[0].options.path);
  console.log("ALL DONE");
})().catch((e) => { console.error("FAIL", e); process.exit(1); });
