// UNVERIFIED: hand-written to match the mutation response shapes described in AlexaPy and
// cli-anything-alexa source. Not recorded from a live account. Ids are made up.
export const FORGOTTEN_ID = "amzn1.alexa.endpoint.00000000-0000-0000-0000-000000000001";

export const forgetEndpointOk: unknown = {
  data: { forgetEndpoint: { endpointId: FORGOTTEN_ID } },
};

// Amazon answers HTTP 200 with an errors list when a mutation fails.
export const graphqlErrorsOn200: unknown = {
  errors: [{ message: "Not authorized to forget this endpoint", path: ["forgetEndpoint"] }],
  data: { forgetEndpoint: null },
};

export const graphqlThrottled: unknown = {
  errors: [{ message: "Too many requests" }],
  data: null,
};

// Data present but the mutation produced nothing: not an acknowledgement.
export const forgetEndpointNull: unknown = { data: { forgetEndpoint: null } };

export const forgetEndpointOtherId: unknown = {
  data: {
    forgetEndpoint: { endpointId: "amzn1.alexa.endpoint.99999999-0000-0000-0000-000000000009" },
  },
};

export const createGroupOk: unknown = {
  data: { createDeviceGroup: { __typename: "CreateDeviceGroupResponse" } },
};
export const updateGroupOk: unknown = {
  data: { updateDeviceGroup: { __typename: "UpdateDeviceGroupsResponse" } },
};
export const deleteGroupOk: unknown = {
  data: { deleteDeviceGroup: { __typename: "DeleteDeviceGroupResponse" } },
};
export const updateGroupErrorsOn200: unknown = {
  errors: [{ message: "BAD_REQUEST: memberDeviceIds" }],
  data: { updateDeviceGroup: null },
};
