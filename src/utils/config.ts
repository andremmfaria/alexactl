import { existsSync } from "node:fs";
import { cosmiconfig } from "cosmiconfig";
import { z } from "zod";
import { ConfigError } from "./errors.js";
import { resolvePaths } from "./paths.js";
import {
  DEFAULT_API_USER_AGENT_POSTFIX,
  DEFAULT_LOGIN_USER_AGENT,
  DEFAULT_LOG_LEVEL,
  DEFAULT_MIN_REQUEST_INTERVAL_MS,
  DEFAULT_PASS_ENTRY,
  DEFAULT_PROXY_PORT,
  DEFAULT_PROXY_TIMEOUT_MS,
  DEFAULT_REGION,
  DEFAULT_RETRY_ATTEMPTS,
  DEFAULT_RETRY_BASE_MS,
  DEFAULT_VERIFY_DELAY_MS,
  LOG_LEVELS,
  MIN_REQUEST_INTERVAL_FLOOR_MS,
  REGIONS,
} from "./types.js";

const SECRET_BACKENDS = ["auto", "pass", "file"] as const;

// Unknown keys fail on purpose (typo protection).
export const configSchema = z.strictObject({
  region: z.string(),
  amazonPage: z.string().min(1),
  baseAmazonPage: z.string().min(1),
  alexaServiceHost: z.string().min(1),
  acceptLanguage: z.string().min(1),
  amazonPageProxyLanguage: z.string().min(1),
  proxyPort: z.number().int().min(1).max(65535),
  proxyOwnIp: z.string().nullable(),
  // How long `login` waits for the browser sign-in before stopping the proxy.
  proxyTimeoutMs: z.number().int().min(1000),
  passEntryName: z.string().min(1),
  // auto keeps an existing pass entry or session.enc; pass and file never fall back.
  secretBackend: z.enum(SECRET_BACKENDS),
  deviceAppName: z.string().min(1),
  minRequestIntervalMs: z.number().int().min(MIN_REQUEST_INTERVAL_FLOOR_MS),
  // Used by the alexa-cookie2 login flow.
  userAgent: z.string().min(1),
  // Appended to alexa-remote2's own API User-Agent so the automation is disclosed.
  apiUserAgentPostfix: z.string(),
  logLevel: z.enum(LOG_LEVELS),
  retryAttempts: z.number().int().min(1).max(10),
  retryBaseMs: z.number().int().min(0),
  verifyDelayMs: z.number().int().min(0),
});

export type Config = z.infer<typeof configSchema>;
export type ConfigInput = Partial<Config>;

export function configDir(env: NodeJS.ProcessEnv = process.env): string {
  return resolvePaths({ env }).configDir;
}

export function configPath(env: NodeJS.ProcessEnv = process.env): string {
  return resolvePaths({ env }).configFile;
}

export const SYSTEM_CONFIG_LINUX = "/etc/alexactl/config.json";

// Lowest-precedence file layer, shipped by the deb and rpm. ALEXACTL_SYSTEM_CONFIG overrides the
// location (tests, unusual layouts). Only Linux has a default; elsewhere there is no system file.
export function systemConfigPath(
  env: NodeJS.ProcessEnv = process.env,
  platform: NodeJS.Platform = process.platform,
): string | undefined {
  const override = env["ALEXACTL_SYSTEM_CONFIG"];
  if (override) return override;
  return platform === "linux" ? SYSTEM_CONFIG_LINUX : undefined;
}

export interface ConfigSource {
  layer: "system" | "user";
  file: string;
  present: boolean;
}

// Which config files exist, in precedence order from lowest. Paths only, never contents.
export function configSources(
  env: NodeJS.ProcessEnv = process.env,
  platform: NodeJS.Platform = process.platform,
  userFile: string = configPath(env),
): ConfigSource[] {
  const out: ConfigSource[] = [];
  const system = systemConfigPath(env, platform);
  if (system) out.push({ layer: "system", file: system, present: existsSync(system) });
  out.push({ layer: "user", file: userFile, present: existsSync(userFile) });
  return out;
}

const ENV_MAP: Record<string, { key: keyof Config; number?: boolean }> = {
  ALEXACTL_REGION: { key: "region" },
  ALEXACTL_LOG_LEVEL: { key: "logLevel" },
  ALEXACTL_PASS_ENTRY_NAME: { key: "passEntryName" },
  ALEXACTL_SECRET_BACKEND: { key: "secretBackend" },
  ALEXACTL_USER_AGENT: { key: "userAgent" },
  ALEXACTL_API_USER_AGENT_POSTFIX: { key: "apiUserAgentPostfix" },
  ALEXACTL_PROXY_PORT: { key: "proxyPort", number: true },
  ALEXACTL_PROXY_OWN_IP: { key: "proxyOwnIp" },
  ALEXACTL_PROXY_TIMEOUT_MS: { key: "proxyTimeoutMs", number: true },
  ALEXACTL_MIN_REQUEST_INTERVAL_MS: { key: "minRequestIntervalMs", number: true },
};

