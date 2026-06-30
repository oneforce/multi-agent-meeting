import { compactSummary, deepClone } from "../core/object.js";

export function createLLMAgentAdapter({
  agentConfigs = {},
  llmClient,
  fallbackAdapter,
  parseOutput = parseJsonOutput
} = {}) {
  if (!llmClient) {
    throw new Error("llmClient is required");
  }

  return async function llmAgentAdapter({ invocation_request, context_view, input } = {}) {
    const agentConfig = resolveAgentConfig(agentConfigs, invocation_request?.agent_id);
    if (!agentConfig) {
      if (fallbackAdapter) return fallbackAdapter({ invocation_request, context_view, input });
      throw new Error(`Agent config not found: ${invocation_request?.agent_id}`);
    }

    const prompt = buildAgentPrompt({
      agent_config: agentConfig,
      invocation_request,
      context_view,
      input
    });

    if (input?._debugger) {
      await input._debugger.breakpoint("before_llm", { agent_id: invocation_request?.agent_id, lastPrompt: prompt });
    }

    const raw = await llmClient.completeJson({
      agent_config: agentConfig,
      invocation_request,
      context_view,
      input,
      prompt,
      response_schema: agentConfig.output_schema ?? agentConfig.output_contract
    });
    let parsed;
    try {
      parsed = parseOutput(raw);
    } catch (error) {
      if (fallbackAdapter) {
        const fallbackOutput = await fallbackAdapter({ invocation_request, context_view, input });
        return {
          ...fallbackOutput,
          agent_metadata: {
            ...(fallbackOutput.agent_metadata ?? {}),
            provider: agentConfig.llm?.provider,
            fallback_reason: "llm_json_parse_failed",
            parse_error: error.message
          }
        };
      }
      throw error;
    }
    return normalizeLLMOutput(parsed, { agent_config: agentConfig, invocation_request });
  };
}

export function createOpenAIResponsesClient({
  apiKey = process.env.OPENAI_API_KEY,
  endpoint = process.env.OPENAI_RESPONSES_ENDPOINT ?? "https://api.openai.com/v1/responses",
  model = process.env.OPENAI_MODEL,
  fetchFn = globalThis.fetch
} = {}) {
  if (!fetchFn) {
    throw new Error("fetch is required for OpenAI Responses client");
  }

  return {
    async completeJson({ agent_config, prompt, response_schema } = {}) {
      const envModel = agent_config?.llm?.model_env ? process.env[agent_config.llm.model_env] : undefined;
      const selectedModel = model ?? envModel ?? agent_config?.llm?.model ?? agent_config?.llm?.default_model;
      if (!apiKey) {
        throw new Error("OPENAI_API_KEY is required for llm mode");
      }
      if (!selectedModel) {
        throw new Error(`model is required for agent ${agent_config?.agent_id}`);
      }

      const body = {
        model: selectedModel,
        input: prompt.messages,
        temperature: agent_config?.llm?.temperature ?? 0.2
      };
      if (response_schema?.json_schema) {
        body.text = {
          format: {
            type: "json_schema",
            name: response_schema.name ?? `${agent_config.agent_id}_output`,
            schema: response_schema.json_schema,
            strict: Boolean(response_schema.strict)
          }
        };
      }

      const response = await fetchFn(endpoint, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          authorization: `Bearer ${apiKey}`
        },
        body: JSON.stringify(body)
      });
      if (!response.ok) {
        const text = await response.text();
        throw new Error(`LLM request failed: ${response.status} ${text}`);
      }
      const json = await response.json();
      return extractOpenAIText(json);
    }
  };
}

