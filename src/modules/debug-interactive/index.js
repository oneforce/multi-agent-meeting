import readline from "readline";
import fs from "fs";

export class InteractiveDebugger {
  constructor({
    input = process.stdin,
    output = process.stdout,
    isTTY = Boolean(input?.isTTY),
    log = console.log,
    warn = console.warn
  } = {}) {
    this.context = {};
    this.pauseTarget = null;
    this.resumeResolver = null;
    this.log = log;
    this.warn = warn;
    this.enabled = false;
    
    // Only create readline for TTY input so tests and piped examples never block.
    if (isTTY) {
      this.rl = readline.createInterface({
        input,
        output,
        prompt: 'debug> '
      });
      this.enabled = true;

      this.rl.on('line', (line) => {
        this.handleInput(line.trim());
      });
      
      this.log("\n[Debugger] Interactive mode enabled. Type '/pause' to halt at next breakpoint, or 'help' for commands.\n");
    } else {
      this.warn("[Debugger] Stdin is not a TTY. Interactive mode disabled.");
    }
  }

  handleInput(input) {
    if (!input) {
      if (this.resumeResolver && this.rl) this.rl.prompt();
      return;
    }
    
    const args = input.split(' ');
    const cmd = args[0];

    if (cmd === '/resume') {
      if (this.resumeResolver) {
        this.pauseTarget = null;
        const resolve = this.resumeResolver;
        this.resumeResolver = null;
        resolve();
      } else {
        console.log("Already running.");
      }
      return;
    }

    if (cmd === '/pause') {
      this.pauseTarget = 'any';
      if (!this.resumeResolver) {
        console.log("Will pause at next breakpoint.");
      }
      return;
    }

    if (cmd === '/next') {
      if (this.resumeResolver) {
        const target = args[1];
        if (target === "stage") this.pauseTarget = "before_stage";
        else if (target === "agent") this.pauseTarget = "before_agent";
        else if (target === "llm" || target === "before_llm") this.pauseTarget = "before_llm";
        else this.pauseTarget = "any";
        
        const resolve = this.resumeResolver;
        this.resumeResolver = null;
        resolve();
      } else {
        console.log("Cannot step if not currently paused.");
      }
      return;
    }

    this.executeCommand(input);

    if (this.resumeResolver) {
      this.rl.prompt();
    } else {
      // If we typed a command while running, automatically pause at next breakpoint
      this.pauseTarget = 'any';
      console.log("Instruction received. Will pause at next breakpoint...");
    }
  }

