import { SPEC_VERSION, graphqlValidators, restOperations } from "@andremmfaria/alexa-client";

export interface LibrarySelfCheck {
  specVersion: string;
  // restOperations (deprecated entries excluded) plus the GraphQL result validators.
  operationCount: number;
  restOperations: number;
  graphqlOperations: number;
}

// Local facts about the linked library. No request, no file access.
export function librarySelfCheck(): LibrarySelfCheck {
  return {
    specVersion: SPEC_VERSION,
    operationCount: restOperations.length + graphqlValidators.size,
    restOperations: restOperations.length,
    graphqlOperations: graphqlValidators.size,
  };
}
