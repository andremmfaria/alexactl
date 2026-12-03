// Request path building for the generated operation table. Query parameters are always joined
// with `&`; the `;` joiners seen in the app call sites (R-011 Appendix A) are a spec artefact that
// the extractor rewrites, so no `;` is ever produced here.

export interface PathShape {
  readonly path: string;
  readonly pathParams: readonly string[];
  readonly query: readonly string[];
}

export type PathValues = Readonly<Record<string, string | number | boolean | undefined>>;

// Placeholders are filled with encoded values. A missing path value is an error, a missing query
// value is skipped.
export function buildRequestPath(op: PathShape, values: PathValues = {}): string {
  let path = op.path;
  for (const name of op.pathParams) {
    const v = values[name];
    if (v === undefined) throw new Error(`missing path parameter ${name}`);
    path = path.replace(`{${name}}`, encodeURIComponent(String(v)));
  }
  const pairs = op.query.flatMap((name) => {
    const v = values[name];
    return v === undefined ? [] : [`${encodeURIComponent(name)}=${encodeURIComponent(String(v))}`];
  });
  return pairs.length === 0 ? path : `${path}?${pairs.join("&")}`;
}
