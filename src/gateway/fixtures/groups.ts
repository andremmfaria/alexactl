// UNVERIFIED: hand-written to match the documented listDeviceGroups response shape and the legacy
// GET /api/phoenix/group list. Not recorded from a live account.
export const graphqlGroupsFixture: unknown = {
  data: {
    listDeviceGroups: {
      deviceGroups: [
        {
          id: "amzn1.alexa.group.00000000-0000-0000-0000-00000000000a",
          friendlyName: { value: { text: "Office" } },
          memberDevices: {
            items: [
              { id: "amzn1.alexa.endpoint.00000000-0000-0000-0000-000000000001" },
              { id: '{"dsn":"G000","deviceType":"A0000"}' },
            ],
          },
          childDeviceGroups: [],
        },
        { id: "amzn1.alexa.group.00000000-0000-0000-0000-00000000000b" },
      ],
    },
  },
};

export const legacyGroupsFixture: unknown = [
  { groupId: "g1", name: "Kitchen", applianceIds: ["a1", "a2"] },
];
