import { existsSync, readFileSync, readdirSync } from "node:fs";
import { basename, extname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import YAML from "yaml";

const DEFAULT_CONFIG_DIR = resolve(fileURLToPath(new URL("../../config/agents", import.meta.url)));
const SUPPORTED_EXTENSIONS = new Set([".yaml", ".yml"]);

export function agentConfigDir() {
  return DEFAULT_CONFIG_DIR;
}

export function listAgentConfigFiles(configDir = DEFAULT_CONFIG_DIR) {
  return readdirSync(configDir)
    .filter((fileName) => SUPPORTED_EXTENSIONS.has(extname(fileName)))
    .sort()
    .map((fileName) => join(configDir, fileName));
}

export function loadAgentConfig(nameOrPath, { configDir = DEFAULT_CONFIG_DIR } = {}) {
  const filePath = resolveAgentConfigPath(nameOrPath, configDir);
  const source = readFileSync(filePath, "utf8");
  const config = YAML.parse(source);
  if (!config || typeof config !== "object") {
    throw new Error(`Agent config must be an object: ${filePath}`);
  }
  if (!config.agent_id) {
    throw new Error(`Agent config missing agent_id: ${filePath}`);
  }
  return {
    ...config,
    config_ref: filePath
  };
}

export function loadAgentConfigs({ configDir = DEFAULT_CONFIG_DIR } = {}) {
  return listAgentConfigFiles(configDir).map((filePath) => loadAgentConfig(filePath, { configDir }));
}

export function loadAgentConfigMap({ configDir = DEFAULT_CONFIG_DIR } = {}) {
  return Object.fromEntries(loadAgentConfigs({ configDir }).map((config) => [config.agent_id, config]));
}

export function resolveAgentConfigPath(nameOrPath, configDir = DEFAULT_CONFIG_DIR) {
  if (!nameOrPath) {
    throw new Error("nameOrPath is required");
  }

  const text = String(nameOrPath);
  if (SUPPORTED_EXTENSIONS.has(extname(text)) && existsSync(text)) {
    return resolve(text);
  }

  if (SUPPORTED_EXTENSIONS.has(extname(text)) && existsSync(join(configDir, text))) {
    return resolve(configDir, text);
  }

  for (const extension of SUPPORTED_EXTENSIONS) {
    const candidate = join(configDir, `${text}${extension}`);
    if (existsSync(candidate)) return resolve(candidate);
  }

  const available = existsSync(configDir)
    ? listAgentConfigFiles(configDir).map((filePath) => basename(filePath)).join(", ")
    : "none";
  throw new Error(`Agent config not found: ${text}. Available: ${available}`);
}
