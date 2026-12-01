# Legal research: reverse engineering the Alexa app and using an unofficial Alexa API client

Research date: 2026-12-01. Author: research subagent (Researcher persona). Audience: the alexactl owner (resident in Dublin, Ireland, EU).

**This is research, not legal advice.** It was produced by reading primary texts and commentary online, not by a lawyer. Do not rely on it for a decision that matters without checking with an Irish solicitor (questions are listed at the end).

Source tags: **[P]** primary source (statute, judgment, the contract text itself). **[C]** commentary or secondary source (law firm blog, mirror site, summary). **[M]** from my memory only, not fetched in this session, so treat as unverified. Confidence tags: **High**, **Medium**, **Low**.

Writing note: where a statute site or EU site could not be fetched, that is stated. EUR-Lex returned a JavaScript bot wall for Directive 2009/24/EC and for C-13/20, so the Directive text was read on legislation.gov.uk (which republishes the EU text as of 31 December 2020, no amendments since) and C-13/20 was read on ipcuria.eu (a mirror of the judgment text).

## 1. Summary

- Static analysis of the app (reading strings out of a decompiled APK and a Hermes bytecode string table, nothing run) is probably defensible in Ireland as study for interoperability under s.81 Copyright and Related Rights Act 2000 and Art 6 of Directive 2009/24/EC, but the fit is imperfect on three points (lawful user status of an APKPure copy, "indispensable" and "confined to necessary parts", and "not previously readily available"). Confidence: Medium.
- Facts about an interface (paths, field names, operation names, the wire format) are not protected by copyright in the EU. C-406/10 SAS Institute held that functionality, programming language and data file format are not a form of expression. Confidence: High for the holding, Medium for how far it stretches to HTTP and GraphQL APIs (the CJEU has not ruled on APIs specifically).
- Verbatim Amazon text (full GraphQL query documents, long literal strings) can be an original expression and is the real copyright risk if published. Publish the facts, not Amazon's text. Confidence: Medium.
- Amazon's terms forbid reverse engineering and robots or data mining, but the EU/UK software term itself carves out acts "explicitly permitted under applicable mandatory law", and Art 8 of the Directive and s.2(10) CRRA 2000 make contract terms against the permitted acts void or irrelevant. So the clause is probably unenforceable to the extent s.81 applies, and fully enforceable for everything outside it. Confidence: Medium.
- The contract risk that matters in practice is not a lawsuit but account action. The terms let Amazon terminate or suspend for breach, and no report of a lawsuit against a hobbyist was found. Reports of lockouts during login (captcha, 2FA, password resets) exist. No report of a permanent ban tied to the unofficial API was found. Confidence: Medium (absence of evidence).
- Criminal law (Criminal Justice (Offences Relating to Information Systems) Act 2017 s.2) needs access "without lawful authority or reasonable excuse" by "infringing a security measure". Logging into your own account with your own credentials is very unlikely to qualify. Confidence: Medium.
- New wrinkle found in the current terms: Amazon's "Agent Terms" (in the Conditions of Use, both .com and .co.uk) regulate any software that takes "autonomous or semi-autonomous action" and require a user agent of the form `Agent/[agent name]`. Whether a user-driven CLI is an "Agent" is unclear. Check what user agent alexactl and alexa-remote2 send. Confidence: Medium on the text, Low on application.
- GDPR: recorded fixtures contain personal data (names, device names, serials, addresses, voice history), but a private individual's purely personal processing is outside GDPR (Art 2(2)(c)). Publishing the fixtures, even in a public repo, is not "purely personal", so redact before publishing. Confidence: Medium ([M] for the Article text).
- Never publish the APK. Do not use Amazon logos. Use a non-affiliation disclaimer and a name that does not suggest endorsement ("alexactl" contains "alexa", see section 8). Confidence: Medium.
- Two things to fix before any further push to the public origin: `rev/` is in `.gitignore` only as an uncommitted working tree change (verified: `git status` shows ` M .gitignore`), and the README has no non-affiliation or trademark disclaimer (verified by grep).

## 2. What was done (facts relied on)

Read from `docs/research/alexa-apk-provenance.md` and `docs/research/alexa-app-api-spec.md` (first lines only):

- Package `com.amazon.dee.app` v2.2.734327.0 (versionCode 967032705) was taken from APKPure, not from Google Play or Amazon. Its signature was checked locally (v2 and v3, signer "Amazon Services LLC"). The provenance note rates trust medium-high, with an unfinished comparison against APKMirror.
- Method: jadx decompile of the Java and Kotlin layer, plus extraction of the Hermes (bytecode v96) string table and call sites. Nothing was executed and no Amazon servers were contacted by the analysis.
- Output: a spec that lists hosts, header rules, 1003 REST path strings (893 distinct base paths), and 509 GraphQL document strings (412 operations, 97 fragments) with "query and mutation text" in sections 6.4 and 6.5.
- Use: a client library generated from the spec, used against the owner's own account with live reads and writes (device deletion, group edits). The first login used amazon.co.uk. The existing code is built on alexa-remote2.
- Planned scope control: the machine readable spec committed under `lib/alexa-client/spec` is trimmed by a scope file to the operations alexactl calls; the full 357 name table, raw documents and call-site dumps stay in the ignored `rev/` area (plan D3).

Two facts matter most legally: (a) the spec reproduces GraphQL text close to verbatim, and (b) the APK came from a third-party mirror.

## 3. EU and Irish copyright: study, decompilation and interfaces

### 3.1 Directive 2009/24/EC (the Software Directive) [P]

Text read at https://www.legislation.gov.uk/eudr/2009/24/article/1 , /5 , /6 and /8 (fetched 2026-12-01). Confidence in the text: High.

