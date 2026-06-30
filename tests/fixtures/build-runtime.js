import {
  RuntimeManifestCompiler,
  TraceReplayAudit,
  StateTransactionManager,
  ActionStatePatchPipeline,
  EventService,
  MessageSystem,
  AgentOutputProtocol,
  RuntimeKernel,
  MeetingController,
  RuntimeMainLoop,
  InMemoryStateStore
} from "../../src/index.js";
import { meetingTypeTemplate, meetingInstanceConfig, agentRegistry, initialState } from "./meeting-template.js";
import { testPermissionSnapshot, testTraceContext } from "../config/test-runtime-config.js";

export function compileTestManifest(trace = new TraceReplayAudit()) {
  const compiler = new RuntimeManifestCompiler({ trace });
  const result = compiler.compileRuntimeManifest({
    meeting_id: "meeting_test",
    meeting_type: "review",
    meeting_type_template: meetingTypeTemplate,
    registry_snapshots: {
      agent_registry: agentRegistry
    },
    permission_snapshot: testPermissionSnapshot,
    instance_overrides: meetingInstanceConfig,
    trace_context: testTraceContext
  });
  return result.runtime_manifest;
}

export function buildRuntime() {
  const trace = new TraceReplayAudit();
  const stateStore = new InMemoryStateStore({
    meeting_test: {
      version: 0,
      state: initialState
    }
  });
  const transactionManager = new StateTransactionManager({ trace, stateStore });
  const eventService = new EventService({ trace });
  const messageSystem = new MessageSystem({ trace, eventService });
  const outputProtocol = new AgentOutputProtocol({ trace });
  const actionPipeline = new ActionStatePatchPipeline({ trace, transactionManager });
  const manifestCompiler = new RuntimeManifestCompiler({ trace });
  const kernel = new RuntimeKernel({
    trace,
    manifestCompiler,
    outputProtocol,
    messageSystem,
    eventService,
    actionPipeline,
    transactionManager
  });
  const controller = new MeetingController({ kernel, trace });
  const mainLoop = new RuntimeMainLoop({ controller, trace });
  return {
    trace,
    stateStore,
    transactionManager,
    eventService,
    messageSystem,
    outputProtocol,
    actionPipeline,
    manifestCompiler,
    kernel,
    controller,
    mainLoop
  };
}
