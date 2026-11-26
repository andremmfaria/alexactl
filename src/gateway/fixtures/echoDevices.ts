// UNVERIFIED: hand-written to match the documented shape of GET /api/devices-v2/device.
export const echoDevicesFixture: unknown = {
  devices: [
    {
      serialNumber: "G000FAKE1",
      accountName: "Kitchen Echo",
      deviceFamily: "ECHO",
      online: true,
      deviceLocationName: "Kitchen",
    },
    { serialNumber: "G000FAKE2", accountName: "Old Echo", deviceFamily: "ECHO", online: false },
    { serialNumber: "G000FAKE3", accountName: "Mystery Echo", deviceFamily: "ECHO" },
  ],
};