- Art 1(2): "Protection ... shall apply to the expression in any form of a computer program. Ideas and principles which underlie any element of a computer program, including those which underlie its interfaces, are not protected by copyright under this Directive."
- Art 5(3): "The person having a right to use a copy of a computer program shall be entitled, without the authorisation of the rightholder, to observe, study or test the functioning of the program in order to determine the ideas and principles which underlie any element of the program if he does so while performing any of the acts of loading, displaying, running, transmitting or storing the program which he is entitled to do."
- Art 6(1): authorisation is not required where reproduction of the code and translation of its form are "indispensable to obtain the information necessary to achieve the interoperability of an independently created computer program with other programs", provided (a) the acts are performed by the licensee or another person having a right to use a copy, or on their behalf by an authorised person, (b) the information necessary "has not previously been readily available" to those persons, and (c) the acts are "confined to the parts of the original program which are necessary in order to achieve interoperability".
- Art 6(2): the information obtained may not be (a) used for goals other than interoperability of the independently created program, (b) given to others except when necessary for that interoperability, or (c) used "for the development, production or marketing of a computer program substantially similar in its expression, or for any other act which infringes copyright".
- Art 6(3): the Berne three-step limit (no unreasonable prejudice to the rightholder's legitimate interests, no conflict with normal exploitation).
- Art 8: "The provisions of this Directive shall be without prejudice to any other legal provisions such as those concerning patent rights, trade-marks, unfair competition, trade secrets, protection of semi-conductor products or the law of contract. Any contractual provisions contrary to Article 6 or to the exceptions provided for in Article 5(2) and (3) shall be null and void."

Note on numbering: the brief refers to contract override as Art 8. In the codified 2009 Directive that is correct (Art 8 second paragraph). In the original 91/250/EEC the same rule was Art 9 (the SAS and Top System judgments cite it as Art 9 of 91/250). Do not mix the numbers when citing. Confidence: High.

Note that the contract nullity covers Art 6 and Art 5(2) and 5(3), but not Art 5(1) (which starts "In the absence of specific contractual provisions"). Confidence: High.

### 3.2 Irish implementation

- European Communities (Legal Protection of Computer Programs) Regulations 1993, S.I. No. 26/1993 [P], read at https://www.irishstatutebook.ie/eli/1993/si/26/made/en/print . It transposed 91/250/EEC and is numbered differently: Reg 3(3) (ideas and interfaces not protected), Reg 6(3) (observe, study, test), Reg 7 (decompilation, same conditions as Art 6) and Reg 9(1) (contrary contractual provisions to Reg 7 and Reg 6(2) or (3) "null and void"). I did not verify whether the 1993 Regulations were revoked or repealed by the Copyright and Related Rights Act 2000. Treat the 1993 Regulations as historical and cite the 2000 Act for current law. Confidence: Medium that the 2000 Act now carries the rules, Low on the exact repeal status (not checked).
- Copyright and Related Rights Act 2000 (CRRA), the current Irish provisions [P], read on irishstatutebook.ie as "enacted" versions (amendments since 2000 were not checked):
  - s.2(1): "computer program" means a program which is original in that it is the author's own intellectual creation, including design materials (https://www.irishstatutebook.ie/eli/2000/act/28/section/2/enacted/en/html).
  - s.2(10): "Where an act which would otherwise infringe any of the rights conferred by this Act is permitted under this Act it is irrelevant whether or not there exists any term or condition in an agreement which purports to prohibit or restrict that act." This is a general Irish override of contract terms, wider than Art 8.
  - s.80 (https://www.irishstatutebook.ie/eli/2000/act/28/section/80/enacted/en/html): back-up copies; s.80(2) defines "lawful user" as a person who "whether under a licence ... or otherwise ... has a right to use the program".
  - s.81 (https://www.irishstatutebook.ie/eli/2000/act/28/section/81/enacted/en/html): the decompilation and interoperability exception. A lawful user may copy or translate/adapt "to achieve the interoperability of an independently created computer program with other programs" if the acts are done by the lawful user or on their behalf by an authorised person, "the information necessary to achieve interoperability has not previously been available to the person", and the acts are "confined to the parts of the original program which are necessary to achieve interoperability". s.81(2) restricts onward use of the information (same three limits as Art 6(2)).
  - s.82 (https://www.irishstatutebook.ie/eli/2000/act/28/section/82/enacted/en/html): s.82(1) error correction and use per intended purpose; s.82(2) observe, study or test the functioning of the program, "where he or she does so while performing any of the acts of loading, displaying, running, transmitting or storing the program which he or she is authorised to do".
  - s.374 (https://www.irishstatutebook.ie/eli/2000/act/28/section/374/enacted/en/html): rights protection measures do not stop permitted acts, including "any act of circumvention required to effect such permitted acts". Not obviously engaged here, since no technical protection measure was reported as circumvented, but relevant if the APK or bytecode used any.
- Differences from the Directive worth noting (my reading, Medium confidence): the Irish s.81 omits "indispensable" and "readily" (it says "has not previously been available"). A court would still read it consistently with the Directive, so do not rely on the softer wording. s.81 and s.82 do not themselves contain the Art 8 nullity sentence, but s.2(10) does the same job for any permitted act.

So the brief's "ss 80 to 81 or equivalents" is right, with s.82 for observe/study and s.2(10) for contract override.

### 3.3 CJEU case law

- C-406/10 SAS Institute Inc v World Programming Ltd, Grand Chamber, 2 May 2012, ECLI:EU:C:2012:259 [P], read at https://eur-lex.europa.eu/legal-content/EN/TXT/HTML/?uri=CELEX:62010CJ0406 .
  - Ruling 1: "neither the functionality of a computer program nor the programming language and the format of data files used in a computer program in order to exploit certain of its functions constitute a form of expression of that program and, as such, are not protected by copyright".
  - Ruling 2 and para 61: a lawful licensee who did not have access to the source code but "merely studied, observed and tested that program in order to reproduce its functionality in a second program" does not infringe copyright; the licence cannot prevent determining the ideas and principles (para 59).
  - Paras 66 to 67: keywords, syntax, commands and options are, "considered in isolation, ... not, as such, an intellectual creation", but their "choice, sequence and combination" can express creativity (relevant to copying a manual or other literary text, and by analogy to copying a long structured set of query texts).
  - Limits: SAS concerned studying a running licensed program without access to code. It did not decide the scope of Art 6 decompilation, and it did not decide anything about APIs as such or about server interfaces.
- C-13/20 Top System SA v Belgian State, Fifth Chamber, 6 October 2021, ECLI:EU:C:2021:811 [P via mirror], read at https://ipcuria.eu/case?reference=C-13%2F20 . Held that a lawful purchaser may decompile to correct errors under Art 5(1), without meeting Art 6, but only "to the extent necessary" and in compliance with contract conditions. Commentary [C]: https://www.technologylawdispatch.com/2021/10/in-the-courts/ecj-top-system-ruling-grants-right-to-correct-software-errors and https://www.scl.org/12394-court-of-justice-rules-that-software-buyers-can-decompile-programs-to-correct-errors . Relevance here is low: alexactl is not correcting errors in the Alexa app. It does show the CJEU reads Art 5 and Art 6 as separate regimes with their own limits. I could not fetch EUR-Lex for this case (bot wall). Confidence: Medium.
- Google LLC v Oracle America Inc, 593 U.S. 1 (2021) [C, US only]: the US Supreme Court held that Google's copying of Java SE API declaring code was fair use, assuming without deciding that the code is copyrightable (https://supreme.justia.com/cases/federal/us/593/18-956 and a CRS summary at https://www.congress.gov/crs_external_products/LSB/HTML/LSB10597.web.html). Not EU law, useful only as persuasive context. It did not decide that APIs are free of copyright.

## 4. What Art 6 permits and does not, and whether this project fits

Checklist against Art 6 / s.81 (confidence per row):

| Condition | Fit for alexactl | Confidence |
|---|---|---|
| Person must have a "right to use a copy" (lawful user) | The owner is an Amazon customer entitled to use the Alexa app, but the analysed copy came from APKPure, not from Amazon or an app store. A court could say the right to use attaches to the programme, not to a particular copy, or could say the mirror copy is not a "lawful copy" (the CRRA headline for s.81 is "Lawful copies of computer programs"). Mitigated by the signature check showing it is Amazon's signed binary. Recommend: also install the same version from Google Play or Amazon's own channel on a device you own for future analysis. | Medium to Low |
| Purpose: interoperability of an "independently created computer program" | alexactl is written independently and does not reuse app code. | Medium to High |
| Interoperate "with other programs" | The decompiled program is the Alexa app. alexactl interoperates with Amazon's cloud (a server program that was not decompiled), using protocol facts the app contains. Whether "other programs" extends to a remote service the app talks to, rather than the app itself, is untested. Commonly argued as fitting. | Low to Medium |
| Reproduction/translation "indispensable" to obtain the information | The Hermes strings and the call sites are the only first-party source for the GraphQL surface. Community sources (alexa-remote2 etc.) exist but are second hand and incomplete, as `alexa-api-sources.md` itself shows. | Medium |
| Information "not previously readily available" | Amazon publishes no documentation for these app-private endpoints. But open-source projects (alexa-remote2, alexapy) already document a large part of the surface. A court might say the information was readily available for what they cover. The new parts (GraphQL groups, endpoint features) were not. | Medium |
| Acts "confined to the parts ... necessary" | Extracting every string (1003 paths, 509 GraphQL documents) is wider than "the commands alexactl uses" (devices, groups, routines). This is the weakest condition. Mitigation: keep the raw dump private (already in `rev/`), publish and rely on only the subset alexactl needs. | Low to Medium |
| Info not used for goals other than interoperability, not given to others except where necessary | The spec is for the owner's client. Publishing it would hand the information to others, which s.81(2)(b)/Art 6(2)(b) allows only "when necessary for the interoperability of the independently created computer program". Open-source distribution of a client library that other people use is arguably that, but it is not clear-cut. | Low to Medium |
| Not used for a program "substantially similar in its expression" or competing | alexactl is not an Alexa app clone. It is a CLI for the owner's own account. | High |
| Berne three-step limit (Art 6(3)) | A personal-use client does not compete with the Alexa app's normal exploitation. | Medium |

Is an API client for the owner's own use inside Art 6? Probably yes for the personal-use phase, with the caveats above. The weakest points are scope (extract only what you need), the mirror copy and "other programs". The repo is public (verified 2026-12-01), so the "given to others" condition is the live question for every push and release.

Art 5(3) / s.82(2) (observe, study, test) applies only "while performing" loading, running and so on. Static decompilation without running the app is not that (it is a reproduction and translation of code), so it falls under Art 6 / s.81, not 5(3). The SAS reasoning that studying a running licensed program to learn its functionality is lawful would apply to a future capture session where the owner runs the app on their own phone and watches its traffic (not done so far). That route is generally the more clearly protected one and should be preferred for verification. Confidence: Medium.

Not engaged (as far as reported): anti-circumvention. No encryption or technical protection was reported broken. The APK is a plain signed APK and Hermes bytecode is not an access control. Confidence: Medium (not independently checked).

## 5. Amazon contract terms

All pages fetched 2026-12-01 with web_extract. Quotes are verbatim from the fetched text (curly apostrophes normalised).

### 5.1 Which contract applies to an Irish user

The EU-facing Alexa Terms of Use (https://www.amazon.co.uk/gp/help/customer/display.html?ref_=hp_left_v4_sib&nodeId=G201809740 , "Last Updated: February 25, 2026") is "an agreement between you and Amazon Media EU S.à r.l.", and sits with the Amazon.co.uk Conditions of Use and Sale (https://www.amazon.co.uk/gp/help/customer/display.html?nodeId=201909000 , "Last updated on 28 November, 2025", provided by Amazon Europe Core SARL and Amazon EU SARL). The owner's login used amazon.co.uk, so these apply. I did not find a separate amazon.ie contract in the fetches (not checked whether Ireland is served from the .co.uk terms for Alexa in general, so confirm).

Governing law, Alexa ToU 4.5: "governed by ... the laws of the Grand Duchy of Luxembourg ... If you are a consumer and have your habitual residence in the EU or the UK, you additionally enjoy the protection afforded to you by mandatory provisions of the law of your country of residence. ... non-exclusive jurisdiction of the courts of the District of Luxembourg City, which means that you may bring a claim to enforce your consumer protection rights ... in Luxembourg or in the country in which you live." So Luxembourg law governs the contract, but Irish mandatory law (including the CRRA s.2(10) and the Directive implementation) still applies for a consumer (the Rome I Regulation Art 6 mechanism, [M], not fetched).

### 5.2 Clauses that bite

Amazon.co.uk Conditions of Use, "Additional Amazon Software Terms" (the text is in the Conditions of Use page, section 9 links to it):

- Term 1: "You may use Amazon Software solely for purposes of enabling you to use and enjoy the Amazon Services as provided by Amazon ... You may not incorporate any portion of the Amazon Software into your own programs or compile any portion of it in combination with your own programs, transfer it for use with another service ... You may not use the Amazon Software for any illegal purpose. We may cease providing any Amazon Software and we may terminate your right to use any Amazon Software at any time. Your rights to use the Amazon Software will automatically terminate without notice from us if you fail to comply ..."
- Term 3 "No Reverse Engineering": "Unless explicitly permitted under applicable mandatory law, you may not, and you will not encourage, assist or authorise any other person to copy, modify, reverse engineer, decompile or disassemble, apply any other process or procedure to derive the source code or other underlying components (such as a model, model parameters, or model weights), or otherwise tamper with, the Amazon Software, whether in whole or in part, or create any derivative works from or of the Amazon Software."
- The US version (https://www.amazon.com/conditionsofuse , "Last updated: August 14, 2026") has the same item 3 but without the mandatory-law carve-out: "You may not reverse engineer, decompile or disassemble, tamper with, apply any other process or procedure to derive the source code or other underlying components ... or bypass any security associated with the Amazon Software, whether in whole or in part." The US Alexa ToU (https://www.amazon.com/gp/help/customer/display.html?nodeId=201809740) is with Amazon.com Services LLC; it is not the owner's contract if the EU terms apply.

Robots and data mining:

- UK Conditions of Use, s.3: "you may not utilise any data mining, robots, or similar data gathering and extraction tools to extract (whether once or many times) for re-utilisation any substantial parts of the content of any Amazon Service, without our express written consent." This is a database-right style clause. Its wording (extract for re-utilisation substantial parts of the content) does not obviously reach a CLI that reads the owner's own device list for the owner.
- UK Conditions of Use, licence clause: the licence "does not include ... any derivative use of any Amazon Service or its contents; any downloading or copying of account information for the benefit of another merchant; or any use of data mining, robots, or similar data gathering and extraction tools." The US text adds "any downloading, copying, or other use of account information for the benefit of any third party". The "personal and non-commercial use" limit fits the owner's use.
- Alexa ToU 1.2: "You may use Alexa only for personal and non-commercial use, and your use of Alexa must comply with the Alexa and Amazon Devices Acceptable Use Policy. You may use the Software only on or through an Alexa Enabled Product or Auxiliary Product." The AUP (https://www.amazon.com/gp/help/customer/display.html?nodeId=TTFAPMmEqemeDWZaWf , "Last Updated: January 1, 2026", fetched in extract with the prohibition list cut) includes: "No Circumvention. You may not circumvent, or attempt to circumvent, any measures designed to ensure the safety, security, or intended functionality of the Services ...". If alexactl replays the app's device registration or user agent to look like the app, Amazon could argue that is circumvention. Not verified how the AUP applies in the EU version.

New: Agent Terms (both UK and US Conditions of Use):

- "The terms in this section ("Agent Terms") apply if you use, allow, enable, or cause the deployment of an Agent to access, use, or interact with any Amazon Services. ... "Agent" means any software or service that takes autonomous or semi-autonomous action on behalf of, or at the instruction of, any person or entity."
- "No Agent may access, use, or interact with Amazon Services unless, at all times, it identifies itself ..." and must "In all HTTP/HTTPS requests, identify that the request is from an Agent and disclose the name of the Agent by including the following in the request's user agent string: "Agent/[agent name]"" and "Not conceal or obfuscate that any access, use, or interactions are from an Agent ..." and "Not circumvent or otherwise avoid any measure intended to block, limit, modify, or control whether and how Agents access, use, or interact with an Amazon Service." Also: "At our sole discretion, we may limit, including by technical measures, whether and how any Agent accesses, uses, and interacts with Amazon Services."
- Whether a CLI that executes one command per user instruction is "autonomous or semi-autonomous" is unclear. Scheduled or push-driven automation would more clearly fit. Practical mitigation for alexactl: send a truthful user agent that names the tool, and do not mimic the Alexa app's user agent if you can avoid it (a design choice for the owner and solicitor, noting the app-impersonation approach is what the community libraries use). Confidence: Medium for the text, Low for the interpretation.

Termination and suspension:

- Alexa ToU 4.4 (UK): "We may terminate this Agreement with 14 days' notice for convenience. We may terminate this Agreement immediately by notice if we consider that (a) your use of Alexa materially breaches this Agreement or any applicable law, or (b) involves fraud or misuse of Alexa, or is harmful to our interests or another user. In case of such termination, Amazon may immediately revoke your access to Alexa (including any Alexa Subscription ...) without refund of any fees." Alexa ToU 4.2 allows changes to Alexa and to the terms. Conditions of Use (US) reserve "the right to refuse service, terminate accounts, terminate your rights to use Amazon Services ... in its sole discretion." (UK equivalent not located in the fetched excerpt, not confirmed.) UK 4.6 caps liability at 50 pounds sterling but preserves statutory consumer rights and fraud liability.
- The UK Conditions of Use state access "may also be occasionally suspended or restricted".

### 5.3 Developer terms

I did not fetch the Alexa Skills Kit / Alexa Voice Service developer agreements (https://developer.amazon.com/support/legal/alexa/alexa-voice-service-terms ... not fetched, URL not verified). These bind people who build skills or AVS products and are not the owner's relationship (the owner uses the consumer app API, not an ASK or AVS registration). Treat as not applicable unless alexactl ever registers a skill or an AVS device. Confidence: Low on content, Medium on non-applicability.

### 5.4 Is it enforceable against an EU consumer?

My assessment, all Medium or Low confidence and flagged for a solicitor:

- The reverse-engineering clause is partly void and partly valid. To the extent that the study or decompilation satisfies s.81 or Art 6, the clause is "null and void" (Art 8 second paragraph, and CRRA s.2(10) makes the term irrelevant). Amazon's own EU text concedes this with "Unless explicitly permitted under applicable mandatory law". SAS para 59 also says a licence cannot stop a lawful user determining the ideas and principles when running the program. To the extent the acts exceed the exception (taking the whole bundle, or distributing Amazon's code, or a non-lawful-user copy) the clause is a normal contract term and Amazon can rely on it.
- The ban on "tamper with", "bypass any security" and the AUP no-circumvention term are not covered by Art 8 (which voids only terms contrary to Art 6 and Art 5(2) and (3)). Replaying app credentials, impersonating a device or avoiding rate limits could be a breach of those terms even if the study was lawful. Confidence: Medium.
- Formation: the Alexa ToU is accepted by use ("By using Alexa, you agree"). Browsewrap and click-through enforceability against Irish consumers under Luxembourg governing law was not researched. [M] Irish consumer law (Consumer Rights Act 2022, and the Unfair Terms Directive 93/13/EEC) polices unfair terms such as broad one-sided termination rights. I did not fetch either text and cannot give section numbers. Flag for the solicitor.
- Remedy exposure for a breach is mostly termination of the account and perhaps damages in theory. A lawsuit against an individual hobbyist for this was not found in my searches.

### 5.5 Practical consequences and reports

- No report was found of Amazon suspending an account for using alexa-remote2, alexapy or alexa_media_player (searched 2026-12-01). The searches returned only: login breakage and captcha loops in Home Assistant (https://community.home-assistant.io/t/echo-devices-alexa-as-media-player-testers-needed/58639?page=234 , a user "managed to lock myself out of amazon" and needed a password reset), openHAB's reports that Amazon changed or disabled flows (https://github.com/openhab/openhab-addons/issues/19624 and https://community.openhab.org/t/amazon-alexa-account-login-issue/164849), and a GitHub ADR from a third-party project noting that using the private API "is against Amazon's terms" (https://github.com/adrianeyre/media-centre/blob/main/docs/architectural-decision-record/0011-echo-devices-are-controlled-through-the-alexa-apps-private-api.md , [C]). The alexa_media_player README says "this mimics the Alexa app but Amazon may cut off access at anytime" (https://raw.githubusercontent.com/alandtse/alexa_media_player/dev/README.md).
- Absence of reports is weak evidence. Account termination affects Alexa, Echo devices, and potentially the wider Amazon account (orders, Prime, Kindle, Audible). Alexa ToU 4.4 limits the stated revocation to "access to Alexa", but a general account termination clause exists in the Conditions of Use. Mitigation: use a secondary Amazon household login or test account where possible, keep dry-run defaults, keep a snapshot before deletes (already in alexactl), keep rate limits low, and do not use a primary Prime account for risky experiments. Confidence: Medium.

## 6. Criminal law and US context

### 6.1 Ireland: Criminal Justice (Offences Relating to Information Systems) Act 2017 [P]

Read at https://www.irishstatutebook.ie/eli/2017/act/11/enacted/en/html (index) and https://www.irishstatutebook.ie/eli/2017/act/11/section/2/enacted/en/html (s.2). The Act implements Directive 2013/40/EU.

- s.2: "A person who, without lawful authority or reasonable excuse, intentionally accesses an information system by infringing a security measure shall be guilty of an offence."
- The Act also covers interference with systems and data (ss.3 and 4), interception (s.5) and tools or credentials used for those offences (s.6). I only read s.2; the text of ss.3 to 6 was not fetched.
- Why it is likely not engaged for the owner: (a) the owner authenticates with their own credentials, through a normal sign-in flow (including the proxy or registration flow used by alexa-cookie), so the access is with the account holder's authority; (b) there is no "infringing a security measure" in the sense of breaking or bypassing one; (c) a breach of terms of use is a civil matter, not necessarily "without lawful authority". I did not find Irish case law on whether a contractual breach alone removes "lawful authority". Confidence: Medium. Caution: s.3 (interference) could matter if automation loads Amazon's servers abnormally (rate limiting reduces this), and s.2 could matter if the tool were used on accounts other than the owner's, or used to evade a captcha or lockout. The alexa-cookie README itself describes a proxy that lets the user solve captchas, which is human interaction, not evasion.

### 6.2 US (context only, for people outside the EU)

- 17 U.S.C. s.1201(f) [P], read at https://www.law.cornell.edu/uscode/text/17/1201 : a person who has lawfully obtained the right to use a copy of a computer program may circumvent an access control "for the sole purpose of identifying and analyzing those elements of the program that are necessary to achieve interoperability of an independently created computer program with other programs, and that have not previously been readily available to the person engaging in the circumvention, to the extent any such acts of identification and analysis do not constitute infringement under this title" (paragraph (f)(1)), with (f)(2) and (f)(3) for means and for sharing, and (f)(4) defining interoperability. It is narrow, only applies if circumvention of a technical measure is needed, and the 1201(f) text I got was an extract with the middle cut, so the paragraph numbering is from the page links, not a full read. Confidence: Medium.
- CFAA, 18 U.S.C. s.1030 [P not fetched]: Van Buren v United States, 593 U.S. 374 (2021) [C] (https://supreme.justia.com/cases/federal/us/593/19-783 , summary at https://www.lawandforensics.com/case-law/van-buren-v-united-states) took a "gates-up-or-down" approach: using access you are entitled to for a purpose a policy forbids is not "exceeds authorized access". It left open whether the gates are defined by contract. Not relevant to an Irish resident beyond comfort, and not relevant if Amazon's servers are reached from the EU, but it is why US-based users face lower CFAA risk for own-account use than the old "terms of use breach is a crime" theory suggested. Confidence: Medium.
- US contract law and arbitration: the US Conditions of Use contain a JAMS arbitration clause and class waiver. The EU Alexa terms use Luxembourg courts. Non-EU users should read their own terms.

## 7. GDPR and privacy

Caution: I only fetched navigation pages of gdpr-info.eu (https://gdpr-info.eu/art-2-gdpr/ and /art-4-gdpr/ returned the site shell and links, not the Article text). The Article numbers below are from memory [M] and well known, but unverified in this session. Confidence: Medium.

- Personal data in recorded API responses: Alexa account name, email, device names (often include a person's name or room), device serial numbers and MAC addresses (online identifiers, Art 4(1)), household and address data in smart-home or routine payloads, voice history text, contact names, cookies, CSRF tokens and refresh tokens (credentials, not personal data in themselves, but account takeover material).
- For purely personal use, Art 2(2)(c) (processing "by a natural person in the course of a purely personal or household activity") takes the owner's own handling of their own data outside GDPR. This does not cover publishing it. Putting fixtures with other people's data in a public repo is a disclosure to the world, and household members (children, partners) are third-party data subjects.
- Redaction rules for fixtures committed to git: replace names, emails, serials, MACs, IPs, addresses, locations, customer IDs, directed IDs, device account IDs, phone numbers and voice transcripts with stable fake placeholders. Strip all cookies, tokens, `csrf`, `refresh_token`, `macDms`, `adp_token` and `device_private_key`. Keep structure, types and enum values. Add a pre-commit secret and PII scanner. Re-check git history, not only the working tree (a redaction after commit still leaves it in history). `docs/development.md` says the recorded fixtures are redacted, and `redactText` is used for output. Verify with a scan before publishing. The first live reads were done 2026-11-30, so fixtures from live accounts are the ones at issue.
- Publishing the spec: facts about the interface (path templates, field names) are not personal data. Do not include real IDs or example values taken from the owner's account in the spec (for example real device serial numbers or a real homeId). A spec with real account examples becomes personal data publication.
- If the owner stores Alexa interactions outside Amazon (audit log, snapshots before deletes), these local files hold personal data of the household. Local personal use is exempt (above), but keep them out of git (check `.gitignore`).
- If third parties ever use alexactl, the project maintainer is not their controller merely by publishing code. If alexactl added telemetry or shared logs, that would change. Not applicable now. Confidence: Medium.

## 8. What is safe to publish (the repository is public)

| Item | Risk | Recommendation | Confidence |
|---|---|---|---|
| Spec facts: hosts, paths, header names, auth flow description, field names, enum values, operation names | Low. Facts and interface identifiers, covered by Art 1(2) and SAS ruling 1. Possible residual risk under contract (reverse engineering clause) and database right if you publish a "substantial" extract of a database of paths. A list of 893 base paths is machine-derived and not creative, but is a systematic list. | Publish a curated, hand-organised spec limited to what alexactl implements, describing observed behaviour in your own words. | Medium |
| Verbatim GraphQL documents and long string literals from the app | Medium to High. Long, structured query documents could be original expression (SAS paras 66 to 67 choice and combination logic) and are Amazon's code. Reproducing them in a public repo is publication of copied code, not interoperability use. | Do not publish verbatim documents. Re-derive minimal queries (only fields you need, your own formatting, your own variable naming) or describe the operation and fields. If you must keep a query as a string in code, that string is the functional minimum needed to talk to the server, but keep it short, and do not copy comments or fragment libraries wholesale. Consider quoting only operation names and input type names. | Medium |
| Decompiled source (jadx output), Hermes disassembly, call-site dumps | High. This is a copy or translation of Amazon's code. | Keep out of the repo. `rev/` must be committed to `.gitignore` before any push (currently an uncommitted change). Also check other places `rev` artefacts or the string dump could land. | High |
| The APK or XAPK | High. Redistribution of Amazon's binary; also an APKPure derived copy. | Never publish, never add to git, never attach to releases, do not link to a mirror as "the download". State the version and the SHA-256 of the base APK if you want reproducibility, without linking a download. | High |
| Package name and version, e.g. `com.amazon.dee.app` v2.2.734327.0 | Low. A factual identifier. | OK to mention. Name only as a reference, not as a trademark use. | High |
| Provenance note (`alexa-apk-provenance.md`) with certificate hashes | Low. Factual hashes. Contains the account/dev-machine paths (`rev/tools/venv`), check for personal path leaks. | OK after a read for private paths. | Medium |
| Amazon trademarks and logos (Amazon, Alexa, Echo, Prime logo or word marks) | Medium for logos or branding that suggest affiliation. Low for nominative factual use in text. Amazon's own Conditions of Use say "Amazon's trademarks and trade dress may not be used in connection with any product or service that is not Amazon's or in any manner that is likely to cause confusion among customers." | No logos, no icon that mimics Amazon or Alexa. Use plain text. Add the disclaimer below. | Medium |
| The project name "alexactl" | Low to Medium. It incorporates ALEXA, a mark Apollon77's projects state belongs to "AMAZON TECHNOLOGIES, INC." (stated in alexa-remote2 README). The `ctl` pattern signals a control tool, not an Amazon product, but "Alexa" in a product name is the most common trigger for a takedown. EU trade mark law allows descriptive/necessary use to indicate intended purpose (I did not fetch the EU Trade Mark Regulation text here, [M]). | The repository is public (verified 2026-12-01 with `gh`), so decide now: consider a name that does not lead with the mark, or keep it and always lead with "unofficial" and the disclaimer. Check trade mark searches (EUIPO TMview, Irish register) for ALEXA classes 9, 42 and for ALEXACTL before launch. | Low to Medium |
| Real fixtures from the live account | See section 7. | Redact, scan, and do not commit raw recordings. | High |
| Licence (MIT) | Fine for your own code. Does not license Amazon's text. If you embed any Amazon text, the MIT licence does not clear it. | Keep third-party notices for alexa-remote2 and other dependencies. | High |

Suggested disclaimer text for the README (draft, for solicitor review):

> alexactl is an unofficial, independent project. It is not affiliated with, endorsed by or sponsored by Amazon. Alexa, Echo and Amazon are trademarks of Amazon.com, Inc. or its affiliates. alexactl uses an undocumented interface that Amazon can change or block at any time. Using it may breach Amazon's terms of use and may lead to Amazon limiting or closing your account. Use it only with your own account and at your own risk. Never share your session files. No Amazon software is included in this repository.

## 9. How comparable open source projects handle it

All fetched 2026-12-01.

- alexa-remote2 (Apollon77), https://raw.githubusercontent.com/Apollon77/alexa-remote/master/README.md [P for what the project says]: a "Disclaimer" that "All product and company names or logos are trademarks™ or registered® trademarks of their respective holders. Use of them does not imply any affiliation with or endorsement by them or any associated subsidiaries! This personal project is maintained in spare time and has no business goal." and "ALEXA is a trademark of AMAZON TECHNOLOGIES, INC." It credits earlier shell scripts and the openHAB binding for API knowledge (the lineage described in `alexa-api-sources.md`). No ToS warning, no reverse engineering statement.
- alexa-cookie2 (Apollon77), https://raw.githubusercontent.com/Apollon77/alexa-cookie/master/README.md: the same disclaimer. It states it registers a device at Amazon "more 'as the Amazon mobile Apps'" and that without storing the registration data "a new device is created each time ... such a device is like a mobile phone where you use the Alexa App with". So these libraries do impersonate the mobile app.
- alexa_media_player (alandtse), https://github.com/alandtse/alexa_media_player and its README: "This is a custom component to allow control of Amazon Alexa devices in Home Assistant using the unofficial Alexa API. Please note this mimics the Alexa app but Amazon may cut off access at anytime." Licence Apache-2.0. It documents cookie files as credentials that "should not be shared or attached to issues". It does not carry a trademark disclaimer in the fetched README (the fetch was truncated in the middle, so a disclaimer might sit elsewhere).
- alexapy: the GitHub and GitLab README URLs I tried (alandtse/alexapy, keatontaylor/alexapy on GitHub and GitLab) returned 404, so I could not read its README or disclaimer. Not verified.
- openHAB amazonechocontrol binding and the media-centre ADR above: the ADR says plainly "Using the Alexa app's API this way is against Amazon's terms ... It is the owner's account and the owner's decision" and makes the feature opt-in with a warning before sign-in. This is a useful pattern.
- Home Assistant's own built-in Alexa Devices integration uses `aioamazondevices` (seen in a search snippet about "Alexa Devices integration ... aioamazondevices", [C, a Facebook group post]); I did not check its legal posture. If it ships in HA core, it shows that a major open-source project accepted the unofficial-API approach, but I did not verify that claim beyond a snippet.
- None of these projects published an APK or decompiled source, and none (in the fetched READMEs) mention EU Software Directive exceptions. All lean on "personal project" and trademark non-affiliation. No evidence of takedown notices from Amazon against these projects was found in my searches (absence of evidence, Medium).

## 10. Practical checklist

The repository is already public (verified 2026-12-01), so these items gate every push of new research documents and every release, not a future visibility change:
1. Commit `rev/` into `.gitignore` (currently uncommitted), and confirm `git ls-files rev` is empty (verified now: it is). Also scan history for any earlier commit of rev content, APK hashes are fine, binaries are not.
2. Remove or rewrite verbatim Amazon GraphQL documents and long literals from `docs/research/alexa-app-api-spec.md` and `alexa-app-rest-callsites.md` before they are published, or keep those two files private and publish a curated spec of only what alexactl implements.
3. Add the non-affiliation and risk disclaimer to the README. Add a short "Legal and risk" section linking here.
4. Keep the "dry-run by default", audit log and snapshot-before-delete protections. They also serve as evidence that the use was careful and personal.
5. Check what user agent alexactl and alexa-remote2 send (done: every request carries `Agent/alexactl`, see safety.md). Decide with advice whether to identify as an agent per the Agent Terms, and whether the bounded user agent ladder after a 403 (plan D6 rule 9, gate OG-LADDER) is acceptable.
6. Scan fixtures and logs for PII and secrets (names, serials, tokens). Check git history.
7. Pick a trademark-safe project name or accept the risk knowingly. Search TMview and the Irish register.
8. For verification that reduces Art 6 exposure, prefer observation of your own running app on your own device (SAS/Art 5(3) style) over further static extraction.
9. Obtain the app from Google Play or Amazon's own channel for further analysis.
10. Test writes against a secondary or disposable Amazon account where possible, because deletion of devices and group edits are the highest impact actions.
11. Keep copies of the version of the terms you relied on (screenshots with dates) since Amazon edits them often. Section 5 reflects terms fetched 2026-12-01.
12. If a takedown or letter arrives, comply quickly for specific content, then take advice before responding on the law.

## Owner decision

Recorded by the owner on 2026-12-01 (answers to the consolidated questions of `docs/plans/alexa-client-implementation.md`). Not legal advice and not a solicitor's opinion. Items marked open still need the owner or a solicitor.

- Repository visibility: the repository is PUBLIC (verified with `gh`, visibility PUBLIC). The earlier plan wording "proceed privately" is withdrawn. Consequence: every release artefact and package of this repository is public, so OG-LEGAL covers every release of `lib/alexa-client` and of alexactl, not only a future visibility change.
- Hold rule: new research documents (this file, `alexa-app-api-spec.md`, `alexa-app-rest-callsites.md`, `alexa-api-sources.md`, `alexa-apk-provenance.md`, and the plans and reviews under `docs/plans/`) stay OUT of `origin`. They may be committed locally later but are not pushed until they pass the publication hygiene of sections 8 and 10: verbatim Amazon query text removed or rewritten, personal paths removed, the trademark and non-affiliation disclaimer in place, and fixtures redacted and scanned. The owner approves any push explicitly.
- Residual history exposure: a real endpoint id and a third party's name were committed earlier in `docs/todo.md` (commit cc9252b) and remain in git history. The owner chose to scrub the working tree only and not to rewrite history (2026-12-01). The working tree no longer contains either value (replaced by `<dangling-endpoint-id>` and a generic description). Anyone can still read them from history of the public repository.
- Packaging: `lib/alexa-client` is its own package, built in CI and published to the repository's GitHub Packages npm registry. Because the repository is public, OG-LEGAL applies to every release of it. alexactl consumes it by subpath import and the packaging spike T1.5 must prove that the root tarball, deb, rpm, desktop and Homebrew staging work on all six CI cells with the library bundled or copied, not resolved from the registry.
- Identity ladder: opt in, bounded, logged, behind OG-LADDER; the `Agent/alexactl` postfix stays in every profile; `P1` and `P2` come from strings shipped in the app and `P3` is disabled; the ladder module is NOT exported from the published package. Whether the ladder is acceptable under the Agent Terms is open (section 11, questions 5, 11 and 12).
- Spec scope and verification: the committed spec is trimmed to the operations alexactl uses. The APKMirror comparison must close before the write phases (T8.3, T9.2, T10.3). The signing certificate SHA-256 `2f19adeb284eb36f7f07786152b9a1d14b21653203ad0b04ebbf9c73ab6d7625` already matched APKMirror's page for 2.2.530770.0; open: the page fingerprint for 2.2.734327.0 (the owner reads it in a browser) and an optional dex hash comparison.
- Account for live steps (OG-ACCT): the owner's real account, with minimal traffic and the limits written in `safety.md` ("Live traffic limits on the owner's account"). The owner accepts that Amazon limiting access would hit this account. This statement satisfies OG-ACCT. Section 10 item 10 (a secondary or disposable account) is knowingly not followed.
- Marketplace host `alexa.amazon.co.uk` and the marketplace may appear in git (already public in README and `docs/todo.md`). Account id, customer id, email, device names, serials and similar stay out, enforced by the structural scanner of plan T0.7.
- Project name: not decided in this round. The package names `alexactl` and `@andremmfaria/alexa-client` stand until the owner decides, and the trademark question (section 8) stays open. The README non-affiliation disclaimer (section 10 item 3) is likewise open and must exist before any release that follows this decision.
- Solicitor: no consultation is recorded, so the questions of section 11 stay open. Section 10 checklist: item 1 is plan task T0.7 part a (commit the `rev/` line of `.gitignore`), item 5 is partly done (the agent token is in place), the rest are open.

## 11. Questions for an Irish solicitor (IP and technology)

1. Does the analysis of an APK obtained from APKPure make me a "lawful user" under s.80(2) and s.81 CRRA 2000, and does s.81 as I used it (static analysis, extraction of whole string tables) meet "confined to the parts ... necessary"?
2. Does interoperability with a remote cloud service (not the decompiled program) count as interoperability "with other programs" under s.81 / Art 6?
3. If I publish a curated API spec and an open-source client, am I within s.81(2)(b) ("given to persons ... except where necessary for the interoperability"), or does publishing exceed it?
4. How likely is it that Amazon's UK/EU software terms bind me (formation, unfair terms, Consumer Rights Act 2022), and how do the Luxembourg governing law clause and Irish mandatory consumer law interact for the no-reverse-engineering and no-circumvention terms?
5. Is my client an "Agent" under Amazon's Agent Terms, and what should I put in the user agent string?
6. Is replaying the app's device registration and user agent a "security measure" circumvention for s.2 of the 2017 Act, or merely a terms breach?
7. May I use "alexa" in the project name, and what disclaimer wording does Irish and EU trade mark law require or recommend?
8. What is my exposure under GDPR if fixtures or logs published by mistake contained household members' data, and what is the right redaction standard?
9. What should I do if Amazon closes my account (consumer rights, Alexa device warranty, digital content rules)?
10. Does it matter that the project is MIT-licensed and that others may use it commercially?
11. Is a bounded, logged change of the user agent to another documented app identity after an HTTP 403 on a read, with `Agent/alexactl` always present, circumvention of a measure that limits agent access under the Agent Terms or the Acceptable Use Policy no circumvention term?
12. Does shipping that identity ladder in a published package change the answer to 11 or to 5?

## 12. Claims not verified

- EUR-Lex text of Directive 2009/24/EC and judgment C-13/20 (bot wall). Used legislation.gov.uk and ipcuria.eu mirrors.
- Whether S.I. 26/1993 is still in force or was revoked by the CRRA 2000, and whether CRRA ss.2, 80 to 82 and 374 have been amended since the "enacted" versions I read.
- Irish case law on ss.80 to 82 or on "lawful user" (none searched).
- CJEU Top System details beyond the ruling and commentary (EUR-Lex unavailable).
- Whether Amazon applies the amazon.co.uk Alexa terms to Irish customers specifically (no separate amazon.ie terms found).
- Whether the UK Conditions of Use contain a "terminate accounts" clause equivalent to the US text (not found in excerpts).
- Alexa Skills Kit and AVS developer terms (not fetched).
- Rome I Art 6, Consumer Rights Act 2022, Unfair Terms Directive 93/13, GDPR Article text (Arts 2, 4), EU Trade Mark Regulation (all from memory or not fetched).
- Irish case law or guidance on whether a contract breach negates "lawful authority" under s.2 of the 2017 Act, and the text of ss.3 to 6 of that Act.
- alexapy README and disclaimer (URLs returned 404).
- Whether Amazon ever suspended an account for unofficial API use. Searches found login lockouts but no confirmed bans.
- 17 U.S.C. s.1201(f) paragraph numbering (read from a truncated extract).
- Whether any technical protection measure was bypassed in the analysis (not checked beyond the notes in the repo).
- Home Assistant core's built-in Alexa Devices integration legal posture (snippet only).

## 13. Sources

Primary [P]:
- https://www.legislation.gov.uk/eudr/2009/24/article/1 , /article/5 , /article/6 , /article/8 : Directive 2009/24/EC text.
- https://www.irishstatutebook.ie/eli/1993/si/26/made/en/print : S.I. 26/1993.
- https://www.irishstatutebook.ie/eli/2000/act/28/section/2/enacted/en/html , /section/80/ , /section/81/ , /section/82/ , /section/374/ : CRRA 2000.
- https://www.irishstatutebook.ie/eli/2017/act/11/enacted/en/html and /section/2/enacted/en/html : Criminal Justice (Offences Relating to Information Systems) Act 2017.
- https://eur-lex.europa.eu/legal-content/EN/TXT/HTML/?uri=CELEX:62010CJ0406 : C-406/10 SAS Institute v World Programming.
- https://ipcuria.eu/case?reference=C-13%2F20 : C-13/20 Top System.
- https://www.law.cornell.edu/uscode/text/17/1201 : 17 U.S.C. s.1201.
- https://www.amazon.co.uk/gp/help/customer/display.html?ref_=hp_left_v4_sib&nodeId=G201809740 : Alexa Terms of Use (EU/UK), fetched 2026-12-01.
- https://www.amazon.co.uk/gp/help/customer/display.html?nodeId=201909000 : Amazon.co.uk Conditions of Use and Sale, fetched 2026-12-01.
- https://www.amazon.com/conditionsofuse and https://www.amazon.com/gp/help/customer/display.html?nodeId=201809740 : US Conditions of Use and Alexa ToU, fetched 2026-12-01.
- https://www.amazon.com/gp/help/customer/display.html?nodeId=TTFAPMmEqemeDWZaWf : Alexa and Amazon Devices Acceptable Use Policy, fetched 2026-12-01.
- Repo files: docs/research/alexa-apk-provenance.md, alexa-app-api-spec.md, alexa-api-sources.md, docs/development.md, README.md.

Commentary [C]:
- https://www.technologylawdispatch.com/2021/10/in-the-courts/ecj-top-system-ruling-grants-right-to-correct-software-errors and https://www.scl.org/12394-court-of-justice-rules-that-software-buyers-can-decompile-programs-to-correct-errors : Top System.
- https://supreme.justia.com/cases/federal/us/593/18-956 and https://www.congress.gov/crs_external_products/LSB/HTML/LSB10597.web.html : Google v Oracle.
- https://supreme.justia.com/cases/federal/us/593/19-783 and https://www.lawandforensics.com/case-law/van-buren-v-united-states : Van Buren.
- https://raw.githubusercontent.com/Apollon77/alexa-remote/master/README.md , https://raw.githubusercontent.com/Apollon77/alexa-cookie/master/README.md , https://raw.githubusercontent.com/alandtse/alexa_media_player/dev/README.md , https://github.com/adrianeyre/media-centre/blob/main/docs/architectural-decision-record/0011-echo-devices-are-controlled-through-the-alexa-apps-private-api.md , https://github.com/openhab/openhab-addons/issues/19624 , https://community.openhab.org/t/amazon-alexa-account-login-issue/164849 , https://community.home-assistant.io/t/echo-devices-alexa-as-media-player-testers-needed/58639?page=234 : project READMEs and user reports.

This document is research, not legal advice.
