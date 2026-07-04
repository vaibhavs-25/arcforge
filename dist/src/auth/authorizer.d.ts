import type { AuthContext } from './authenticator.js';
/**
 * Well-known action names used in authorization checks.
 */
export declare const Action: {
    readonly REGISTER: "register";
    readonly UPDATE: "update";
    readonly DEPRECATE: "deprecate";
    readonly DELETE: "delete";
    readonly DISCOVER: "discover";
    readonly INVOKE: "invoke";
};
export type ActionValue = (typeof Action)[keyof typeof Action];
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
export declare function authorizeAction(authContext: AuthContext, action: ActionValue, resourceOwnerId?: string): boolean;
//# sourceMappingURL=authorizer.d.ts.map