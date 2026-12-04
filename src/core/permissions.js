/**
 * SCRINUS Permissions Engine
 * Granular Role-Based Access Control (RBAC).
 *
 * Wired into the live broadcast store, the AI autopilot controls and the
 * sermon export actions (2026-12-03, S4). Before that, this engine existed
 * but nothing called it, so role switching changed the label on the screen
 * and nothing else.
 */

import { DEFAULT_ROLES, migrateRoleId, migratePermissionId } from '../database/schema.js';
import { appStore } from '../stores/appStore.js';
import { AuditLogger } from './auditLogger.js';
import { eventBus } from './eventBus.js';

export class PermissionsEngine {
  static hasPermission(user, permissionId) {
    if (!user) return false;
    // Legacy role/permission ids from before the Admin rename (e.g. a
    // stored user record carrying `role_super_admin`) are translated
    // here, at the single choke point every check flows through.
    const roleId = migrateRoleId(user.role || 'role_volunteer');
    const role = DEFAULT_ROLES.find((r) => r.id === roleId);
    if (!role) return false;

    if (role.permissions.includes('*')) return true;
    return role.permissions.includes(migratePermissionId(permissionId));
  }

  static getRoleDefinition(roleId) {
    return DEFAULT_ROLES.find((r) => r.id === migrateRoleId(roleId)) || DEFAULT_ROLES[DEFAULT_ROLES.length - 1];
  }
}

/**
 * Guard for a user-triggered action. Returns true when the current operator's
 * role carries the permission. Otherwise records the denial in the audit log,
 * tells the operator plainly via toast, and returns false so the caller can
 * simply `if (!requirePermission(...)) return;`.
 */
export function requirePermission(permissionId, actionLabel) {
  const user = appStore.getState().currentUser;
  if (PermissionsEngine.hasPermission(user, permissionId)) return true;

  const role = PermissionsEngine.getRoleDefinition(user?.role);
  try {
    const logged = AuditLogger.log({
      action: 'PERMISSION_DENIED',
      resource: actionLabel,
      details: `${user?.name || 'Unknown operator'} (${role.name}) lacks ${permissionId}`
    });
    if (logged && typeof logged.catch === 'function') logged.catch(() => {});
  } catch (e) {
    /* audit logging must never block the denial itself */
  }
  eventBus.emit('toast:notify', {
    type: 'danger',
    title: 'Permission Required',
    message: `The ${role.name} role cannot ${actionLabel}. Switch to a role with access, or ask your media director.`
  });
  return false;
}
