import { arrayify } from "./object.js";

export function matchesCapability(grant, capability) {
  if (grant === "*" || grant === capability) return true;
  if (typeof grant !== "string") return false;
  if (grant.endsWith("*")) return capability.startsWith(grant.slice(0, -1));
  return false;
}

export function hasCapability(permissionSnapshot = {}, actorId, capability) {
  if (!capability) return true;

  const denied = arrayify(permissionSnapshot.denied);
  if (denied.some((grant) => matchesCapability(grant, capability))) return false;

  const globalAllowed = arrayify(permissionSnapshot.allowed ?? permissionSnapshot.capabilities);
  if (globalAllowed.some((grant) => matchesCapability(grant, capability))) return true;

  const actor = permissionSnapshot.actors?.[actorId] ?? permissionSnapshot.agents?.[actorId] ?? {};
  const actorDenied = arrayify(actor.denied);
  if (actorDenied.some((grant) => matchesCapability(grant, capability))) return false;

  const actorCapabilities = arrayify(actor.capabilities ?? actor.allowed);
  if (actorCapabilities.some((grant) => matchesCapability(grant, capability))) return true;

  const role = actor.role ?? actor.role_type;
  const roleCapabilities = arrayify(permissionSnapshot.roles?.[role]?.capabilities);
  return roleCapabilities.some((grant) => matchesCapability(grant, capability));
}

export function evaluatePermissions(permissionSnapshot = {}, actorId, capabilities = []) {
  const required = arrayify(capabilities);
  const denied = required.filter((capability) => !hasCapability(permissionSnapshot, actorId, capability));
  return {
    allowed: denied.length === 0,
    actor_id: actorId,
    required_capabilities: required,
    denied_capabilities: denied
  };
}
