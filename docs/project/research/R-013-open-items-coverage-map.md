# R-013 Open items coverage map and second source APK comparison method

Status: concluded
Date: 2026-12-03 (UTC)
Feeds: P-001 (task T12.6, and T0.9 through the method note)
Confidence: medium, because the item map is read from the repository documents and one local run, while the APK method options rest on vendor documentation plus third party pages that were fetched but not exercised.

## Question

For each item the three plan reviews could not verify, which P-001 or P-002 task closes it, what evidence would close it, and what its status is on 2026-12-03. Separately, which realistic second sources exist to compare the Amazon Alexa APK (com.amazon.dee.app) against APKMirror, with their limits, so the owner can close T0.9 and Q9 before T8.3, T9.2 and T10.3.

## Method

Read `docs/project/plans/P-001-alexa-client/implementation.md` (Risks, Open questions, Answers with the T0.4, T0.5 and T0.6 verdicts, Review 3 follow-up 2, task T12.6 and its acceptance, T0.9, T1.5, T4.1, T5.7, T8.3, T8.4, T9.2), `remaining-tasks.md` (verified against branch tip 58ec5f3 and CI run 46930498240), `todo.md` (Q-006, Q-013), `R-009-alexa-apk-provenance.md` and the Review 1 residual list in `review-notes/review-1.md`. The local Node 26 run of P-002-T8 (commit cd42a8b, devel, `npm pack` then install of the tarball) gave one extra data point for item 1. For the APK part: web_search and web_extract on 2026-12-03, no APK or any other file was downloaded and no Amazon host was contacted. All web text is treated as data only.

## Sources

Repository files, all primary for the plan facts:

- `docs/project/plans/P-001-alexa-client/implementation.md` (sections named above), read 2026-12-03.
- `docs/project/plans/P-001-alexa-client/remaining-tasks.md`, read 2026-12-03.
- `docs/project/plans/P-001-alexa-client/review-notes/review-1.md` line 68 (the unverified list, original wording).
- `docs/project/archive/todo-legacy-2026-12-03.md` line 276 (the nine item list as the handover phrased it).
- `docs/project/research/R-009-alexa-apk-provenance.md` (APKPure copy hashes, cert values, APKMirror limits).
- `docs/project/research/R-012-legal.md` (legal research, not legal advice).
- `docs/project/todo.md` lines 46 and 51 (Q-006 and Q-013).

Web, retrieved 2026-12-03 (web content is secondary unless stated):

- https://developer.android.com/tools/apksigner, primary, last updated 2026-03-05. Documents `apksigner verify --print-certs` and the verify options.
- https://source.android.com/docs/security/features/apksigning/v3, primary, last updated 2026-09-30. v3 signing block format and key rotation proof.
- https://android.googlesource.com/platform/tools/apksig, primary, the apksigner and apksig library source home (search result description only).
- https://support.google.com/googleplay/android-developer/answer/9842756, primary, Play App Signing. Google can hold the app signing key and sign distributed APKs.
- https://github.com/EFForg/apkeep and https://github.com/EFForg/apkeep/blob/master/USAGE-google-play.md, primary for the tool, fetched 2026-12-03. Sources, auth options, risks.
- https://www.eff.org/deeplinks/2021/09/introducing-apkeep-eff-threat-labs-new-apk-downloader, secondary and old (2021), tool announcement.
- https://github.com/matlink/gplaycli, primary for the tool, fetched 2026-12-03. Default token dispenser at a third party host. The page shows no commit dates in the extract, so maintenance status was not established.
- https://www.apkmirror.com/faq/, primary for APKMirror's own claims, fetched 2026-12-03. Upload verification policy and the multiple valid signatures note.
- https://www.apkmirror.com/apk/amazon-mobile-llc/amazon-alexa/amazon-alexa-2-2-734327-0-release/, fetched 2026-12-03, the page text extract again showed no certificate fingerprint block.
- https://alexa.en.uptodown.com/android and https://alexa.en.uptodown.com/android/versions, secondary mirror, fetched 2026-12-03. Lists 2.2.734327.0 (xapk, 2026-11-17) and shows a certificate signature field and a per file SHA256 for the latest version.
- https://amazon-alexa.apk.gold/android-12, secondary mirror, search snippet plus fetch. Claims a signature check against the developer certificate and a certificate SHA-256 that starts 2F19ADEB284EB36F7F.
- https://apkcombo.com/ar/amazon-alexa/com.amazon.dee.app and https://mi9.com/package/com.amazon.dee.app/download/961222205, secondary mirrors, search snippets only. Both claim Google Play origin.
- https://github.com/patrickfav/uber-apk-signer, secondary, search snippet only. Has `--verifySha256` against the certificate hash.
- Search result pages about APKMirror safety (apkstore.org, ecomsay.com, getapkguide.com), tertiary, used only to see that they repeat the FAQ claim.

