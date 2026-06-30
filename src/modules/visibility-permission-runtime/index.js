import { RuntimeModuleBase } from "../../core/module-base.js";
import { arrayify, deepClone } from "../../core/object.js";
import { evaluatePermissions } from "../../core/permissions.js";
import { getAtPath, setAtPath } from "../../core/json-patch.js";

export class VisibilityPermissionRuntime extends RuntimeModuleBase {
  constructor(options = {}) {
    super({ moduleName: "VisibilityPermissionRuntime", idPrefix: "visibility", ...options });
  }

  evaluateVisibility({ subject_id, object = {}, visibility_rule = {}, permission_snapshot = {} } = {}) {
    const required = visibility_rule.required_capability ?? "visibility.read";
    const permission = evaluatePermissions(permission_snapshot, subject_id, [required]);
    const hiddenPaths = arrayify(visibility_rule.hidden_paths);
    const allowed = permission.allowed || Object.keys(permission_snapshot).length === 0;
    return { allowed, subject_id, hidden_paths: hiddenPaths, permission_result: permission };
  }

  redactObject({ subject_id, object = {}, visibility_rule = {}, permission_snapshot = {} } = {}) {
    const visibility = this.evaluateVisibility({ subject_id, object, visibility_rule, permission_snapshot });
    if (!visibility.allowed) return this.result({ ok: false, decision: "visibility_denied", instruction: "block", reason: "visibility_permission_denied", visibility_result: visibility });
    const redacted = deepClone(object);
    for (const path of visibility.hidden_paths) {
      if (getAtPath(redacted, path) !== undefined) setAtPath(redacted, path, "[redacted]");
    }
    return this.result({ decision: "redacted", normalized_object: redacted, visibility_result: visibility });
  }
}
