import { createIdFactory } from "../../core/id.js";
import { deepClone, nowIso } from "../../core/object.js";
import { runtimeInstruction } from "../../core/result.js";
import { TraceReplayAudit } from "../trace/index.js";
import { MeetingController } from "../meeting-controller/index.js";

export class RuntimeMainLoop {
  constructor({
    controller = new MeetingController(),
    trace = controller.trace ?? new TraceReplayAudit(),
    agentGateway,
    idFactory = createIdFactory("loop"),
    clock
  } = {}) {
    this.controller = controller;
    this.trace = trace;
    this.agentGateway = agentGateway ?? defaultAgentGateway;
    this.idFactory = idFactory;
    this.clock = clock;
    this.sessions = new Map();
  }

  createSession({ meeting_id, meeting_type, runtime_manifest, initial_state = {}, permission_snapshot = {}, trace_context = {} } = {}) {
    const init = this.controller.initialize({
      meeting_id,
      meeting_type,
      runtime_manifest,
      initial_state,
      permission_snapshot,
      trace_context: {
        trace_id: trace_context.trace_id ?? this.idFactory("trace"),
        correlation_id: trace_context.correlation_id ?? this.idFactory("corr"),
        ...trace_context
      }
    });
    if (!init.ok) return init;
    const session = {
      session_id: this.idFactory("session"),
      meeting_id,
      meeting_type,
      runtime_manifest: deepClone(runtime_manifest),
      status: "created",
      tick_index: 0,
      tick_records: [],
      created_at: nowIso(this.clock)
    };
    this.sessions.set(meeting_id, session);
    return {
      ok: true,
      runtime_decision: "session_created",
      controller_instruction: runtimeInstruction("start_meeting", "runtime_session_created", { session_id: session.session_id }),
      runtime_session: session,
      controller_result: init,
      trace_record: this.recordTickTrace(session, "runtime.session.created", "session_created")
    };
  }

  getSession(meeting_id) {
    const session = this.sessions.get(meeting_id);
    return session ? deepClone(session) : undefined;
  }

  runTick({ meeting_id } = {}) {
    const session = this.sessions.get(meeting_id);
    if (!session) {
      return {
        ok: false,
        runtime_decision: "not_found",
        controller_instruction: runtimeInstruction("block", "runtime_session_not_found", { meeting_id })
      };
    }
    const controllerRecord = this.controller.getRecord(meeting_id);
    if (!controllerRecord) {
      return {
        ok: false,
        runtime_decision: "controller_missing",
        controller_instruction: runtimeInstruction("block", "controller_record_missing")
      };
    }
    session.tick_index += 1;
    const tick = {
      tick_id: this.idFactory("tick"),
      tick_index: session.tick_index,
      meeting_id,
      stage_id: controllerRecord.stage_cursor?.current_stage_id,
      started_at: nowIso(this.clock),
      actions: []
    };

    if (controllerRecord.status === "created") {
      const result = this.controller.startMeeting(meeting_id);
      tick.actions.push({ type: "start_meeting", result });
      return this.finishTick(session, tick, result);
    }

    if (controllerRecord.status === "completed" || controllerRecord.status === "degraded" || controllerRecord.status === "terminated") {
      const result = {
        ok: true,
        runtime_decision: controllerRecord.status,
        controller_instruction: runtimeInstruction("no_op", "meeting_already_finished", { status: controllerRecord.status })
      };
      tick.actions.push({ type: "no_op", result });
      return this.finishTick(session, tick, result);
    }

    const stage = controllerRecord.runtime_manifest.stage_manifests?.[controllerRecord.stage_cursor.current_stage_index];
    if (!stage) {
      const result = {
        ok: true,
        runtime_decision: controllerRecord.degraded_markers?.length ? "degraded" : "completed",
        controller_instruction: runtimeInstruction("finalize_meeting", "no_more_stages")
      };
      tick.actions.push({ type: "finalize", result });
      return this.finishTick(session, tick, result);
    }

    const stageStart = this.controller.startStage({ meeting_id, stage_id: stage.stage_id });
    tick.actions.push({ type: "stage_start", result: stageStart });
    if (!stageStart.ok) return this.finishTick(session, tick, stageStart);

    const plan = this.controller.planStageExecution({ meeting_id, stage_id: stage.stage_id });
    tick.actions.push({ type: "stage_plan", result: plan });
    if (!plan.ok) return this.finishTick(session, tick, plan);

    for (const agent of plan.stage_execution_plan.agents) {
      const dispatch = this.controller.scheduleAgentInvocation({
        meeting_id,
        stage_id: stage.stage_id,
        agent_id: agent.agent_id
      });
      tick.actions.push({ type: "agent_dispatch", agent_id: agent.agent_id, result: dispatch });
      if (!dispatch.ok) continue;

      const agentOutput = this.agentGateway({
        dispatch: dispatch.invocation_dispatch,
        stage,
        meeting_id,
        tick
      });
      const outputResult = this.controller.handleAgentOutputReceived({
        meeting_id,
        stage_id: stage.stage_id,
        agent_id: agent.agent_id,
        latest_agent_output: agentOutput,
        invocation_reason: dispatch.invocation_dispatch.invocation_reason
      });
      tick.actions.push({ type: "agent_output", agent_id: agent.agent_id, result: outputResult });
    }

    const completion = this.controller.completeStage({
      meeting_id,
      stage_output_candidate: createStageOutputCandidate(stage, tick)
    });
    tick.actions.push({ type: "stage_complete", result: completion });
    return this.finishTick(session, tick, completion);
  }

