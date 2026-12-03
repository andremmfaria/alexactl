# Alexa APK provenance check

Date: 2026-12-01. Subject: `rev/xapk/com.amazon.dee.app.apk` (extracted from the APKPure `rev/com.amazon.dee.app.xapk`, sha256 `72089fc00d833b4cbcf948495d1b521df9e8d5cb3c61e6e66475626cb1be0740`).

## Summary

Verdict: medium-high trust. The APKPure base APK is the correct version, is validly signed (APK Signature Scheme v2 and v3) by "Amazon Services LLC", and its signing certificate SHA-1 matches an independent public listing of an older Alexa APK (Softpedia). The direct comparison with APKMirror's own certificate fingerprint for the same version could not be made, because APKMirror is behind Cloudflare (HTTP 403 and an "Attention Required" challenge for both curl and the browser tool) and its fingerprint block is not rendered in the text extract. No APKMirror file was downloaded, so dex hashes were not compared.

## Findings

### APKPure copy (computed locally on devel with androguard in `rev/tools/venv`)

| Item | Value |
|---|---|
| Package | com.amazon.dee.app |
| versionName / versionCode | 2.2.734327.0 / 967032705 (matches `manifest.json`) |
| Base APK sha256 | `9c565b05909226817bd68a5a3310315c3345967d260b9caee8fbaee3444a320f` |
| Signature schemes | v1 absent, v2 present, v3 present |
| Signer subject | CN=Amazon Services LLC, OU=Java Object Signing, O=Amazon Services LLC, L=Las Vegas, ST=Nevada, C=US |
| Issuer | CN=Amazon Self-Sign CA (same OU/O/L/ST/C) |
| Validity | 2009-03-13 to 2033-10-23 |
| Cert SHA-256 | `2f19adeb284eb36f7f07786152b9a1d14b21653203ad0b04ebbf9c73ab6d7625` |
| Cert SHA-1 | `a183524c3c8f8153aad02c0a346aef505fd397ea` |

The long certificate lifetime and the self-signed Amazon CA match what one expects of a long-lived Amazon app signing key.

### APKMirror