export function createOpenAIChatCompletionsClient({
  apiKey = process.env.OPENAI_API_KEY,
  endpoint = process.env.OPENAI_CHAT_COMPLETIONS_ENDPOINT ?? "https://api.openai.com/v1/chat/completions",
  model = process.env.OPENAI_MODEL,
  fetchFn = globalThis.fetch,
  providerName = "openai_chat_completions",
  jsonMode = true
} = {}) {
  if (!fetchFn) {
    throw new Error("fetch is required for Chat Completions client");
  }

  return {
    async completeJson({ agent_config, prompt } = {}) {
      const envModel = agent_config?.llm?.model_env ? process.env[agent_config.llm.model_env] : undefined;
      const selectedModel = model ?? envModel ?? agent_config?.llm?.model ?? agent_config?.llm?.default_model;
      if (!apiKey) {
        throw new Error(`${providerName} API key is required for llm mode`);
      }
      if (!selectedModel) {
        throw new Error(`model is required for agent ${agent_config?.agent_id}`);
      }

      const body = {
        model: selectedModel,
        messages: prompt.messages,
        temperature: agent_config?.llm?.temperature ?? 0.2
      };
      if (jsonMode) {
        body.response_format = { type: "json_object" };
      }

      const response = await fetchFn(endpoint, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          authorization: `Bearer ${apiKey}`
        },
        body: JSON.stringify(body)
      });
      if (!response.ok) {
        const text = await response.text();
        throw new Error(`${providerName} request failed: ${response.status} ${text}`);
      }
      const json = await response.json();
      return extractChatCompletionText(json);
    }
  };
}

export function createDeepSeekChatCompletionsClient({
  apiKey = process.env.DEEPSEEK_API_KEY,
  endpoint = process.env.DEEPSEEK_CHAT_COMPLETIONS_ENDPOINT ?? process.env.DEEPSEEK_ENDPOINT ?? "https://api.deepseek.com/chat/completions",
  model = process.env.DEEPSEEK_MODEL ?? process.env.LLM_MODEL ?? "deepseek-chat",
  fetchFn = globalThis.fetch,
  jsonMode = process.env.DEEPSEEK_JSON_MODE === "0" ? false : true
} = {}) {
  return createOpenAIChatCompletionsClient({
    apiKey,
    endpoint,
    model,
    fetchFn,
    providerName: "deepseek_chat_completions",
    jsonMode
  });
}

export function buildAgentPrompt({ agent_config = {}, invocation_request = {}, context_view = {}, input = {} } = {}) {
  const stagePrompt = agent_config.stage_prompts?.[invocation_request.stage_id] ?? {};
  const outputContract = agent_config.output_contract ?? {};
  const agentPersona = buildAgentPersona(agent_config, stagePrompt);
  const runtimeInstruction = {
    agent_id: invocation_request.agent_id,
    display_name: agent_config.display_name,
    meeting_id: invocation_request.meeting_id,
    stage_id: invocation_request.stage_id,
    turn_id: invocation_request.turn_id,
    turn_index: invocation_request.turn_index,
    invocation_reason: invocation_request.invocation_reason,
    role: agent_config.role_type,
    agent_persona: agentPersona,
    objective: stagePrompt.objective ?? agent_config.objective,
    required_output: stagePrompt.required_output ?? outputContract.required_output,
    allowed_output_types: outputContract.allowed_output_types,
    must_return_json: true,
    expected_schema: {
      output_type: "action_intent",
      payload: {
        action_type: "update_state | append_state",
        path: "<state_path_to_modify>",
        value: "<your_payload_object_here>"
      }
    },
    state_write_rule: "Do not claim committed state changes. Return action_intent only; runtime validates and commits patches."
  };
  const userPayload = {
    runtime_instruction: runtimeInstruction,
    agent_persona: agentPersona,
    context_view: deepClone(context_view),
    state_snapshot: input?.state,
    stage_policy: stagePrompt.policy ?? {},
    output_examples: stagePrompt.examples ?? agent_config.examples ?? []
  };

  return {
    messages: [{
      role: "system",
      content: [
        agent_config.prompt?.system ?? "You are a configured meeting agent.",
        agent_config.prompt?.guardrails ?? "Return only valid JSON. Do not include markdown fences."
      ].filter(Boolean).join("\n\n")
    }, {
      role: "user",
      content: JSON.stringify(userPayload)
    }],
    summary: compactSummary(userPayload, 1000)
  };
}

