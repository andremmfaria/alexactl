// UNVERIFIED: hand-written to match the documented GET /api/behaviors/v2/automations shape.
export const routinesFixture: unknown = [
  {
    automationId: "amzn1.alexa.automation.1",
    name: "Good Morning",
    status: "ENABLED",
    triggers: [],
  },
  { automationId: "amzn1.alexa.automation.2", sequence: { name: "Bedtime" }, status: "DISABLED" },
];
