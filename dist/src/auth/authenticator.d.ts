import type postgres from 'postgres';
export interface AuthContext {
    identityId: string;
    identityType: 'provider' | 'agent';
    permissions: string[];
    apiKeyId?: string;
}
export declare function authenticateRequest(authorizationHeader: string | undefined, sql: postgres.Sql): Promise<AuthContext>;
export declare function issueApiKey(providerId: string, sql: postgres.Sql): Promise<string>;
//# sourceMappingURL=authenticator.d.ts.map