import { expect, test } from "@jest/globals";
import os from "node:os";
import path from "node:path";
import { ConfigError } from "../errors.js";
import { resolvePaths } from "../paths.js";

const HOME = "/home/user";

// The formula configDir() used before paths.ts existed. The one deliberate difference: an
// override is now normalised (trailing separators stripped), so the keyring account hashed from it
// cannot change with a harmless spelling. Every file path derived from it is unchanged.
// Always posix: these cases cover linux and darwin, whatever the host running the tests.
function oldConfigDir(env: NodeJS.ProcessEnv, home: string): string {
  const override = env["ALEXACTL_CONFIG_DIR"];
  return override ? path.posix.resolve(override) : path.posix.join(home, ".config", "alexactl");
}

const posixInputs: Array<[string, NodeJS.ProcessEnv]> = [
  ["unset", {}],
  ["config dir set", { ALEXACTL_CONFIG_DIR: "/tmp/alexa-cfg" }],
  ["config dir with trailing slash", { ALEXACTL_CONFIG_DIR: "/tmp/alexa-cfg/" }],
  ["empty config dir", { ALEXACTL_CONFIG_DIR: "" }],
  ["XDG_CONFIG_HOME ignored", { XDG_CONFIG_HOME: "/xdg" }],
  [
    "XDG_CONFIG_HOME ignored with config dir",
    { XDG_CONFIG_HOME: "/xdg", ALEXACTL_CONFIG_DIR: "/c" },
  ],
  ["LOCALAPPDATA ignored", { LOCALAPPDATA: "/local" }],
];

for (const platform of ["linux", "darwin"] as const) {
  for (const [name, env] of posixInputs) {
    test(`${platform}: ${name} matches the old formula`, () => {
      const paths = resolvePaths({ platform, env, home: HOME });
      expect(paths.configDir).toBe(oldConfigDir(env, HOME));
    });
  }
}

test("linux: derived files live under configDir", () => {
  const paths = resolvePaths({ platform: "linux", env: {}, home: HOME });
  expect(paths).toEqual({
    configDir: "/home/user/.config/alexactl",
    configFile: "/home/user/.config/alexactl/config.json",
    snapshotsDir: "/home/user/.config/alexactl/snapshots",
    auditFile: "/home/user/.config/alexactl/audit.jsonl",
    sessionFile: "/home/user/.config/alexactl/session.enc",
  });
});

test("darwin keeps ~/.config/alexactl", () => {
  expect(resolvePaths({ platform: "darwin", env: {}, home: "/Users/me" }).configDir).toBe(
    "/Users/me/.config/alexactl",
  );
});

test("win32: uses LOCALAPPDATA when absolute", () => {
  const paths = resolvePaths({
    platform: "win32",
    env: { LOCALAPPDATA: "C:\\Users\\me\\AppData\\Local" },
    home: "C:\\Users\\me",
  });
  expect(paths.configDir).toBe("C:\\Users\\me\\AppData\\Local\\alexactl");
  expect(paths.configFile).toBe("C:\\Users\\me\\AppData\\Local\\alexactl\\config.json");
  expect(paths.snapshotsDir).toBe("C:\\Users\\me\\AppData\\Local\\alexactl\\snapshots");
  expect(paths.auditFile).toBe("C:\\Users\\me\\AppData\\Local\\alexactl\\audit.jsonl");
  expect(paths.sessionFile).toBe("C:\\Users\\me\\AppData\\Local\\alexactl\\session.enc");
});

test("win32: LOCALAPPDATA with trailing separator is normalised", () => {
  const paths = resolvePaths({
    platform: "win32",
    env: { LOCALAPPDATA: "D:\\Local\\" },
    home: "C:\\Users\\me",
  });
  expect(paths.configDir).toBe("D:\\Local\\alexactl");
});

test("win32: falls back to home AppData Local when LOCALAPPDATA is missing", () => {
  expect(resolvePaths({ platform: "win32", env: {}, home: "C:\\Users\\me" }).configDir).toBe(
    "C:\\Users\\me\\AppData\\Local\\alexactl",
  );
});

test("win32: falls back when LOCALAPPDATA is empty or relative", () => {
  for (const value of ["", "relative\\dir"]) {
    const paths = resolvePaths({
      platform: "win32",
      env: { LOCALAPPDATA: value },
      home: "C:\\Users\\me",
    });
    expect(paths.configDir).toBe("C:\\Users\\me\\AppData\\Local\\alexactl");
  }
});

test("win32: ALEXACTL_CONFIG_DIR wins over LOCALAPPDATA", () => {
  const paths = resolvePaths({
    platform: "win32",
    env: { ALEXACTL_CONFIG_DIR: "E:\\cfg", LOCALAPPDATA: "C:\\Local" },
    home: "C:\\Users\\me",
  });
  expect(paths.configDir).toBe("E:\\cfg");
  expect(paths.auditFile).toBe("E:\\cfg\\audit.jsonl");
});

test("win32: XDG_CONFIG_HOME is ignored", () => {
  const paths = resolvePaths({
    platform: "win32",
    env: { XDG_CONFIG_HOME: "C:\\xdg" },
    home: "C:\\Users\\me",
  });
  expect(paths.configDir).toBe("C:\\Users\\me\\AppData\\Local\\alexactl");
});

test("relative ALEXACTL_CONFIG_DIR is a ConfigError", () => {
  for (const platform of ["linux", "darwin", "win32"] as const) {
    expect(() =>
      resolvePaths({ platform, env: { ALEXACTL_CONFIG_DIR: "rel/dir" }, home: HOME }),
    ).toThrow(ConfigError);
  }
});

test("defaults come from the running process", () => {
  const paths = resolvePaths();
  const expected = resolvePaths({
    platform: process.platform,
    env: process.env,
    home: os.homedir(),
  });
  expect(paths).toEqual(expected);
});

test("a trailing separator or dot segment in ALEXACTL_CONFIG_DIR is normalised away", () => {
  const spell = (v: string) =>
    resolvePaths({ platform: "linux", env: { ALEXACTL_CONFIG_DIR: v }, home: HOME });
  expect(spell("/x/y/").configDir).toBe("/x/y");
  expect(spell("/x/y//").configDir).toBe("/x/y");
  expect(spell("/x/./y").configDir).toBe("/x/y");
  expect(spell("/x/y/").sessionFile).toBe(spell("/x/y").sessionFile);
});

test("win32: a trailing backslash in ALEXACTL_CONFIG_DIR is normalised away", () => {
  const paths = resolvePaths({
    platform: "win32",
    env: { ALEXACTL_CONFIG_DIR: "E:\\cfg\\" },
    home: "C:\\Users\\me",
  });
  expect(paths.configDir).toBe("E:\\cfg");
});
