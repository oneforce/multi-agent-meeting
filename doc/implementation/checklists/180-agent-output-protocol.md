# 180 Agent Output Protocol Checklist

Design document: `doc/设计/result/180_Agent_Output_Protocol设计-prompt-result.md`

| Requirement feature | Implemented feature | Test evidence |
| --- | --- | --- |
| Raw output envelope | `createOutputEnvelope()` records raw output, agent, stage, context ref, hash, trace context | `tests/18-agent-output-protocol.test.js` |
| Output contract loading | `loadOutputContract()` applies stage contract or safe defaults | `tests/18-agent-output-protocol.test.js` |
| Output classification | `classifyOutput()` detects declared type, action intent, risks, claims, or speech | `tests/18-agent-output-protocol.test.js` |
| Structured normalization | `normalizeAgentOutput()` creates `NormalizedAgentOutput` with payload, message type, evidence refs | `tests/18-agent-output-protocol.test.js` |
| Protocol validation | `validateProtocol()` checks allowed type, required fields, evidence warnings, forbidden intents, permission | `tests/18-agent-output-protocol.test.js` |
| Message candidate generation | `createMessageCandidate()` emits message candidate only after validation | `tests/18-agent-output-protocol.test.js` |
| Action Proposal extraction | `extractActionProposal()` creates structured action intent from output | `tests/18-agent-output-protocol.test.js` |
| State Patch candidate only | `createPatchCandidate()` marks patch candidate as `candidate_only`, never committed | `tests/18-agent-output-protocol.test.js` |
| Boundary pollution detection | `detectBoundaryViolation()` checks forbidden context terms and future/private knowledge flags | `tests/18-agent-output-protocol.test.js` |
| Quality Gate request | `createQualityGateRequest()` emits request for warnings or boundary violations | Implemented in `src/modules/agent-output-protocol/index.js` |
| Trace record | `recordProtocolTrace()` records raw output, normalized output, message/action/patch refs | `tests/18-agent-output-protocol.test.js` |
| Replay/Audit helpers | `auditAgentOutputLineage()` and `replayOutputProtocol()` expose protocol audit APIs | Implemented in `src/modules/agent-output-protocol/index.js` |

