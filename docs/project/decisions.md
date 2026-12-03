# Decisions

Lasting decisions, one entry per D-NNN, sequential and never reused. Old ids (plan D1 to D14, ADR 0001, plan owner questions) are named in each Source line. Decisions D-001 to D-014 were accepted when the owner approved the plan and answered its questions on 2026-12-01; D-008 is provisional until the packaging route passes CI (P-001-T1.5). The superseded ADR and review records are in `archive/decisions-legacy/`.

## D-001 Spec lives in lib/alexa-client/spec, machine spec is source of truth after import

Date: 2026-12-01. Decided by: owner. Source: P-001 plan D1.

Decision: A committed directory with TypeSpec sources, GraphQL documents, SDL, operations.yaml sidecar, profiles.yaml and spec.json is authoritative; the markdown research docs are inputs only and get a pointer header.

Why: Parsing prose on every run would break on any edited sentence; raw APK extractions are not reproducible in CI and conflict with the no APK-derived artefact rule. Cost: two copies drift, mitigated by a count and name check in CI.

Revisit when: the research docs diverge from the spec in a way the check cannot catch.

## D-002 REST via TypeSpec to OpenAPI 3.1 in two tiers

Date: 2026-12-01. Decided by: owner. Source: P-001 plan D2, T0.5 verdict GO 2026-12-02.

Decision: TypeSpec is the REST source of truth emitting committed spec/openapi/openapi.yaml (not under dist/), with a generated catalog tier and a hand modeled tier of about 25 operations carrying x-provenance.

Why: Direct OpenAPI YAML is the fallback and exit path; TypeSpec adds a young compiler and a generated-to-generated hop. Spike: 53 lines of tsp against 102 of YAML for three operations, 200 operation compile 2.6 to 2.9 s, byte identical output; npm audit reports tar advisories in a build time tool.

Revisit when: the modeled tier stays near 25 operations and TypeSpec proves heavier, or the tar advisory becomes reachable.

## D-003 Markdown becomes the spec by extractor for regular inputs and hand authoring for the rest

Date: 2026-12-01. Decided by: owner. Source: P-001 plan D3.

Decision: A no network extractor handles four regular inputs (615 call-site rows, scoped Appendix B index of 357 names, 16 GraphQL documents plus the inline automations query, host and identity facts) and fails if counts differ; everything else is hand authored with per fact labels existence, request, response, semantics.

Why: Full manual authoring invites transcription errors; parsing prose is brittle. The full 357 name table stays out of git (legal.md rates "confined to the necessary parts" weakest). Seeded .graphql files are hand maintained after seeding and never overwritten.

Revisit when: a new APK build is imported.

## D-004 GraphQL: documents plus SDL, introspection first, reconstruction fallback

Date: 2026-12-01. Decided by: owner. Source: P-001 plan D4.

Decision: The .graphql documents are the source of what is sent; SDL comes from staged live introspection if allowed, otherwise from tools/infer-sdl with an Unverified scalar and RECONSTRUCTED headers; codegen is graphql-codegen client-preset in string mode so the runtime has no graphql import.

Why: Typed-document-node, Apollo and graphql-request would put graphql or batching and persisted queries in the runtime. With a reconstructed SDL the generated types are only an echo, so zod validators and labels are the real boundary.

Revisit when: T5.1 answers (schema obtained or refused).

## D-005 Transport and auth boundary: two ports, bridge over alexa-remote2 first

Date: 2026-12-01. Decided by: owner. Source: P-001 plan D5, T0.4 verdict 2026-12-02.

Decision: The library owns HttpTransport and Credentials ports; RemoteLibTransport in alexactl wraps remote.httpsGet with isRetry on every request and strips Cookie and csrf; alexa-remote2 keeps refresh and alexa-cookie2 keeps login; FetchTransport is conditional. T0.4 confirmed the ladder runs through the bridge; the hidden customer-status request is not stopped by isRetry so T4.1 uses the 4 argument form or a wire spy.

Why: Letting the library import alexa-remote2 breaks the boundary; an own session stack now is the least verified area. Cost: the bridge hides status and response headers on parsed bodies.

Revisit when: a 403 depends on a header the bridge cannot set, or an alexa-remote2 upgrade breaks httpsGet.

## D-006 Identity is data: four profiles, bounded opt in ladder, writes never use it

Date: 2026-12-01. Decided by: owner. Source: P-001 plan D6, Q2 to Q4, Q12.

Decision: Profiles P0 current, P1 ios bridge, P2 ios webview from shipped strings, P3 android disabled; Agent/alexactl postfix in every profile; ladder only on read 403 or HTML in identity probe mode with OG-LADDER, max 10 attempts per run and once per 24 h; writes never use a non P0 profile; every attempt logged privately.

