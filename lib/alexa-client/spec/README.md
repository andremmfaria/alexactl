# alexa-client spec

Machine readable spec for the library (plan P-001, decisions D-001, D-003, D-013). The files here are the source of truth after the first import. Nothing in them is APK derived raw text: records hold ids, labels and evidence references only.

- `spec.json`: spec version (semver), source build block, generator versions and content hash. The values are null until the import fills them. `specVersion` must equal the `SPEC_VERSION` export.
- `operations.yaml`: one record per operation with four separately labelled facts (`existence`, `request`, `response`, `semantics`). Contract: `schema/operations.schema.json`.
- `scope.yaml`: what the spec covers and the count of excluded operations.

Labels are the closed set `CONFIRMED-static`, `INFERRED`, `VERIFIED-live`, `REFUTED`, `UNKNOWN`. `VERIFIED-live` needs a `fixtureId`, `REFUTED` needs a `refutation` link, and every record needs at least one evidence entry. The validator in `src/spec` treats every string as data: it never evaluates, interpolates or executes it, and its errors report paths, not input text.