## Findings

Part 1, the coverage map. Status words: closed, changed, partial, open. Task ids are P-001 unless stated.

| # | Item the reviews could not verify | Closing task | Evidence that would close it | Status on 2026-12-03 |
|---|---|---|---|---|
| 1 | `bundleDependencies` with a workspace link in `npm pack` | T1.5, with T1.3 for the six cell gate | Root tarball contains the library under `node_modules/@andremmfaria/alexa-client`, a global install of the tarball runs `alexactl --version` on all six cells and in deb, rpm, desktop and Homebrew staging with the registry copy unavailable | partial and reopened. Observed fact: `npm pack` on Linux with Node 26.13.1 and npm 11.20.0 bundles the library (7 entries under `package/node_modules/@andremmfaria/alexa-client`, `bundled deps: 1`) and the tarball installs and prints 0.3.0. CI run 46930498240 on 58ec5f3 failed 4 of 6 cells (ubuntu and windows, Node 22 and 24) at the step Smoke test the packed tarball, a `tar | grep -q` under pipefail write error (exit 2 or 141) per `remaining-tasks.md`, macOS cells green. Inference: the bundle content is right and the failure is in the smoke script, not in `npm pack`. Not yet proven on Windows or for the package jobs, which were skipped |
| 2 | Windows junction handling in the zip and Inno Setup paths | T1.5 (staging scripts `packaging/stage-lib.mjs` and `verify-lib.mjs`), then P-002-T6 for a real machine | Windows cell stages the library as real files (not a junction or symlink) into the zip and the Inno Setup tree, silent install runs `alexactl --version`; later a real Windows run of M1 to M18 | open. The code exists (ec43fc0) but the Windows package and smoke jobs were skipped in run 46930498240 because the gates failed, so no Windows evidence exists. Real machine check is deferred to P-002-T6 |
| 3 | client-preset string mode with the `Unverified` scalar | T0.6 for the spike, T3.1 for the real generator | Generated output compiles under nodenext with the scalar mapped to `unknown` and no `graphql` import in generated files | changed, spike closed. T0.6 verdict (Answers, 2026-12-02): string mode, fragment masking off, `Unverified` mapped to `unknown`, plus `importExtension: ".js"` and `useTypeImports: true`, byte identical output across graphql 16 and 17 on Node 22 and 24. Residual: the sample was small and scale is unmeasured, so T3.1 and T2.7 (`gen:check`) close it for the real document set. Evidence still lives outside the repo until T12.9 copies it |
| 4 | TypeSpec on the awkward catalog cases | T0.5 for the spike, T2.4 for the real catalog | Three awkward cases (the `;` joiner query string, a repeated label, a repeated verb and path) compile and emit correctly, then the same on the real extractor output | changed, spike closed. T0.5 verdict GO (2026-12-02), `@typespec/*` 1.18.0, all three cases emitted correctly, 200 operation compile about 2.6 to 2.9 s, byte identical across two runs. Residual stated in the T0.6 paragraph: the REST sample was hand written and must be rerun against TypeSpec output, which T2.4 does. Known advisory: 6 high findings via `tar` in a build time tool, accepted, recheck per bump |
| 5 | Real CI behavior | T1.3 (six cells plus `gen:check`), T1.5 (package jobs) | A green run of all six gate cells and the package, smoke and Homebrew jobs on the branch tip | changed. Nothing was pushed at review time, now CI run 46930498240 exists. Typecheck, lint, format and the Identifier hygiene scan are green on all six cells, 4 of 6 cells fail at the tarball smoke step, package jobs skipped. T1.3 is still open (no `gen:check` in `ci.yml`, six cells exist already) |
| 6 | What disabling does to groups and routines | T8.3 (live pre-flight lists the groups and routines containing the lamp, then verifies by id after the disable), T8.4 (help text), T5.2 and T7.1 for the by id and group probe reads | Written outcome of T8.3 step 1 and step 3: whether the disabled endpoint stays readable by id, whether it vanishes from the inventory, and whether group membership and routine references survive the disable and the re-enable. Fixtures for both writes | open. Blocked by T0.9 and T0.10 (owner steps) and by T8.2. Plan text already assumes the endpoint may vanish from the inventory and restores from the snapshot id. Nothing observed live |
| 7 | Does alexa-remote2 `init` run after a 403 over the bridge | T4.1 (recording fake and the 4 argument `httpsGet`), then T5.1 and T5.7 live | A code reading of alexa-remote2 8.1.1 (pinned by T0.8, done in 76cbad6) showing which paths call init or the hidden customer-status GET on a 403, a fake based test asserting the wire count, and a live attempt log with the wire count on the first real 403 if one occurs | partial. T0.4 verdict answers `isRetry` on GET (one request, one callback on a 401) and shows the hidden customer-status GET is not stopped by `isRetry`. It does not state what `init` does after a 403 specifically. The question is open until T4.1 asserts it. T5.7 only runs if a 403 happens at all |
| 8 | Is "Alexa App for PC" alexactl's own session device (Q-013) | T9.2 pre-checks, with T0.3 for the baseline | Read only comparison of the entry's serial, device type and `deviceAppName` with the snapshot and `login check` before and after, written in the T9.2 outcome. The default `deviceAppName` is `alexactl`, so a name difference is a hint, not proof. A revoked session costs one login | open. Needs T0.3 (open, owner, vermelho), T8.3, OG-W4 (not recorded) and T0.9. No evidence either way |
| 9 | Legal conclusions of the legal research | T11.3 (written yes or no), OG-LEGAL, owner solicitor consultation | A solicitor's written view on the questions of R-012 section 11, the README disclaimer and the package name decision, then the T11.3 history and tree checks | open by design. R-012 is research and not legal advice. The owner decision section of 2026-12-01 exists (T0.1 done) and OG-LEGAL stays open. No consultation is recorded. The plan names the legal conclusions as unchanged owner work |
| 10 | Q9: APKMirror same version fingerprint, plus the second source comparison | T0.9 (owner), with the method of Part 2 | Owner reads the SHA-256 on the APKMirror page in a normal browser and compares with `2f19adeb284eb36f7f07786152b9a1d14b21653203ad0b04ebbf9c73ab6d7625`, or uses a method of Part 2 | open and still gating T8.3, T9.2 and T10.3. Partial support: the cert SHA-256 already matched APKMirror's page for 2.2.530770.0 (Answers Q9) and a mirror page claims a SHA-256 beginning 2F19ADEB284EB36F7F (see Part 2) |

