import { pathToFileURL } from "node:url";
import {
  loadExampleEnv,
  parseHistoricalRoleplayCliInput,
  runHistoricalRoleplayFlow
} from "../src/historical-roleplay/index.js";

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  loadExampleEnv();
  await runHistoricalRoleplayFlow({
    print: true,
    agentMode: process.env.HISTORICAL_AGENT_MODE ?? "mock",
    userInput: parseHistoricalRoleplayCliInput(process.argv.slice(2))
  });
}

export {
  loadExampleEnv,
  parseHistoricalRoleplayCliInput,
  runHistoricalRoleplayFlow
};
