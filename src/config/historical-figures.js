import { existsSync, readFileSync, readdirSync } from "node:fs";
import { basename, extname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import YAML from "yaml";

const DEFAULT_CONFIG_DIR = resolve(fileURLToPath(new URL("../../config/historical-figures", import.meta.url)));
const SUPPORTED_EXTENSIONS = new Set([".yaml", ".yml"]);

export function historicalFigureConfigDir() {
  return DEFAULT_CONFIG_DIR;
}

export function listHistoricalFigureConfigFiles(configDir = DEFAULT_CONFIG_DIR) {
  return readdirSync(configDir)
    .filter((fileName) => SUPPORTED_EXTENSIONS.has(extname(fileName)))
    .sort()
    .map((fileName) => join(configDir, fileName));
}

export function loadHistoricalFigureConfig(nameOrPath, { configDir = DEFAULT_CONFIG_DIR } = {}) {
  const filePath = resolveHistoricalFigureConfigPath(nameOrPath, configDir);
  const source = readFileSync(filePath, "utf8");
  const config = YAML.parse(source);
  if (!config || typeof config !== "object") {
    throw new Error(`Historical figure config must be an object: ${filePath}`);
  }
  if (!config.figure_id) {
    throw new Error(`Historical figure config missing figure_id: ${filePath}`);
  }
  if (!config.agent_id) {
    throw new Error(`Historical figure config missing agent_id: ${filePath}`);
  }
  if (!config.timeline_anchor) {
    throw new Error(`Historical figure config missing timeline_anchor: ${filePath}`);
  }
  return {
    ...config,
    config_ref: filePath
  };
}

export function loadHistoricalFigureConfigs({ configDir = DEFAULT_CONFIG_DIR } = {}) {
  return listHistoricalFigureConfigFiles(configDir).map((filePath) => loadHistoricalFigureConfig(filePath, { configDir }));
}

export function loadHistoricalFigureConfigMap({ configDir = DEFAULT_CONFIG_DIR } = {}) {
  return Object.fromEntries(loadHistoricalFigureConfigs({ configDir }).map((config) => [config.figure_id, config]));
}

export function resolveHistoricalFigureConfigPath(nameOrPath, configDir = DEFAULT_CONFIG_DIR) {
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
    ? listHistoricalFigureConfigFiles(configDir).map((filePath) => basename(filePath)).join(", ")
    : "none";
  throw new Error(`Historical figure config not found: ${text}. Available: ${available}`);
}