Items 1 to 9 are the items listed in T12.6. Item 10 is the Q9 follow on that the T12.6 method note supports. T12.6 itself closes when this document exists and the table is accepted. It changes no code and needs no live traffic.

Part 2, second source APK comparison for Amazon Alexa (com.amazon.dee.app). The facts to compare are the signing certificate fingerprint (the identity of the signer, stable across versions) and file hashes (identity of the exact bytes, which differ per packaging). The local copy is the APKPure base APK 2.2.734327.0, versionCode 967032705, signer CN=Amazon Services LLC, cert SHA-256 `2f19adeb...6d7625`, cert SHA-1 `a183524c3c8f8153aad02c0a346aef505fd397ea`, base APK sha256 `9c565b05...320f`, 20 dex hashes recorded in R-009.

Method A, verify the signature of the local file with Google's tool. `apksigner verify --verbose --print-certs <file>` prints the signing schemes (v1, v2, v3), the signer DN and the certificate SHA-256, and fails if the signature does not verify (https://developer.android.com/tools/apksigner). This is a self consistency check, not a second source: it proves the file is validly signed by that key, not that the key is Amazon's. R-009 already did the equivalent with androguard. Redo with apksigner so that the verification is by the official implementation of the signing schemes (https://android.googlesource.com/platform/tools/apksig). Confidence high on what it proves.

Method B, compare the certificate against sources other than APKMirror. Candidates fetched:
- A different mirror page that prints the certificate fingerprint. apk.gold says it checks the signature against the developer certificate and shows a SHA-256 that starts 2F19ADEB284EB36F7F, matching the local cert prefix, but the fetched text did not show the full value, so only a prefix match is established. Confidence medium to low (single mirror, prefix only, the mirror's own claim, search snippet).
- Uptodown lists 2.2.734327.0 as an xapk dated 2026-11-17 and prints a "Certificate signature" of 32 hex characters (`97e83c003bded24445aefd4c72dc4b85` for the latest listed version) and a per file SHA256 for its latest xapk. Thirty two hex characters is the length of an MD5, so it is probably an MD5 of the certificate, but the page does not say. The owner can compute the MD5 of the local certificate and compare. Confidence low until the algorithm is confirmed.
- Softpedia SHA-1 `a1:83:52:4c:3c:8f:81:53:aa:d0:2c:0a:34:6a:ef:50:5f:d3:97:ea` for an older build equals the local cert SHA-1 (R-009, snippet only).
- Limit for all mirrors: they are third parties, they mostly mirror Google Play, and they are not independent of each other or of APKMirror's own claim that it compares uploads against the Play Store copy. A certificate match across several mirrors shows a consistent signer, which is the point of the check, but it is weak against a first poisoning of the same source.

Method C, the Google Play route (the route named in question 7 and in `R-012`). Two tools were checked.
- `apkeep` (EFF). Supports Google Play with an email and an AAS token (obtained once from a browser OAuth cookie), or an auth token from a token dispenser, plus APKPure and F-Droid. The README states the risks: Google may terminate the account used, paid and DRM apps are not available, Tor makes failures likelier, and region locked apps need a first download from an allowed region. It can download a split APK (`split_apk=true`). Output is a Play delivered base APK (and splits), so base APK signature and its cert are independent of APKPure and APKMirror. Limits: needs a Google account the owner accepts the risk for, the tool is third party and its Play protocol use may break (confidence medium), and a Play delivered APK is built for a device profile (default `px_9a`), so the hashes of the base APK and dex files can differ from the APKPure file even when the code is the same version. https://github.com/EFForg/apkeep and the USAGE-google-play page.
- `gplaycli` (matlink). Command line Play downloader that by default fetches a token from a token dispenser run by the author (a third party host) or uses your own Google credentials. The fetched page showed no commit dates, so whether it still works in 2026 was not established. Treat it as the weaker option and prefer apkeep. Confidence low on current state.
- `apksigcli` could not be found. A search for it returned only Google's apksig library and apksigner, and uber-apk-signer. The user note names apksigner and apksigcli, so the tool name may be a typo or a local alias. Not verified. `apksigner` is the Google tool. `uber-apk-signer` has `--verifySha256` that checks given certificate hashes against the APK (search snippet only, low confidence).
- Play App Signing note: Google can hold an app's signing key and sign delivered APKs (https://support.google.com/googleplay/android-developer/answer/9842756). For a long lived Amazon app signed since 2009 (cert validity 2009 to 2033 per R-009) the Play delivered APK signer should still be the original Amazon key. If the Play copy shows a different signer, that is a finding, not an error. Whether Amazon enrolled com.amazon.dee.app in Play App Signing was not established.

Method D, extract from a device the owner controls. If the owner has an Android phone with the app installed from Google Play, `adb shell pm path com.amazon.dee.app` and `adb pull` of the listed base APK gives the exact bytes Play delivered to a real device, which apksigner can then check. This is general Android practice and was not fetched or verified here (confidence medium from general knowledge, no source URL). It needs no Google credential in a tool and no third party site. Limit: a phone is needed, the installed version may differ from 2.2.734327.0, and the owner does the pull.

Method E, the APKMirror page fingerprint in a normal browser, which is the original T0.9. Still the cheapest. The APKMirror FAQ says uploads are verified against previously published signatures, and for new apps against the Play Store or another verified source, so it is not an independent source of the signer (https://www.apkmirror.com/faq/). The page text extract in this session again did not show the fingerprint block, consistent with R-009, so the owner must read it in a browser.

How to compare, regardless of method:
1. Certificate SHA-256 and SHA-1: must equal the local values exactly. This is the decisive check.
2. File hash of the whole base APK: expect differences between sources (APKPure xapk, APKMirror .apkm bundle, Play split delivery, repacked containers). A mismatch is not conclusive, a match is strong. Note the signing block is part of the file bytes.
3. Dex hashes: unzip the base APK and hash `classes*.dex` and compare with the 20 hashes in R-009. This survives container repacking but not a different build for a different device profile. Equal dex hashes from a Play delivered file would be the strongest evidence of byte level provenance.
4. Same versionCode (967032705) on both sides. A different version cannot be compared at file level and only supports the signer.

Facts versus inference: the tool options and their stated limits are facts from the pages. That a cert match from several mirrors supports the signer is inference. That Amazon is not on Play App Signing is not established.

## Alternatives and tradeoffs

- A. Owner reads the APKMirror fingerprint in a browser (T0.9 as written). Cheapest, no tooling, not independent of Play because APKMirror cross checks against Play.
- B. Compare the certificate against another mirror's printed fingerprint. Cheap and needs no download, weak independence, prefix only for the one value found.
- C. apkeep from Google Play. Independent of every mirror and gives dex level comparison, costs a Google account risk and a token procedure, and the Researcher role does not perform it (T12.6 forbids downloads and the owner or Craftsman must run it).
- D. adb pull from the owner's phone. Independent, no third party tool, needs a device with the app installed from Play.
- E. apksigner on whatever file is obtained. Required in every case to read the signer; no independence by itself.

Recommendation: do E on the local file now (an owner or Craftsman run on devel), then close T0.9 with A if the browser works, and use D or C only if the owner wants a byte level check before T8.3 and accepts the account or device handling. If A is unavailable the owner writes in T0.9 that the write phases proceed on medium-high trust, which the plan already allows. Next best option: B plus the Softpedia SHA-1 as a consistency check, recorded as medium trust.

## Conclusion

No item is fully closed. Three changed since the reviews: items 3 and 4 have spike verdicts (T0.5 GO, T0.6 pinned set), and item 5 now has a real CI run that failed on the tarball smoke step rather than showing an unknown. The packed library bundling that item 1 asks about works locally on Linux with Node 26, so the open question for item 1 is the CI smoke script on ubuntu and windows, not the npm bundling itself. Items 6, 7, 8 and 10 wait on owner steps (T0.3, T0.9, T0.10) and on tasks not started (T4.1, T5.1, T8.2, T8.3, T9.2). Item 9 waits on a solicitor and the owner.

Still unknown: the full APKMirror and mirror certificate values (only a prefix on one mirror), whether apkeep and gplaycli work in December 2026, whether Amazon uses Play App Signing for this app, what alexa-remote2 8.1.1 does on a 403 beyond the T0.4 findings. The first three are settled by running the method and the fourth by T4.1.

## Follow-ups

- Existing tasks cover every item, so no new task is proposed. Suggested edits for the owner to decide: T0.9 may name this note and methods A to E so the owner chooses one (the plan text currently names only the browser route); T4.1 acceptance could add an explicit assertion and a source reference for `init` after a 403; T12.9 should copy the spike evidence into the repo because items 3 and 4 still point outside it.
- Item 1 and 2 follow T1.5 and the CI run fix, owner plan P-002-T6 for the real Windows machine.
- Whether to run apkeep or an adb pull is an owner decision on account risk, to be recorded under T0.9 if chosen. Research creates no todo items.
