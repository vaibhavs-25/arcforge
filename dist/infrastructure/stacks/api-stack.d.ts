import { Stack, StackProps } from 'aws-cdk-lib';
import { Construct } from 'constructs';
import * as lambda from 'aws-cdk-lib/aws-lambda';
/**
 * Props for ApiStack — accepts registryHandler and executionProxy Lambdas to wire integrations.
 */
export interface ApiStackProps extends StackProps {
    registryHandler?: lambda.IFunction;
    executionProxy?: lambda.IFunction;
    /** Permission Engine Lambda — handles /v1/policies routes */
    permissionsHandler?: lambda.IFunction;
    /** Observability Dashboard Lambda — handles /v1/dashboard/* routes */
    observabilityHandler?: lambda.IFunction;
    /** Testing Service Lambda — handles /v1/test/* routes */
    testingHandler?: lambda.IFunction;
}
/**
 * CapabilityOS API Gateway Stack
 *
 * Creates a REST API with:
 * - API key authentication on all routes (except /v1/health)
 * - Two usage plans:
 *   - invocation-plan: 1000 req/s sustained, burst 200 (capabilities + invoke)
 *   - generation-plan: 10 req/min (0.167/s), burst 1 (generate)
 * - Request validators (body + query string params) on all routes
 * - CORS enabled on all routes
 * - Mock integrations for all routes (replaced with real Lambdas in task 13.1)
 *
 * Requirements: 10.2, 13.1, 13.2, 13.4, 14.1
 */
export declare class ApiStack extends Stack {
    /** The API Gateway REST API ID */
    readonly apiId: string;
    /** The invoke URL of the deployed API stage */
    readonly apiUrl: string;
    /** API key ID for invocation plan consumers */
    readonly invocationApiKeyId: string;
    /** API key ID for generation plan consumers */
    readonly generationApiKeyId: string;
    constructor(scope: Construct, id: string, props?: ApiStackProps);
}
//# sourceMappingURL=api-stack.d.ts.map