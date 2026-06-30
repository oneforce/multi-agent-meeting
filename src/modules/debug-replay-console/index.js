import { RuntimeModuleBase } from "../../core/module-base.js";

export class DebugReplayConsole extends RuntimeModuleBase {
  constructor(options = {}) {
    super({ moduleName: "DebugReplayConsole", idPrefix: "debug", ...options });
  }

  buildDebugTimeline({ trace_records = [], meeting_id, stage_id } = {}) {
    const filtered = trace_records.filter((record) => (!meeting_id || record.meeting_id === meeting_id) && (!stage_id || record.stage_id === stage_id));
    const timeline = {
      debug_timeline_id: this.idFactory("debug_timeline"),
      meeting_id,
      stage_id,
      items: filtered.map((record) => ({
        trace_id: record.trace_id,
        record_type: record.record_type,
        module: record.module,
        decision: record.decision,
        created_at: record.created_at
      }))
    };
    return this.result({ decision: "timeline_built", normalized_object: timeline, debug_timeline: timeline });
  }

  buildRuntimeTree({ trace_records = [], meeting_id, stage_id, stage_order = [], agent_registry = {} } = {}) {
    const filtered = trace_records
      .map((record, index) => ({ ...record, _debug_index: index }))
      .filter((record) => (!meeting_id || record.meeting_id === meeting_id) && (!stage_id || record.stage_id === stage_id))
      .sort(compareTraceRecords);

    const root = treeNode({
      id: `meeting:${meeting_id ?? "all"}`,
      kind: "meeting",
      label: `Meeting ${meeting_id ?? "all"}`
    });

    const runtimeRecords = [];
    const stageBuckets = new Map();
    for (const record of filtered) {
      if (!record.stage_id) {
        runtimeRecords.push(record);
        continue;
      }
      const bucket = stageBuckets.get(record.stage_id) ?? [];
      bucket.push(record);
      stageBuckets.set(record.stage_id, bucket);
    }

    if (runtimeRecords.length) {
      root.children.push(buildRecordGroup({
        id: `${root.id}:runtime`,
        kind: "runtime",
        label: "Runtime",
        records: runtimeRecords
      }));
    }

    const stageIndex = new Map(stage_order.map((stageId, index) => [stageId, index]));
    const stageIds = Array.from(stageBuckets.keys()).sort((left, right) => {
      const leftKnown = stageIndex.has(left);
      const rightKnown = stageIndex.has(right);
      if (leftKnown && rightKnown) return stageIndex.get(left) - stageIndex.get(right);
      if (leftKnown) return -1;
      if (rightKnown) return 1;
      return firstRecordIndex(stageBuckets.get(left)) - firstRecordIndex(stageBuckets.get(right)) || left.localeCompare(right);
    });

    for (const currentStageId of stageIds) {
      root.children.push(buildStageNode(currentStageId, stageBuckets.get(currentStageId), { agent_registry }));
    }

    annotateCounts(root);
    const tree = {
      debug_tree_id: this.idFactory("debug_tree"),
      meeting_id,
      stage_id,
      record_count: filtered.length,
      stage_count: stageIds.length,
      node_count: countNodes(root),
      root
    };
    return this.result({ decision: "runtime_tree_built", normalized_object: tree, debug_tree: tree });
  }

  renderRuntimeTreeText({ debug_tree, include_trace_ids = false, max_depth = Infinity } = {}) {
    const lines = [];
    renderNode(debug_tree?.root, { lines, include_trace_ids, max_depth });
    const rendered = {
      debug_tree_id: debug_tree?.debug_tree_id,
      line_count: lines.length,
      tree_text: lines.join("\n")
    };
    return this.result({
      decision: "runtime_tree_rendered",
      normalized_object: rendered,
      tree_text: rendered.tree_text,
      rendered_tree: rendered
    });
  }

  explainFailure({ trace_records = [], audit_result } = {}) {
    const failedRecords = trace_records.filter((record) => record.status === "rejected" || record.errors?.length);
    const explanation = {
      explanation_id: this.idFactory("failure_explanation"),
      issue_count: audit_result?.issues?.length ?? failedRecords.length,
      issues: audit_result?.issues ?? failedRecords.map((record) => ({ code: record.errors?.[0] ?? "runtime_failure", trace_id: record.trace_id })),
      summary: failedRecords.length ? "Runtime has rejected or degraded records." : "No failure records found."
    };
    return this.result({ decision: "failure_explained", normalized_object: explanation, debug_explanation: explanation });
  }