function buildAgentPersona(agentConfig = {}, stagePrompt = {}) {
  return {
    agent_id: agentConfig.agent_id,
    display_name: agentConfig.display_name,
    emoji: agentConfig.emoji,
    role_type: agentConfig.role_type,
    meeting_types: agentConfig.meeting_types ?? [],
    system_identity: agentConfig.prompt?.system,
    behavior_guardrails: agentConfig.prompt?.guardrails,
    global_objective: agentConfig.objective,
    stage_objective: stagePrompt.objective,
    stage_required_output: stagePrompt.required_output,
    historical_figure: agentConfig.historical_figure ? {
      figure_id: agentConfig.historical_figure.figure_id,
      timeline_anchor: agentConfig.historical_figure.timeline_anchor,
      persona: agentConfig.historical_figure.persona,
      knowledge_state: agentConfig.historical_figure.knowledge_state,
      objectives_at_anchor: agentConfig.historical_figure.objectives_at_anchor,
      source_policy: agentConfig.historical_figure.source_policy
    } : undefined,
    instruction: [
      "You must answer from this persona, not as a generic assistant.",
      "Keep the persona's age, background, values, vocabulary, blind spots, and practical constraints visible in the idea.",
      "The idea value should contain persona-flavored fields when useful, such as source_persona, persona_reasoning, and tradeoffs."
    ]
  };
}

export function parseJsonOutput(raw) {
  if (raw && typeof raw === "object") return deepClone(raw);
  const text = String(raw ?? "").trim();
  const withoutFence = text.replace(/^```(?:json)?/i, "").replace(/```$/i, "").trim();
  return JSON.parse(withoutFence);
}

export function normalizeLLMOutput(output, { agent_config = {}, invocation_request = {} } = {}) {
  const actionIntent = output?.action_intent ?? output?.payload?.action_intent;
  const sourceOutput = actionIntent && typeof actionIntent === "object"
    ? { ...deepClone(output), ...deepClone(actionIntent), output_type: "action_intent" }
    : output;
  const normalized = {
    ...deepClone(sourceOutput),
    output_type: sourceOutput.output_type ?? sourceOutput.type ?? "claim",
    source: sourceOutput.source ?? {
      type: "agent",
      agent_id: invocation_request.agent_id
    }
  };
  if (normalized.output_type === "action_intent") {
    normalized.action_type = normalized.action_type ?? normalized.payload?.action_type ?? "update_state";
    normalized.path = normalized.path ?? normalized.payload?.path ?? normalized.target?.path;
    normalized.value = normalized.value ?? normalized.payload?.value;
    normalized.operations = normalized.operations ?? normalized.payload?.operations;
    normalized.target = normalized.target ?? {
      state_plane: normalized.state_plane ?? normalized.payload?.state_plane,
      path: normalized.path
    };
  }
  normalized.agent_metadata = {
    agent_id: invocation_request.agent_id,
    config_ref: agent_config.config_ref,
    provider: agent_config.llm?.provider
  };
  return normalized;
}

function resolveAgentConfig(agentConfigs, agentId) {
  if (!agentId) return undefined;
  if (Array.isArray(agentConfigs)) {
    return agentConfigs.find((config) => config.agent_id === agentId);
  }
  return agentConfigs[agentId];
}

function extractOpenAIText(response) {
  if (typeof response.output_text === "string") return response.output_text;
  const output = response.output ?? [];
  for (const item of output) {
    for (const content of item.content ?? []) {
      if (typeof content.text === "string") return content.text;
      if (typeof content.output_text === "string") return content.output_text;
    }
  }
  return JSON.stringify(response);
}

function extractChatCompletionText(response) {
  const choice = response.choices?.[0];
  const content = choice?.message?.content;
  if (typeof content === "string") return content;
  if (Array.isArray(content)) {
    const text = content
      .map((part) => part.text ?? part.content ?? "")
      .filter(Boolean)
      .join("");
    if (text) return text;
  }
  return JSON.stringify(response);
}
