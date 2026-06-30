import { RuntimeModuleBase } from "../../core/module-base.js";
import { arrayify } from "../../core/object.js";
import { evaluatePermissions, hasCapability } from "../../core/permissions.js";

export class RuntimePermissionCapability extends RuntimeModuleBase {
  constructor(options = {}) {
    super({ moduleName: "RuntimePermissionCapability", idPrefix: "permission", ...options });
    this.snapshots = new Map();
  }

  compilePermissionSnapshot({ snapshot_id, actors = {}, roles = {}, allowed = [], denied = [] } = {}) {
    const snapshot = {
      snapshot_id: snapshot_id ?? this.idFactory("perm_snapshot"),
      actors,
      roles,
      allowed,
      denied,
      frozen: true
    };
    this.snapshots.set(snapshot.snapshot_id, snapshot);
    return this.result({ decision: "compiled", normalized_object: snapshot, permission_snapshot: snapshot });
  }

  checkCapability({ permission_snapshot, actor_id, capability, capabilities } = {}) {
    const required = capabilities ?? arrayify(capability);
    const result = evaluatePermissions(permission_snapshot, actor_id, required);
    return this.result({ ok: result.allowed, decision: result.allowed ? "allowed" : "denied", instruction: result.allowed ? "continue" : "block", reason: result.allowed ? "capability_allowed" : "capability_denied", normalized_object: result, permission_result: result });
  }

  canInvokeAgent(input = {}) {
    return this.checkCapability({ ...input, capabilities: ["agent.invoke", ...arrayify(input.required_capabilities)] });
  }

  canReadContext(input = {}) {
    return hasCapability(input.permission_snapshot, input.actor_id, "context.read");
  }

  canWriteState(input = {}) {
    return this.checkCapability({ ...input, capabilities: [`state.write.${input.state_plane ?? "state"}`] });
  }
}
