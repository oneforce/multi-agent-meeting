# 320 Runtime Manifest Compiler Checklist

Design document: `doc/设计/result/320_Runtime_Manifest_Compiler设计-prompt-result.md`

| Requirement feature | Implemented feature | Test evidence |
| --- | --- | --- |
| Meeting Template compilation | `compileRuntimeManifest()` compiles meeting contract, stage order, overrides, and registry snapshots | `tests/32-runtime-manifest-compiler.test.js` |
| Stage Contract compilation | `compileStageManifest()` creates stage goal, input contract, output contract, completion criteria, failure policy, gates | `tests/32-runtime-manifest-compiler.test.js` |
| Turn Policy compilation | `compileTurnManifest()` adds `max_turns`, `stop_condition`, convergence strategy, and per-turn output contract | Implementation in `src/modules/runtime-manifest-compiler/index.js` |
| Agent Invocation Contract compilation | `compileInvocationManifest()` freezes agent list, role type, capabilities, output protocol, timeout | `tests/32-runtime-manifest-compiler.test.js` |
| Protocol Mapping compilation | `compileProtocolManifest()` freezes output protocol, message schema, message-to-event, event-to-action, action-to-patch | `tests/32-runtime-manifest-compiler.test.js` |
| Permission/Capability compilation | `compilePermissionManifest()` freezes snapshot, actors, roles, allowed/denied grants, capability registry | `tests/32-runtime-manifest-compiler.test.js` |
| Context Contract compilation | `compileContextManifest()` defines visibility, budget, refresh triggers, forbidden scopes | Implementation in `src/modules/runtime-manifest-compiler/index.js` |
| State Write Contract compilation | `compileStateManifest()` defines allowed paths, forbidden paths, transaction and rollback policy | `tests/32-runtime-manifest-compiler.test.js` |
| Quality Gate Plan compilation | `compileGateManifest()` builds global gate list and per-stage gate map | `tests/32-runtime-manifest-compiler.test.js` |
| Memory Policy compilation | `compileMemoryManifest()` defines read, commit, and TTL policies | Implementation in `src/modules/runtime-manifest-compiler/index.js` |
| Trace/Replay Contract compilation | Calls `TraceReplayAudit.compileTraceContract()` and embeds trace manifest | `tests/32-runtime-manifest-compiler.test.js` |
| Artifact/Object Contract compilation | `compileArtifactManifest()` registers claim/evidence/assumption/decision/risk/candidate object types | Implementation in `src/modules/runtime-manifest-compiler/index.js` |
| Manifest validation and freeze | `validateRuntimeManifest()` checks stage/protocol/state/trace completeness and sets `frozen`/`blocked` | `tests/32-runtime-manifest-compiler.test.js` |
| Runtime Manifest Patch | `applyRuntimeManifestPatch()` supports adding later-stage agents and rejects completed-stage mutation | Implemented; no dedicated test yet |

