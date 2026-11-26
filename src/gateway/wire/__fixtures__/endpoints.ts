// UNVERIFIED: hand-written to match the documented shape of alexa-remote2 getSmarthomeDevicesV2
// (data.endpoints.items of /nexus/v1/graphql). Not recorded from a live account. Ids are made up.
export const endpointsV2Fixture: unknown[] = [
  {
    id: "amzn1.alexa.endpoint.00000000-0000-0000-0000-000000000001",
    friendlyName: "Desk Lamp",
    enablement: "ENABLED",
    manufacturer: "Home Assistant",
    model: "light",
    displayCategories: { primary: { value: "LIGHT" } },
    legacyIdentifiers: { dmsIdentifier: null },
    legacyAppliance: {
      applianceId: "SKILL_ZmFrZQ==_light#desk",
      friendlyName: "Desk Lamp",
      friendlyDescription: "Light",
      manufacturerName: "Home Assistant",
      modelName: "light",
      connectedVia: null,
      applianceTypes: ["LIGHT"],
    },
    features: [{ name: "power", operations: [{ name: "turnOn" }] }],
  },
  {
    id: "amzn1.alexa.endpoint.00000000-0000-0000-0000-000000000002",
    friendlyName: "Desk Lamp",
    enablement: "DISABLED_BY_CUSTOMER",
    displayCategories: { primary: { value: "LIGHT" } },
    legacyAppliance: {
      applianceId: "SKILL_ZmFrZQ==_light#desk_old",
      manufacturerName: "Home Assistant",
      applianceTypes: ["LIGHT"],
    },
  },
  {
    id: "amzn1.alexa.endpoint.00000000-0000-0000-0000-000000000003",
    friendlyName: "Hallway Plug",
    enablement: "ENABLED",
    displayCategories: { primary: { value: "SMARTPLUG" } },
    legacyIdentifiers: { dmsIdentifier: { deviceType: "A0000", deviceSerialNumber: "G000" } },
    legacyAppliance: {
      applianceId: "AAA_SonarCloudService_fake",
      manufacturerName: "Belkin International Inc.",
      connectedVia: "Hub 1",
      applianceTypes: ["SMARTPLUG"],
    },
    reachability: { reachable: false },
  },
];