export function readEnvConfig(env: NodeJS.ProcessEnv): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [name, spec] of Object.entries(ENV_MAP)) {
    const raw = env[name];
    if (raw === undefined || raw === "") continue;
    out[spec.key] = spec.number ? Number(raw) : raw;
  }
  return out;
}

function stripUndefined(input: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(Object.entries(input).filter(([, v]) => v !== undefined));
}

async function readConfigFile(file: string): Promise<Record<string, unknown>> {
  try {
    const result = await cosmiconfig("alexactl").load(file);
    const config: unknown = result?.config;
    if (config === undefined || config === null) return {};
    if (typeof config !== "object" || Array.isArray(config)) {
      throw new ConfigError(`Config file ${file} must contain a JSON object.`);
    }
    return config as Record<string, unknown>;
  } catch (err) {
    if (err instanceof ConfigError) throw err;
    if ((err as NodeJS.ErrnoException).code === "ENOENT") return {};
    throw new ConfigError(
      `Failed to read config file ${file}: ${err instanceof Error ? err.message : String(err)}`,
      err,
    );
  }
}

// The system file gets the same strictness as the user file, and its errors name it.
async function readSystemConfig(file: string): Promise<Record<string, unknown>> {
  const config = await readConfigFile(file);
  const parsed = configSchema.partial().safeParse(config);
  if (!parsed.success) {
    const keys = parsed.error.issues
      .map((issue) => `${issue.path.join(".") || "(root)"}: ${issue.message}`)
      .join("; ");
    throw new ConfigError(`Invalid system config file ${file}: ${keys}`, parsed.error);
  }
  return config;
}

export interface LoadConfigOptions {
  // Highest precedence, normally CLI flags. Undefined values are ignored.
  overrides?: Record<string, unknown>;
  configFile?: string;
  env?: NodeJS.ProcessEnv;
  // Lowest-precedence file; defaults to systemConfigPath(env). Pass null to skip it.
  systemConfigFile?: string | null;
}

// Precedence, lowest to highest: built-in defaults, region bundle, system config file, user config
// file, environment (ALEXACTL_*), CLI flags.
export async function loadConfig(options: LoadConfigOptions = {}): Promise<Config> {
  const env = options.env ?? process.env;
  const systemFile =
    options.systemConfigFile === undefined ? systemConfigPath(env) : options.systemConfigFile;
  const systemConfig = systemFile ? await readSystemConfig(systemFile) : {};
  const fileConfig = await readConfigFile(options.configFile ?? configPath(env));
  const envConfig = readEnvConfig(env);
  const overrides = stripUndefined(options.overrides ?? {});

  const region = String(
    // eslint-disable-next-line @typescript-eslint/no-base-to-string -- config values are strings; validated after this
    overrides["region"] ??
      envConfig["region"] ??
      fileConfig["region"] ??
      systemConfig["region"] ??
      DEFAULT_REGION,
  );
  const bundle = REGIONS[region];
  if (!bundle) {
    throw new ConfigError(
      `Unknown Amazon region "${region}". Known regions: ${Object.keys(REGIONS).join(", ")}`,
    );
  }

  const merged = {
    region,
    ...bundle,
    proxyPort: DEFAULT_PROXY_PORT,
    proxyOwnIp: null,
    proxyTimeoutMs: DEFAULT_PROXY_TIMEOUT_MS,
    passEntryName: DEFAULT_PASS_ENTRY,
    secretBackend: "auto",
    deviceAppName: "alexactl",
    minRequestIntervalMs: DEFAULT_MIN_REQUEST_INTERVAL_MS,
    userAgent: DEFAULT_LOGIN_USER_AGENT,
    apiUserAgentPostfix: DEFAULT_API_USER_AGENT_POSTFIX,
    logLevel: DEFAULT_LOG_LEVEL,
    retryAttempts: DEFAULT_RETRY_ATTEMPTS,
    retryBaseMs: DEFAULT_RETRY_BASE_MS,
    verifyDelayMs: DEFAULT_VERIFY_DELAY_MS,
    ...systemConfig,
    ...fileConfig,
    ...envConfig,
    ...overrides,
  };

  const parsed = configSchema.safeParse(merged);
  if (!parsed.success) {
    const keys = parsed.error.issues
      .map((issue) => `${issue.path.join(".") || "(root)"}: ${issue.message}`)
      .join("; ");
    throw new ConfigError(`Invalid configuration: ${keys}`, parsed.error);
  }
  return parsed.data;
}