Why: Free-form or rotating user agents were ruled out as evasion. Residual tension with the Agent Terms and the AUP no circumvention clause is stated, not resolved (legal.md 5.2). The ladder may change nothing if a 403 is not user agent dependent.

Revisit when: a profile without the postfix, P3, or a default on ladder is wanted (all need OG-ID).

## D-007 Error classification: one pure classifyResponse with a shared golden table

Date: 2026-12-01. Decided by: owner. Source: P-001 plan D7.

Decision: Port classifyLibError, classifyHttpFailure and GraphQL in-band handling into the library with closed kinds; a shared JSON golden table runs in both packages until the old function is a wrapper.

Why: The library cannot import alexactl errors; ad hoc wrapping would let two copies drift. classifyHttpFailure has no production caller.

Revisit when: T11.1 removes the duplicate.

## D-008 Package layout: npm workspace lib/alexa-client published to GitHub Packages, bundled in the root tarball

Date: 2026-12-01. Decided by: owner. Source: P-001 plan D8, Q6, T1.5.

Decision: Own package @andremmfaria/alexa-client, ESM, Node >=22.18, one runtime dependency zod; alexactl imports it through one barrel; boundaries enforced by ESLint and a build output grep; packaging must bundle or copy it. Accepted 2026-12-03: the T1.5 packaging route passed CI (run 47082577317); the subpath import fallback stays available.

Why: A plain folder has no enforceable boundary; a separate repo doubles release work. Workspaces touch every packaging job. Open: npm 11 bundling of a workspace link was observed only on npm 10.

Revisit when: T1.5 CI result or an npm 11 failure.

## D-009 Wire types are generated; one tolerant zod emitter (tools/emit-zod)

Date: 2026-12-01. Decided by: owner. Source: P-001 plan D9, T0.6 verdict 2026-12-02.

Decision: All wire types are generated; one own emitter under 300 lines applies a single tolerance policy (looseObject, nullish leaves, string enums with KNOWN lists, required paths only from operations.yaml).

Why: Existing zod generators validate whole schema types or cannot encode the policy; hey-api is the fallback. Own emitter risk: silently optional fields, mitigated by snapshot and required-path tests.

Revisit when: T3.3 shows the emitter above 300 lines or a plugin becomes tolerant by configuration.

## D-010 Live verification protocol and fixture recording

Date: 2026-12-01. Decided by: owner. Source: P-001 plan D10, Q10, Q11.

Decision: Read first, one document at a time, introspection first, stop on CAPTCHA, HTML on two operations, Too many requests or a security email; raw answers in a 0600 scratch dir, redacted by tools/redact, never on stdout; VERIFIED-live needs fixture id, content hash, documentHash, date, profile; marketplace alexa.amazon.co.uk may be recorded in git.

Why: Fixtures from memory or paraphrase were ruled out; account details stay out, enforced by the T0.7 scanner.

Revisit when: never.

## D-011 Control writes: typed setEndpointFeatures client now, schedule later

Date: 2026-12-01. Decided by: owner. Source: P-001 plan D11.

Decision: Library ships a pure request builder and parser with a branded UnverifiedPayload; only verified feature and operation names are accepted; deny list by display category (lock, door, garage, camera, security); no CLI in this plan.

Why: Raw payload exposure is where a lock gets opened. Risk: designing a write path before payloads are known; only the envelope is typed.

Revisit when: T10.3 live payload discovery.

## D-012 Live write runner and owner approval gates

Date: 2026-12-01. Decided by: owner. Source: P-001 plan D12, Q1, Q13.

Decision: Live writes are scripts in tests/live-write run on vermelho through createGateway, refusing unless CI is unset, a single use approval id is in live-approvals.json, targets are in live-test-devices.json, both files 0600 and owned by the user, TTY confirmation, live-halt stops everything.

Why: Jest tests were ruled out for writes; the library cannot import createGateway.

Revisit when: a write capability needs a new gate id.

## D-013 Spec versioning

Date: 2026-12-01. Decided by: owner. Source: P-001 plan D13.

Decision: spec.json carries specVersion semver, source build block, generator versions and contentHash; gen:check fails on mismatch; package semver is independent.

Why: Single version for spec and package would force package bumps for label-only edits.

Revisit when: a new APK major.

## D-014 Migration kill switch: temporary ALEXACTL_LEGACY_<FAMILY> variables

Date: 2026-12-01. Decided by: owner. Source: P-001 plan D14.

Decision: Each migrated family keeps the old path and a temporary env var restores it for one run; removal in T11.2 is an acceptance criterion; live-halt is the second kill switch.

Why: Deliberate exception to the no config flag rule because the old path is verified live and the new one is not.

Revisit when: T11.2.

## D-015 Architecture of the TypeScript rewrite: facade, ports, decorators, libraries

Date: 2026-11-29 (proposed), built by 2026-11-30. Decided by: owner. Source: docs/decisions/architecture.md.