  createReplayConsoleView({ replay_plan, replay_result } = {}) {
    const view = {
      replay_console_view_id: this.idFactory("replay_view"),
      replay_plan_id: replay_plan?.replay_plan_id,
      replay_status: replay_result?.status,
      diffs: replay_result?.diffs ?? [],
      record_count: replay_plan?.trace_record_refs?.length ?? replay_result?.replayed_record_count ?? 0
    };
    return this.result({ decision: "replay_view_created", normalized_object: view, replay_console_view: view });
  }
}

function buildStageNode(stageId, records = [], { agent_registry = {} } = {}) {
  const node = treeNode({
    id: `stage:${stageId}`,
    kind: "stage",
    label: `Stage ${stageId}`
  });
  const stageRuntimeRecords = [];
  const turnBuckets = new Map();

  for (const record of records) {
    if (!record.turn_id) {
      stageRuntimeRecords.push(record);
      continue;
    }
    const bucket = turnBuckets.get(record.turn_id) ?? [];
    bucket.push(record);
    turnBuckets.set(record.turn_id, bucket);
  }

  if (stageRuntimeRecords.length) {
    node.children.push(buildRecordGroup({
      id: `${node.id}:runtime`,
      kind: "stage_runtime",
      label: "Stage runtime",
      records: stageRuntimeRecords
    }));
  }

  const turnIds = Array.from(turnBuckets.keys()).sort((left, right) => (
    firstRecordIndex(turnBuckets.get(left)) - firstRecordIndex(turnBuckets.get(right)) || left.localeCompare(right)
  ));
  for (const turnId of turnIds) {
    node.children.push(buildTurnNode(stageId, turnId, turnBuckets.get(turnId), { agent_registry }));
  }
  return node;
}

function buildTurnNode(stageId, turnId, records = [], { agent_registry = {} } = {}) {
  const node = treeNode({
    id: `stage:${stageId}:turn:${turnId}`,
    kind: "turn",
    label: `Turn ${turnId}`
  });
  const turnRuntimeRecords = [];
  const agentBuckets = new Map();

  for (const record of records) {
    if (!record.agent_id) {
      turnRuntimeRecords.push(record);
      continue;
    }
    const bucket = agentBuckets.get(record.agent_id) ?? [];
    bucket.push(record);
    agentBuckets.set(record.agent_id, bucket);
  }

  if (turnRuntimeRecords.length) {
    node.children.push(buildRecordGroup({
      id: `${node.id}:runtime`,
      kind: "turn_runtime",
      label: "Turn runtime",
      records: turnRuntimeRecords
    }));
  }

  const agentIds = Array.from(agentBuckets.keys()).sort((left, right) => (
    firstRecordIndex(agentBuckets.get(left)) - firstRecordIndex(agentBuckets.get(right)) || left.localeCompare(right)
  ));
  for (const agentId of agentIds) {
    const agentProfile = agent_registry[agentId] ?? {};
    node.children.push(buildRecordGroup({
      id: `${node.id}:agent:${agentId}`,
      kind: "agent",
      label: formatAgentLabel(agentId, agentProfile),
      metadata: {
        agent_id: agentId,
        display_name: agentProfile.display_name,
        emoji: agentProfile.emoji,
        role_type: agentProfile.role_type
      },
      records: agentBuckets.get(agentId)
    }));
  }
  return node;
}

function formatAgentLabel(agentId, agentProfile = {}) {
  return agentProfile.emoji ? `Agent ${agentProfile.emoji} ${agentId}` : `Agent ${agentId}`;
}

function buildRecordGroup({ id, kind, label, records = [] }) {
  return treeNode({
    id,
    kind,
    label,
    children: records.map(recordToNode)
  });
}

function recordToNode(record) {
  return treeNode({
    id: `trace:${record.trace_id}`,
    kind: "record",
    label: `${record.module ?? "runtime"}: ${record.record_type}`,
    trace_id: record.trace_id,
    status: record.status,
    decision: record.decision,
    metadata: {
      created_at: record.created_at,
      input_refs: record.input_refs ?? {},
      output_refs: record.output_refs ?? {},
      warnings: record.warnings ?? [],
      errors: record.errors ?? []
    },
    record_count: 1
  });
}

function treeNode({ id, kind, label, children = [], ...rest }) {
  return {
    id,
    kind,
    label,
    children,
    ...rest
  };
}

