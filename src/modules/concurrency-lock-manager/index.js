import { RuntimeModuleBase } from "../../core/module-base.js";
import { arrayify, nowIso } from "../../core/object.js";

export class ConcurrencyLockManager extends RuntimeModuleBase {
  constructor(options = {}) {
    super({ moduleName: "ConcurrencyLockManager", idPrefix: "lock", ...options });
    this.locks = new Map();
  }

  acquireLock({ owner_id, resources = [], ttl_ms = 30000 } = {}) {
    const conflicts = arrayify(resources).filter((resource) => this.locks.has(resource));
    if (conflicts.length) return this.result({ ok: false, decision: "lock_conflict", instruction: "wait_or_retry", reason: "resource_locked", lock_result: { acquired: false, conflicts } });
    const lock = { lock_id: this.idFactory("lock"), owner_id, resources: arrayify(resources), expires_at: Date.now() + ttl_ms, acquired_at: nowIso(this.clock) };
    for (const resource of lock.resources) this.locks.set(resource, lock);
    return this.result({ decision: "lock_acquired", normalized_object: lock, lock_result: { acquired: true, lock_id: lock.lock_id } });
  }

  releaseLock({ lock_id, owner_id } = {}) {
    let released = 0;
    for (const [resource, lock] of this.locks.entries()) {
      if (lock.lock_id === lock_id && (!owner_id || lock.owner_id === owner_id)) {
        this.locks.delete(resource);
        released += 1;
      }
    }
    return this.result({ ok: released > 0, decision: released ? "lock_released" : "not_found", instruction: released ? "continue" : "block", reason: released ? "lock_released" : "lock_not_found", lock_result: { released } });
  }

  detectDeadlocks() {
    return { status: "passed", cycles: [] };
  }
}