Decision: AlexaGateway facade over four capability ports, adapters as anti-corruption layer, decorator interceptors (as built: Logging, Audit, DryRunGuard, Snapshot, VerifyAfterDelete, Retry, RateLimit), operation registry, typed errors, dry run as outcome; commander 15, pino 10 to stderr, zod 4, Jest 30 with @swc/jest in ESM, ESLint 10 flat config, Prettier. The build differs in places (no CapabilityRouter, no write fallback); see docs/architecture.md.

Why: Rejected: repository, DI container, Result library, CQRS, circuit breaker, plugin system, caching decorator.

Revisit when: a pattern or library listed as weakest (cosmiconfig, R9) is reconsidered.

## D-016 TypeScript pinned to ~6.0

Date: 2026-11-29. Decided by: owner. Source: docs/decisions/architecture.md R1.

Decision: Pin typescript ~6.0.3 because latest 7.x breaks the ts-jest and typescript-eslint peer ranges.

Why: Plain typescript install breaks peers.

Revisit when: typescript-eslint widens its range.

## D-017 Real routine read fields in routineFromRead

Date: 2026-11-30. Decided by: owner. Source: docs/decisions/routine-read-fields.md, commit 9a93f96.

Decision: Validate then drop @type, type, owner (CUSTOMER only); drop clientAlias, tags, server assigned ids, nodeState; preserve ParallelNode as kind parallel; refuse any other field with a value. All 12 recorded routines convert. Amazon acceptance of ParallelNode on write is UNVERIFIED (T12.4).

Why: Preserving unknown fields in a raw blob would mislead; dropping all unknowns would lose the faithful conversion guarantee; export version was not bumped (additive).

Revisit when: T12.4 shows Amazon rejects ParallelNode or needs dropped fields.

## D-018 Repository is public; research docs already on origin; hold rule breached

Date: 2026-12-01 (owner), finding 2026-12-02. Decided by: owner. Source: Q7, Answers section.

Decision: The repository is PUBLIC (gh verified, still true 2026-12-03). The proceed privately assumption is withdrawn. Every release, package and push stays behind OG-LEGAL. The hold rule for new research documents is formally breached and its remedy is Q-001.

Why: Private development was the earlier assumption.

Revisit when: owner answers Q-001.

## D-019 Git history is not rewritten

Date: 2026-12-01. Decided by: owner. Source: Q7, legal.md Owner decision.

Decision: The real endpoint id and a third party name stay in history at cc9252b; only the working tree was scrubbed. Revisit only if a fresh export is chosen (T11.3).

Why: A force push moves tags and rewrites published history.

Revisit when: Q-001 answered with rewrite.

## D-020 CLI is noun first, no aliases

Date: 2026-11-30. Decided by: owner. Source: todo Done (eb37d25, f2c91d8, fc3f523).

Decision: Commands are devices, groups, routines, inventory, session, login; hyphenated commands are removed with no aliases (asserted in program.test.ts); --filter grammar (| OR, & AND, field:value, field:{regex}). Room field replaced by groups (67ca132, 0128689, 67c51e3).

Why: Aliases would keep the old surface alive; breaking change shipped in 0.3.0.

Revisit when: never.

## D-021 --yes is the only consent; deletes need --confirm <id>; dry runs leave the session alone

Date: 2026-11-30. Decided by: owner. Source: todo Done, safety.md.

Decision: --yes is the sole consent flag, destructive deletes also need --confirm <id>, dry runs never touch the session, pre-delete snapshots and an audit log are written, experimental commands keep their label until live verified.

Why: Prompting was ruled out for non interactive use.

Revisit when: never.

## D-022 Toolchain pins for the library generators

Date: 2026-12-02. Decided by: owner. Source: T0.6 verdict in plan Answers.

Decision: codegen cli 8.0.0, client-preset 7.0.1, zod 4.6.7, graphql 17.1.0 preferred (16.15.0 passes), importExtension .js and useTypeImports true, openapi-typescript 7.13.0 only with a scoped override for typescript or hey-api 0.99.0 as fallback, own tools/emit-zod.

Why: openapi-typescript 7.13.0 has a typescript ^5 peer and fails npm install without the override.

Revisit when: a new codegen or TypeScript major.

## D-023 alexa-remote2 and alexa-cookie2 pinned to exact versions

Date: 2026-12-02. Decided by: owner. Source: 76cbad6, docs/development.md.

Decision: alexa-remote2 8.1.1 and alexa-cookie2 5.0.6 carry no range operator; upgrade by bumping one package, running gates and recorded fixtures, then a live read on vermelho.

Why: Accidental upgrades of an unofficial API wrapper are the main drift risk.

Revisit when: an upgrade is needed for a fix.

## D-024 Live test devices: bedside lamp, smart sockets 3 and 4

