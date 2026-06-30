import { existsSync, readFileSync, readdirSync } from "node:fs";
import { basename, extname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import YAML from "yaml";

const DEFAULT_CONFIG_DIR = resolve(fileURLToPath(new URL("../../config/meeting-types", import.meta.url)));
const SUPPORTED_EXTENSIONS = new Set([".yaml", ".yml"]);

export function meetingTypeConfigDir() {
  return DEFAULT_CONFIG_DIR;
}

export function listMeetingTypeTemplateFiles(configDir = DEFAULT_CONFIG_DIR) {
  return readdirSync(configDir)
    .filter((fileName) => SUPPORTED_EXTENSIONS.has(extname(fileName)))
    .sort()
    .map((fileName) => join(configDir, fileName));
}

export function loadMeetingTypeTemplate(nameOrPath, { configDir = DEFAULT_CONFIG_DIR } = {}) {
  const filePath = resolveMeetingTypeTemplatePath(nameOrPath, configDir);
  const source = readFileSync(filePath, "utf8");
  const template = YAML.parse(source);
  if (!template || typeof template !== "object") {
    throw new Error(`Meeting type template must be an object: ${filePath}`);
  }
  return {
    ...template,
    config_ref: filePath
  };
}

export function loadMeetingTypeTemplates({ configDir = DEFAULT_CONFIG_DIR } = {}) {
  return listMeetingTypeTemplateFiles(configDir).map((filePath) => loadMeetingTypeTemplate(filePath, { configDir }));
}

export function resolveMeetingTypeTemplatePath(nameOrPath, configDir = DEFAULT_CONFIG_DIR) {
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
    ? listMeetingTypeTemplateFiles(configDir).map((filePath) => basename(filePath)).join(", ")
    : "none";
  throw new Error(`Meeting type template not found: ${text}. Available: ${available}`);
}
