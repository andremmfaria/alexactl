// Type-level consumer of the generated output (proves types usable under TS 6).
import { ListEndpointsDocument, GetEndpointDocument, type ListEndpointsQuery, type ListEndpointsQueryVariables } from './out/graphql.js';

const vars: ListEndpointsQueryVariables = { filter: { kind: 'LIGHT' as never } };
export const text: string = ListEndpointsDocument.toString();
export const text2: string = GetEndpointDocument.toString();
export function ids(r: ListEndpointsQuery): unknown[] {
  return (r.endpoints ?? []).map((e) => e?.reachable);
}
export { vars };
