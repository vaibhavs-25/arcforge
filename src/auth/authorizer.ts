// ---------------------------------------------------------------------------
// Authorization module — ownership-based access control.
// Requirements: 9.3, 9.4, 9.5
// ---------------------------------------------------------------------------

import type { AuthContext } from './authenticator.js';
import { AuthorizationError } from '../common/errors.js';

// ---------------------------------------------------------------------------
// Actions
// ---------------------------------------------------------------------------

/**
 * Well-known action names used in authorization checks.
 */
export const Action = {
  REGISTER: 'register',
  UPDATE: 'update',
  DEPRECATE: 'deprecate',
  DELETE: 'delete',
  DISCOVER: 'discover',
  INVOKE: 'invoke',
} as const;

export type ActionValue = (typeof Action)[keyof typeof Action];

// ---------------------------------------------------------------------------
// authorizeAction
// ---------------------------------------------------------------------------

/**
 * Check whether the authenticated identity is authorized to perform the given
 * action on the specified resource.
 *
 * Rules (Requirements 9.3, 9.4, 9.5):
 *   - Providers can only modify (update, deprecate, delete) capabilities they own.
 *   - All authenticated agents can discover and invoke any published capability.
 *   - Register requires the 'register' permission.
 *
 * @param authContext  - The authenticated identity context.
 * @param action       - The action being performed.
 * @param resourceOwnerId - The provider_id that owns the target resource (for
 *                           mutation actions). May be omitted for discovery/invoke.
 * @returns `true` if authorized.
 * @throws {AuthorizationError} 403 if the caller is not authorized.
 */
export function authorizeAction(
  authContext: AuthContext,
  action: ActionValue,
  resourceOwnerId?: string,
): boolean {
  // Discovery and invocation are open to all authenticated identities (Req 9.5)
  if (action === Action.DISCOVER || action === Action.INVOKE) {
    return true;
  }

  // Mutation actions (register, update, deprecate, delete) are restricted to
  // providers only.
  if (authContext.identityType !== 'provider') {
    throw new AuthorizationError(
      `Agents are not authorized to perform '${action}' on capabilities`,
    );
  }

  // For mutation actions that target a specific resource, enforce ownership (Req 9.3)
  if (
    resourceOwnerId !== undefined &&
    authContext.identityId !== resourceOwnerId
  ) {
    throw new AuthorizationError(
      `Provider ${authContext.identityId} is not authorized to ${action} capability owned by provider ${resourceOwnerId}`,
    );
  }

  // Check that the provider has the required permission in their permissions list
  if (
    authContext.permissions.length > 0 &&
    !authContext.permissions.includes(action)
  ) {
    throw new AuthorizationError(
      `Provider ${authContext.identityId} lacks '${action}' permission`,
    );
  }

  return true;
}