- Same version exists: Amazon Alexa 2.2.734327.0 (967032705), uploaded 2026-11-17, bundle (.apkm) with base APK 326.91 MB (MD5 `8eaa914475d90aaf05838cf2205cdcc5`) plus arch and DPI splits. Page text states the base and split APKs "are signed by Amazon Mobile LLC and upgrade your existing app".
- Version and versionCode match the APKPure copy exactly.
- Certificate fingerprint block: read on 2026-12-03 through the Fortress browser (the page's hidden "Safe to Download" modal, no consent banner clicked). APK certificate SHA-256 `2f19adeb284eb36f7f07786152b9a1d14b21653203ad0b04ebbf9c73ab6d7625` and SHA-1 `a183524c3c8f8153aad02c0a346aef505fd397ea`, certificate CN=Amazon Services LLC. The SHA-256 equals the APKPure base APK certificate above in full, and the SHA-1 equals the Softpedia fingerprint. Q9 certificate comparison is closed. APKMirror bundle file hashes: SHA-256 `412418971ba1c0e9c94d55f9684dd4135ea151740993830c1a381bfeb3956271` (the .apkm bundle, not comparable to the APKPure base APK); the dex hash comparison was not done.
- Download: not attempted, it needs the Cloudflare-protected download flow and the file is an .apkm bundle. MD5 of the base APK is the only hash recorded; the APKPure base APK md5 was not computed against it (APKMirror's base may be repacked, so a mismatch would not be conclusive anyway).

### Other source for the cert

Softpedia lists Amazon Alexa 2.2.597262.0 (an older build, Jan 2026) with APK fingerprint `a1:83:52:4c:3c:8f:81:53:aa:d0:2c:0a:34:6a:ef:50:5f:d3:97:ea`. This equals the SHA-1 of the APKPure signing cert above. Seen in a search snippet only; the fetched page extract omitted the field. Same signing key across a roughly 137,000 build span is consistent with continuity of the publisher key.

### Dex hashes of the APKPure base APK (sha256)

20 dex files. For future comparison against an APKMirror base APK:

```
classes.dex   5d31ae6c8790c75995cca78bdc21cc84ecf236e2c53fe89a1efc7b5c0cb9f5c5
classes2.dex  74b6d3ceca112e5f1c70342ad046c1db23adbcb2ff91308fcb0433fcb054f1f3
classes3.dex  dde74ef2725810498d41de8c46d566f3ee37636c0b8205cdd6cf14c317893bac
classes4.dex  bcaf72fcb5cce92c57802da1a48301d85a906ce05a5ea74d70322a33b0336e9e
classes5.dex  015a5d5644ff9778aeb0d5d68c32bddc82cf058390afa81de52ef1170ef2d492
classes6.dex  73836bcd82673cfd634922765a3840ba7aba0135292271f110394fcd605ab228
classes7.dex  dcc5eddc74be376d5a9cf9ca0ed2231414ea6175fef34fc5511d9ea5014b989b
classes8.dex  8445069cb1cf8a78edc6fa4b60620b47c8188e12340fcdcf832140c3d621f578
classes9.dex  28bedee3d1ec4948edb92d57a5422e8df94ed93c5a9b9da7f2a8f60c36afb839
classes10.dex 24d2f41ab90098725b3d6241abf7a482314ed661b9ad686b5934e88faf4f4e82
classes11.dex 85b66a671377087efe08e8c0a1828e7d6a1a244bd742617eb8709ea5061d3494
classes12.dex 121e907be7609afcfcb94810bfbaed09368971fdb35df940f69a7969c829618f
classes13.dex cf86657dd355295ce718e960a2b1fe801edcdf5e29cc4288f7a65a2d06cb827a
classes14.dex bc3bf90180804c9c785739561dfb38d420a0de4d8d0b41754c06330c40bfc14b
classes15.dex f32a4f11802e9a48b02811ca39a30150f0af1370cd6a67fd709c7db611a1da9a
classes16.dex c1f94573373b009a6d89f38382d0a96c8e397907e303d28a8bf38c234ef6a670
classes17.dex 2dd68e32714493cfbb1f7c3a124af154c81ac232e987073fc466cad332d37511
classes18.dex 47b53fccdcbbdddacafeba5165d82d09f121e22d5987adbc5b96b6e09672eda5
classes19.dex 5aa3b4cf37d91f7d0593c088aa80d91befce38ea56268270ac32a59ec5f6ab8f
classes20.dex b03e7d0617249e53bd1c701fa042b151e763285a92a0ed1fd440700c45673609
```

## Confidence

- High: APKPure APK is version 2.2.734327.0 (967032705), same as APKMirror's listing; it is signed with v2/v3 by Amazon Services LLC; the cert values above.
- Medium: cert SHA-1 matches a third-party public listing (Softpedia, older version, snippet only).
- Closed 2026-12-03: APKMirror's own cert SHA-256 for this version equals the APKPure cert. Not verified: dex hash equality with the APKMirror file. To close the gap, open the APKMirror page in a normal browser, read the "APK certificate fingerprints" SHA-256, and compare with `2f19adeb...6d7625`. Or download the .apkm, unzip `base.apk`, and compare the dex hashes above.

## Sources

- https://www.apkmirror.com/apk/amazon-mobile-llc/amazon-alexa/amazon-alexa-2-2-734327-0-release/ (fetched via web_extract; version, upload date, sizes, "signed by Amazon Mobile LLC")
- https://www.apkmirror.com/apk/amazon-mobile-llc/amazon-alexa/amazon-alexa-2-2-734327-0-release/amazon-alexa-2-2-734327-0-2-android-apk-download/ (listing for the same versionCode)
- https://mobile.softpedia.com/apk/amazon-alexa/2.2.597262.0 (SHA-1 fingerprint, via search snippet)

## Tooling

androguard in venv `rev/tools/venv` (run through `dv`). No app execution, nothing committed.
