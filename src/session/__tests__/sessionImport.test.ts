import { expect, test } from "@jest/globals";
import { parseSessionJson } from "../sessionImport.js";

const COMPLETE = {
  localCookie: "session-id=1; csrf=2",
  refreshToken: "Atnr|SECRET-RT",
  loginCookie: "frc=a",
  macDms: { device_private_key: "SECRET-KEY", adp_token: "SECRET-ADP" },
  csrf: "2",
  tokenDate: 1,
};

test("a complete session is accepted and extra fields are kept", () => {
  expect(parseSessionJson(JSON.stringify(COMPLETE))).toEqual(COMPLETE);
});

test.each(["localCookie", "refreshToken", "loginCookie", "macDms"])(
  "a session without %s is rejected naming the field only",
  (field) => {
    const copy: Record<string, unknown> = { ...COMPLETE };
    delete copy[field];
    const err = (() => {
      try {
        parseSessionJson(JSON.stringify(copy));
      } catch (e) {
        return e as Error;
      }
      return undefined;
    })();
    expect(err?.message).toContain(field);
    expect(err?.message).not.toContain("SECRET");
  },
);

test("macDms must carry the device private key and adp token", () => {
  expect(() =>
    parseSessionJson(JSON.stringify({ ...COMPLETE, macDms: { adp_token: "x" } })),
  ).toThrow(/macDms.device_private_key/);
});

test("empty strings do not count as present", () => {
  expect(() => parseSessionJson(JSON.stringify({ ...COMPLETE, loginCookie: "" }))).toThrow(
    /loginCookie/,
  );
});

test("a bare cookie string is refused with the reason and without quoting it", () => {
  const err = (() => {
    try {
      parseSessionJson("session-id=SECRET-COOKIE; csrf=SECRET-CSRF");
    } catch (e) {
      return e as Error;
    }
    return undefined;
  })();
  expect(err?.message).toMatch(/bare cookie string cannot work/);
  expect(err?.message).not.toContain("SECRET");
});

test("a JSON value that is not an object is rejected", () => {
  expect(() => parseSessionJson("[1,2]")).toThrow(/not complete/);
});
