# 060 Meeting Type Checklist

Design document: `doc/设计/result/060_MeetingType设计-prompt-result.md`

| Requirement feature | Implemented feature | Test evidence |
| --- | --- | --- |
| YAML template configuration | `config/meeting-types/brainstorm.yaml`, `review.yaml`, and `decision.yaml` define meeting templates outside runtime code | `tests/meeting-type-config.test.js` |
| Config loader | `loadMeetingTypeTemplate()`, `loadMeetingTypeTemplates()`, and `listMeetingTypeTemplateFiles()` parse YAML config files with the `yaml` package | `tests/meeting-type-config.test.js` |
| Meeting Type Registry | `registerMeetingTypeTemplate()` normalizes, validates, versions, hashes, stores, and traces templates | `tests/06-meeting-type.test.js` |
| Template validation | `validateTemplate()` checks template id, meeting type, stages, output contract warnings, and stage completeness | `tests/06-meeting-type.test.js` |
| Intent parsing | `parseIntent()` extracts explicit type, goal text, constraints, object type, output need, and deterministic domain tags | `tests/06-meeting-type.test.js` |
| Type recommendation | `recommendMeetingType()` scores available templates, returns primary type, alternatives, auxiliary types, confidence, reasons, missing inputs, event, and trace | `tests/06-meeting-type.test.js`, `tests/00-all-modules-e2e.test.js` |
| Hybrid resolution inputs | Recommendation emits auxiliary meeting types and injection points when secondary templates pass the configured threshold | Implementation in `src/modules/meeting-type/index.js` |
| Template resolution | `resolveMeetingType()` turns a selected template into resolved template, stage blueprints, agent requirements, skill requirements, and output contract | `tests/06-meeting-type.test.js` |
| Runtime blueprint generation | `generateRuntimeBlueprint()` emits Manifest Compiler-compatible `meeting_type_template`, controller directives, state patch proposal, and memory write proposal | `tests/06-meeting-type.test.js`, `tests/00-all-modules-e2e.test.js` |
| End-to-end instantiation | `instantiateMeetingType()` chains recommendation, resolution, and blueprint generation into a `meeting_type_result` | `tests/06-meeting-type.test.js`, `tests/00-all-modules-e2e.test.js` |
| Type change control | `validateTypeChange()` blocks unsafe type changes after completed stages unless the caller chooses a rebuild flow | `tests/06-meeting-type.test.js` |
| Runtime traceability | Registration, recommendation, resolution, blueprint generation, instantiation, invalid template, and type-change decisions write trace records | `tests/06-meeting-type.test.js`, `tests/00-all-modules-e2e.test.js` |
