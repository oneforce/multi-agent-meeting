import { existsSync, readFileSync, readdirSync } from "node:fs";
import { basename, extname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import YAML from "yaml";

const DEFAULT_CONFIG_DIR = resolve(fileURLToPath(new URL("../../config/meeting-instances", import.meta.url)));
const SUPPORTED_EXTENSIONS = new Set([".yaml", ".yml"]);

export function meetingInstanceConfigDir() {
  return DEFAULT_CONFIG_DIR;
}

export function listMeetingInstanceConfigFiles(configDir = DEFAULT_CONFIG_DIR) {
  return readdirSync(configDir)
    .filter((fileName) => SUPPORTED_EXTENSIONS.has(extname(fileName)))
    .sort()
    .map((fileName) => join(configDir, fileName));
}

export function loadMeetingInstanceConfig(nameOrPath, { configDir = DEFAULT_CONFIG_DIR } = {}) {
  const filePath = resolveMeetingInstanceConfigPath(nameOrPath, configDir);
  const source = readFileSync(filePath, "utf8");
  const config = YAML.parse(source);
  if (!config || typeof config !== "object") {
    throw new Error(`Meeting instance config must be an object: ${filePath}`);
  }
  if (!config.meeting_instance_id && !config.instance_id) {
    throw new Error(`Meeting instance config missing meeting_instance_id: ${filePath}`);
  }
  if (!config.meeting_type) {
    throw new Error(`Meeting instance config missing meeting_type: ${filePath}`);
  }
  return normalizeMeetingInstanceConfig({
    ...config,
    config_ref: filePath
  });
}

export function loadMeetingInstanceConfigs({ configDir = DEFAULT_CONFIG_DIR } = {}) {
  return listMeetingInstanceConfigFiles(configDir).map((filePath) => loadMeetingInstanceConfig(filePath, { configDir }));
}

export function resolveMeetingInstanceConfigPath(nameOrPath, configDir = DEFAULT_CONFIG_DIR) {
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
    ? listMeetingInstanceConfigFiles(configDir).map((filePath) => basename(filePath)).join(", ")
    : "none";
  throw new Error(`Meeting instance config not found: ${text}. Available: ${available}`);
}

export function normalizeMeetingInstanceConfig(config = {}) {
  return {
    ...config,
    meeting_instance_id: config.meeting_instance_id ?? config.instance_id,
    participant_agent_ids: normalizeList(config.participant_agent_ids ?? config.participant_agents),
    service_agent_ids: normalizeList(config.service_agent_ids ?? config.service_agents),
    stage_agents: normalizeStageAgents(config.stage_agents ?? config.stage_agent_overrides ?? config.agents_by_stage)
  };
}

function normalizeStageAgents(stageAgents = {}) {
  return Object.fromEntries(Object.entries(stageAgents).map(([stageId, agents]) => [stageId, normalizeList(agents)]));
}

function normalizeList(value = []) {
  return Array.isArray(value) ? value.map(String).filter(Boolean) : [String(value)].filter(Boolean);
}