function annotateCounts(node) {
  if (!node) return 0;
  if (node.kind === "record") {
    node.record_count = 1;
    node.child_count = 0;
    return 1;
  }
  const count = node.children.reduce((total, child) => total + annotateCounts(child), 0);
  node.record_count = count;
  node.child_count = node.children.length;
  return count;
}

function countNodes(node) {
  if (!node) return 0;
  return 1 + node.children.reduce((total, child) => total + countNodes(child), 0);
}

function compareTraceRecords(left, right) {
  return String(left.created_at ?? "").localeCompare(String(right.created_at ?? ""))
    || left._debug_index - right._debug_index
    || String(left.trace_id ?? "").localeCompare(String(right.trace_id ?? ""));
}

function firstRecordIndex(records = []) {
  return records.reduce((min, record) => Math.min(min, record._debug_index ?? Number.MAX_SAFE_INTEGER), Number.MAX_SAFE_INTEGER);
}

function renderNode(node, { lines, prefix = "", is_last = true, depth = 0, include_trace_ids, max_depth }) {
  if (!node || depth > max_depth) return;
  const connector = depth === 0 ? "" : is_last ? "`-- " : "|-- ";
  lines.push(`${prefix}${connector}${formatNodeLabel(node, include_trace_ids)}`);
  if (depth === max_depth) return;
  const childPrefix = depth === 0 ? "" : `${prefix}${is_last ? "    " : "|   "}`;
  node.children.forEach((child, index) => {
    renderNode(child, {
      lines,
      prefix: childPrefix,
      is_last: index === node.children.length - 1,
      depth: depth + 1,
      include_trace_ids,
      max_depth
    });
  });
}

function formatNodeLabel(node, includeTraceIds) {
  const tags = [];
  if (node.kind !== "record") tags.push(`${node.record_count ?? 0} records`);
  if (node.kind === "record") {
    if (node.decision) tags.push(node.decision);
    if (node.status && node.status !== "accepted") tags.push(node.status);
    if (node.metadata?.errors?.length) tags.push(`errors:${node.metadata.errors.length}`);
    if (node.metadata?.warnings?.length) tags.push(`warnings:${node.metadata.warnings.length}`);
    if (includeTraceIds && node.trace_id) tags.push(node.trace_id);
  }
  const label = localizeNodeLabel(node);
  return tags.length ? `${label} [${tags.join(", ")}]` : label;
}

function localizeNodeLabel(node) {
  if (node.kind === "record") {
    const recordType = node.label.split(": ").at(1);
    const translated = RECORD_TYPE_LABELS_ZH[recordType];
    return translated ? `${node.label}（${translated}）` : node.label;
  }
  const translated = NODE_KIND_LABELS_ZH[node.kind];
  return translated ? `${node.label}（${translated}）` : node.label;
}

const NODE_KIND_LABELS_ZH = {
  meeting: "会议",
  runtime: "运行时",
  stage: "阶段",
  stage_runtime: "阶段运行时",
  turn: "轮次",
  turn_runtime: "轮次运行时",
  agent: "智能体"
};

const RECORD_TYPE_LABELS_ZH = {
  "meeting_type.recommended": "会议类型推荐",
  "meeting_type.resolved": "会议类型解析",
  "meeting_type.blueprint_generated": "运行蓝图生成",
  "meeting_type.instantiated": "会议类型实例化",
  "trace.contract.compiled": "Trace 合约编译",
  "manifest.compiled": "运行清单编译",
  "controller.initialized": "控制器初始化",
  "meeting.started": "会议开始",
  "stage.start.evaluated": "阶段启动校验",
  "agent_invocation.plan_scheduled": "Agent 调用计划",
  "context.view_built": "上下文视图构建",
  "agent.invoked": "Agent 已调用",
  "agent_output.normalized": "Agent 输出规范化",
  "agent.output": "Agent 输出协议处理",
  "protocol.chain": "协议链记录",
  "message.created": "消息创建",
  "message_to_event.converted": "消息转事件",
  "event.created": "事件创建",
  "interrupt.decision": "中断策略决策",
  "patch.proposed": "状态补丁提交",
  "transaction.committed": "状态事务提交",
  "quality_gate.evaluated": "质量门评估",
  "turn.output.created": "轮次输出创建",
  "stage.output.created": "阶段输出创建",
  "memory.commit.requested": "记忆提交请求",
  "stage.completed": "阶段完成",
  "artifact.candidate_registered": "产物候选登记",
  "claim.registered": "声明登记",
  "runtime_patch.impact_analyzed": "运行补丁影响分析"
};