Date: 2026-12-01. Decided by: owner. Source: Q1.

Decision: These are the only allowed write targets plus the one named stale Echo entry of T9.2; ids live only in the private live-test-devices.json.

Why: Default was lamp only.

Revisit when: owner changes the devices.

## D-025 Live steps run on the owner real account with minimal traffic (OG-ACCT satisfied)

Date: 2026-12-01. Decided by: owner. Source: Q13, safety.md Live traffic limits.

Decision: Initial cap 60 requests per run at 600 ms, no ladder outside T5.7, writes only on the allowlist; the owner accepts Amazon limiting access hits this account.

Why: A secondary household account is what safety.md and legal.md advise.

Revisit when: the owner moves to a secondary account or Amazon limits access.

## D-026 Identity ladder module is not exported from the published package

Date: 2026-12-01. Decided by: owner. Source: Q12.

Decision: The ladder stays inside alexactl code; the T12.11 tarball must exclude it.

Why: Publishing it adds to the Agent Terms exposure.

Revisit when: OG-LEGAL decision changes.

## D-027 Six OS means the six CI cells (ubuntu, macOS, Windows by Node 22 and 24)

Date: 2026-12-01. Decided by: owner. Source: Q8.

Decision: Gate cells are those six; Node 22 and 24 are targets, engines >=22.18.

Why: Six real operating systems was the alternative reading.

Revisit when: never.

## D-028 APKMirror same version fingerprint comparison must close before any write phase

Date: 2026-12-01. Decided by: owner. Source: Q9.

Decision: T8.3, T9.2 and T10.3 depend on T0.9; the signing certificate already matched APKMirror for 2.2.530770.0 only.

Why: Writes rest on a medium-high trust spec.

Revisit when: owner records in writing that medium-high trust is enough.

## D-029 Per run read cap stays at 60 requests, 600 ms spacing

Date: 2026-12-03. Decided by: owner. Source: Q-010.

Decision: The initial per run read cap of 60 requests at 600 ms spacing in `reference/ops/safety.md` is kept.

Why: It is a planning figure, not an Amazon limit, but the owner accepts it as a conservative start.

Revisit when: Amazon throttles a run or the live harness (P-001-T5.0) shows the cap blocks real work.

## D-030 Reviewer passes T12.7 and T12.8 are not waived

Date: 2026-12-03. Decided by: owner. Source: Q-011.

Decision: Both advisory reviewer passes run: P-001-T12.7 before the first live write (P-001-T8.3) and P-001-T12.8 before the control writes (P-001-T10.3).

Why: Waiving was the alternative; the owner prefers an independent read of the write path.

Revisit when: never.

## D-031 Keep cosmiconfig as the config loader

Date: 2026-12-03. Decided by: owner. Source: Q-014, P-002-T9.

Decision: cosmiconfig stays; no hand rolled loader.

Why: The weight was the only argument against it.

Revisit when: cosmiconfig breaks on a supported Node version.

## D-032 ESLint uses typed linting (recommendedTypeChecked)

Date: 2026-12-03. Decided by: owner. Source: Q-015, P-002-T10.

Decision: Typed linting is on, so floating and misused promises are lint errors.

Why: A dropped await on a write path can silently skip or apply a call. Cost: slower lint.

Revisit when: lint time becomes a problem in CI.

## D-033 Node 26 is a supported target

Date: 2026-12-03. Decided by: owner. Source: Q-016, P-002-T8.

Decision: Node 26 is supported. `engines` (`>=22.18`) already admits it, so it is unchanged; a Node 26 ubuntu cell (allowed to fail until it has history) is added to the CI matrix. The 2026-12-03 test on Node 26.13.1 passed: 611 unit and 73 e2e tests, packed tarball install works.

Why: The alternative was an allowed to fail CI cell; the owner chose to support it.

Revisit when: Node 26 test fails and blocks the widening.

## D-034 Q9 closed: APKMirror certificate fingerprint matches

Date: 2026-12-03. Decided by: owner (task assigned), evidence by orchestrator. Source: Q-006, P-001-T0.9, R-009.

Decision: The APKMirror page for Amazon Alexa 2.2.734327.0 lists the APK certificate SHA-256 `2f19adeb284eb36f7f07786152b9a1d14b21653203ad0b04ebbf9c73ab6d7625`, identical to the certificate of the APKPure base APK. The write tasks P-001-T8.3, P-001-T9.2 and P-001-T10.3 are no longer blocked by Q9 (D-028 satisfied for the certificate comparison).

Why: Two independent mirrors agree on the signing certificate. The dex hash comparison was not done and the page value is APKMirror's own claim, so trust stays medium-high rather than proven; those tasks keep their other gates (T0.10, OG-W*, reviewer passes).

Revisit when: a new APK build is imported or the optional dex comparison disagrees.