  executeCommand(commandStr) {
    const args = commandStr.split(' ');
    const cmd = args[0];

    try {
      switch(cmd) {
        case '/state':
        case '/meeting':
          const stateObj = this.context.stateStore?.get(this.context.MEETING_ID)?.state;
          if (args.length === 1) {
            console.log(JSON.stringify(stateObj, null, 2));
            console.log("Tip: Try '/state <path>' to drill down, e.g. '/state /final_output'");
          } else {
            const path = args[1];
            const keys = path.split('/').filter(Boolean);
            let current = stateObj;
            for (const key of keys) {
              if (current === undefined || current === null) break;
              current = current[key];
            }
            console.log(current !== undefined ? JSON.stringify(current, null, 2) : `Path '${path}' not found in state.`);
          }
          break;
        case '/stage':
          if (args.length === 1) {
            console.log("Current Stage:", this.context.stage?.stage_id || "None");
            console.log("Tip: Try '/stage list', '/stage detail'");
          } else if (args[1] === "list") {
            if (this.context.manifest?.stage_manifests) {
              const allStages = this.context.manifest.stage_manifests.map(s => s.stage_id);
              console.log("Meeting Stages:\n" + allStages.map((s, i) => ` ${i+1}. ${s}`).join("\n"));
            } else {
              console.log("Manifest not available in this context.");
            }
          } else if (args[1] === "detail") {
            console.log(this.context.stage ? JSON.stringify(this.context.stage, null, 2) : "No active stage context.");
          } else {
            console.log(`Unknown subcommand for /stage: ${args[1]}`);
          }
          break;
        case '/agent':
          if (args.length === 1) {
            console.log("Current Agent:", this.context.agent_id || "None");
            console.log("Tip: Try '/agent list', '/agent <id> detail', '/agent <id> prompt', '/agent <id> memory'");
          } else if (args[1] === "list") {
            if (this.context.agentRegistry) {
              const allAgents = Object.keys(this.context.agentRegistry);
              console.log("Registered Agents:\n" + allAgents.map(a => ` - ${a}`).join("\n"));
            } else {
              console.log("Agent registry not available in this context.");
            }
          } else {
            const targetAgentId = args[1];
            const subCmd = args[2];
            if (subCmd === "detail") {
              const agentDetails = this.context.agentRegistry?.[targetAgentId];
              console.log(agentDetails ? JSON.stringify(agentDetails, null, 2) : `Agent '${targetAgentId}' not found in registry.`);
            } else if (subCmd === "memory") {
              // Agent memory can mean claims produced by the agent or meeting memories
              const claims = this.context.modules?.claims?.queryClaims({ meeting_id: this.context.MEETING_ID }) || [];
              const agentClaims = claims.filter(c => c.claim_source === targetAgentId);
              console.log(agentClaims.length ? JSON.stringify(agentClaims, null, 2) : `No claims found for agent '${targetAgentId}'.`);
            } else if (subCmd === "prompt") {
              if (this.context.agent_id === targetAgentId && this.context.lastPrompt) {
                 console.log("\n--- LLM Prompt ---");
                 console.log(JSON.stringify(this.context.lastPrompt, null, 2));
                 console.log("------------------\n");
              } else {
                 console.log(`Prompt for '${targetAgentId}' is not fully rendered yet. You must wait for the 'before_llm' breakpoint of this specific agent.`);
                 const agentDetails = this.context.agentRegistry?.[targetAgentId];
                 if (agentDetails?.stage_prompts) {
                    console.log("\n[Tip] Here are its configured stage prompts templates:");
                    console.log(JSON.stringify(agentDetails.stage_prompts, null, 2));
                 }
              }
            } else {
              console.log(`Unknown subcommand for /agent: ${subCmd}. Available: detail, memory, prompt`);
            }
          }
          break;
        case '/message':
          const allMsgs = this.context.messageSystem?.queryMessages({ meeting_id: this.context.MEETING_ID }) || [];
          if (args.length === 1) {
            console.log(JSON.stringify(allMsgs, null, 2));
            console.log("Tip: Try '/message list', '/message detail <id>', '/message filter <agent_id>'");
          } else if (args[1] === "list") {
            const summary = allMsgs.map(m => `[${m.message_id}] From: ${m.sender} Type: ${m.message_type}`);
            console.log(summary.length ? summary.join("\n") : "No messages.");
          } else if (args[1] === "detail") {
            const msgId = args[2];
            const msg = allMsgs.find(m => m.message_id === msgId);
            console.log(msg ? JSON.stringify(msg, null, 2) : `Message '${msgId}' not found.`);
          } else if (args[1] === "filter") {
            const senderId = args[2];
            const filtered = allMsgs.filter(m => m.sender === senderId);
            console.log(filtered.length ? JSON.stringify(filtered, null, 2) : `No messages from '${senderId}'.`);
          } else {
            console.log(`Unknown subcommand for /message: ${args[1]}`);
          }
          break;
        case '/prompt':
          if (this.context.lastPrompt) {
            console.log("\n--- LLM Prompt ---");
            console.log(JSON.stringify(this.context.lastPrompt, null, 2));
            console.log("------------------\n");
          } else {
            console.log("No prompt available in current context (only available at before_llm).");
          }
          break;
        case '/dump':
          const file = args[1] || 'debug_snapshot.json';
          const dumpData = {
            meeting_id: this.context.MEETING_ID,
            stage: this.context.stage?.stage_id,
            agent_id: this.context.agent_id,
            state: this.context.stateStore?.get(this.context.MEETING_ID)?.state,
            messages: this.context.messageSystem?.queryMessages({ meeting_id: this.context.MEETING_ID })
          };
          fs.writeFileSync(file, JSON.stringify(dumpData, null, 2));
          console.log(`Snapshot saved to ${file}`);
          break;
        case 'help':
          console.log("Commands:");
          console.log("  /resume                     - Resume execution");
          console.log("  /pause                      - Pause execution at next breakpoint");
          console.log("  /next                       - Step to the very next breakpoint");
          console.log("  /next stage                 - Run until the next stage starts");
          console.log("  /next agent                 - Run until the next agent is dispatched");
          console.log("  /next llm                   - Run until the next LLM call");
          console.log("  /state                      - Print meeting state tree (Use /state <path> to drill down)");
          console.log("  /stage                      - Print current stage ID");
          console.log("  /stage list                 - List all meeting stages");
          console.log("  /stage detail               - Print current stage configuration");
          console.log("  /agent                      - Print current agent ID");
          console.log("  /agent list                 - List all registered agents");
          console.log("  /agent <id> detail          - Print agent configuration");
          console.log("  /agent <id> prompt          - Print agent LLM prompt (only at before_llm)");
          console.log("  /agent <id> memory          - Print claims produced by this agent");
          console.log("  /message                    - Print message ledger (Try /message list, /message detail <id>, /message filter <agent_id>)");
          console.log("  /dump [file]                - Export snapshot to JSON");
          break;
        default:
          console.log(`Unknown command: ${cmd}. Type 'help' for available commands.`);
      }
    } catch (err) {
      console.error(`Error executing command: ${err.message}`);
    }
  }

  async breakpoint(label, contextUpdates = {}) {
    Object.assign(this.context, contextUpdates);
    
    // Clear transient context if leaving their specific scope
    if (label !== "before_llm") {
      this.context.lastPrompt = null;
    }
    if (label === "before_stage") {
      this.context.agent_id = null;
    }

    let shouldPause = false;
    if (this.pauseTarget === 'any' || this.pauseTarget === label) {
      shouldPause = true;
    }

    if (shouldPause && this.rl) {
      this.pauseTarget = 'any'; // reset to default pause behavior once hit
      console.log(`\n[Debugger] Paused at: ${label}`);
      if (label === "before_llm") {
         console.log(`  Agent: ${this.context.agent_id}`);
         console.log(`  Type '/prompt' to inspect LLM payload.`);
      }
      this.rl.prompt();
      return new Promise((resolve) => {
        this.resumeResolver = resolve;
      });
    }
  }

  close() {
    if (this.rl) {
      this.rl.close();
    }
    this.enabled = false;
  }
}
