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

const ENV_MAP: Record<string, { key: keyof Config; number?: boolean }> = {
  ALEXACTL_REGION: { key: "region" },
  ALEXACTL_LOG_LEVEL: { key: "logLevel" },
  ALEXACTL_PASS_ENTRY_NAME: { key: "passEntryName" },
  ALEXACTL_SECRET_BACKEND: { key: "secretBackend" },
  ALEXACTL_USER_AGENT: { key: "userAgent" },
  ALEXACTL_API_USER_AGENT_POSTFIX: { key: "apiUserAgentPostfix" },
  ALEXACTL_PROXY_PORT: { key: "proxyPort", number: true },
  ALEXACTL_PROXY_OWN_IP: { key: "proxyOwnIp" },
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

export interface LoadConfigOptions {
  // Highest precedence, normally CLI flags. Undefined values are ignored.
  overrides?: Record<string, unknown>;
  configFile?: string;
  env?: NodeJS.ProcessEnv;
}

// Precedence, lowest to highest: built-in defaults, region bundle, config file, environment
// (ALEXACTL_*), CLI flags.
export async function loadConfig(options: LoadConfigOptions = {}): Promise<Config> {
  const env = options.env ?? process.env;
  const fileConfig = await readConfigFile(options.configFile ?? configPath(env));
  const envConfig = readEnvConfig(env);
  const overrides = stripUndefined(options.overrides ?? {});

  const region = String(
    overrides["region"] ?? envConfig["region"] ?? fileConfig["region"] ?? DEFAULT_REGION,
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