  runUntilComplete({ meeting_id, max_ticks = 50 } = {}) {
    const ticks = [];
    for (let index = 0; index < max_ticks; index += 1) {
      const tick = this.runTick({ meeting_id });
      ticks.push(tick);
      const session = this.sessions.get(meeting_id);
      const controllerRecord = this.controller.getRecord(meeting_id);
      if (!tick.ok || ["completed", "degraded", "terminated"].includes(controllerRecord?.status)) {
        if (session) session.status = controllerRecord?.status ?? tick.runtime_decision;
        return {
          ok: tick.ok,
          runtime_decision: controllerRecord?.status ?? tick.runtime_decision,
          controller_instruction: runtimeInstruction("stop_loop", "runtime_loop_finished", { status: controllerRecord?.status }),
          ticks,
          runtime_session: this.getSession(meeting_id)
        };
      }
    }
    return {
      ok: false,
      runtime_decision: "tick_limit_exceeded",
      controller_instruction: runtimeInstruction("pause", "runtime_tick_limit_exceeded", { max_ticks }),
      ticks,
      runtime_session: this.getSession(meeting_id)
    };
  }

  finishTick(session, tick, result) {
    tick.finished_at = nowIso(this.clock);
    tick.runtime_decision = result.runtime_decision;
    tick.controller_instruction = result.controller_instruction;
    const trace_record = this.recordTickTrace(session, "runtime.tick", result.runtime_decision, tick);
    tick.trace_ref = trace_record.trace_id;
    session.tick_records.push(tick);
    session.status = result.runtime_decision;
    this.sessions.set(session.meeting_id, session);
    return {
      ok: result.ok !== false,
      runtime_decision: result.runtime_decision,
      controller_instruction: result.controller_instruction,
      runtime_tick_record: tick,
      trace_record,
      result
    };
  }

  recordTickTrace(session, record_type, decision, payload = {}) {
    return this.trace.recordRuntimeFact({
      meeting_id: session.meeting_id,
      meeting_type: session.meeting_type,
      record_type,
      module: "RuntimeMainLoop",
      phase: "runtime_tick",
      decision,
      payload
    });
  }
}

function defaultAgentGateway({ dispatch }) {
  return {
    output_type: "claim",
    claim: `${dispatch.agent_id} completed ${dispatch.invocation_reason}.`,
    evidence_refs: [`context:${dispatch.context_view_ref}`]
  };
}

function createStageOutputCandidate(stage, tick) {
  const required = stage.stage_contract?.completion_criteria?.required_output_fields ?? [];
  const candidate = {
    stage_id: stage.stage_id,
    message_refs: tick.actions
      .filter((action) => action.result?.message?.message_id)
      .map((action) => action.result.message.message_id),
    completed: true
  };
  for (const field of required) {
    if (candidate[field] === undefined) candidate[field] = `auto_${field}`;
  }
  return candidate;
}
