import { Stack, CfnOutput } from 'aws-cdk-lib';
import * as apigateway from 'aws-cdk-lib/aws-apigateway';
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
export class ApiStack extends Stack {
    /** The API Gateway REST API ID */
    apiId;
    /** The invoke URL of the deployed API stage */
    apiUrl;
    /** API key ID for invocation plan consumers */
    invocationApiKeyId;
    /** API key ID for generation plan consumers */
    generationApiKeyId;
    constructor(scope, id, props) {
        super(scope, id, props);
        // -------------------------------------------------------------------------
        // REST API
        // -------------------------------------------------------------------------
        const api = new apigateway.RestApi(this, 'CapabilityOSApi', {
            restApiName: 'CapabilityOS-API',
            description: 'CapabilityOS REST API — Registry, Generation, Invocation, Operations',
            deployOptions: {
                stageName: 'v1',
                tracingEnabled: true, // AWS X-Ray (Requirement 12.4)
            },
            // CORS is configured per-method via defaultCorsPreflightOptions on each resource
            defaultCorsPreflightOptions: {
                allowOrigins: apigateway.Cors.ALL_ORIGINS,
                allowMethods: apigateway.Cors.ALL_METHODS,
                allowHeaders: [
                    'Content-Type',
                    'X-Amz-Date',
                    'Authorization',
                    'X-Api-Key',
                    'X-Amz-Security-Token',
                ],
            },
        });
        // -------------------------------------------------------------------------
        // Request validator — validates request body + query string parameters
        // (Requirement 14.1)
        // -------------------------------------------------------------------------
        const bodyAndParamsValidator = new apigateway.RequestValidator(this, 'BodyAndParamsValidator', {
            restApi: api,
            requestValidatorName: 'validate-body-and-params',
            validateRequestBody: true,
            validateRequestParameters: true,
        });
        // -------------------------------------------------------------------------
        // Mock integration helpers
        // -------------------------------------------------------------------------
        /** Returns a 200 mock integration (placeholder until task 13.1) */
        const mockIntegration = () => new apigateway.MockIntegration({
            integrationResponses: [
                {
                    statusCode: '200',
                    responseTemplates: {
                        'application/json': '{"message": "mock response — replace in task 13.1"}',
                    },
                    responseParameters: {
                        'method.response.header.Access-Control-Allow-Origin': "'*'",
                    },
                },
            ],
            requestTemplates: {
                'application/json': '{"statusCode": 200}',
            },
        });
        /** Returns Lambda or Mock integration depending on props */
        const getIntegration = (fn) => {
            if (fn) {
                return new apigateway.LambdaIntegration(fn);
            }
            return mockIntegration();
        };
        /** Standard method options that require an API key and attach the validator */
        const securedMethodOptions = (_httpMethod, additionalParams) => ({
            apiKeyRequired: true,
            requestValidator: bodyAndParamsValidator,
            requestParameters: additionalParams,
            methodResponses: [
                {
                    statusCode: '200',
                    responseParameters: {
                        'method.response.header.Access-Control-Allow-Origin': true,
                    },
                },
                { statusCode: '201' },
                { statusCode: '202' },
                { statusCode: '400' },
                { statusCode: '401' },
                { statusCode: '403' },
                { statusCode: '404' },
                { statusCode: '409' },
                { statusCode: '429' },
                { statusCode: '500' },
            ],
        });
        // -------------------------------------------------------------------------
        // Resource tree
        // -------------------------------------------------------------------------
        // /v1 (deployed as the stage root, so we address sub-paths directly)
        const v1 = api.root.addResource('v1');
        // ------ Registry API: /v1/capabilities ------
        const capabilities = v1.addResource('capabilities');
        // POST /v1/capabilities — Register capability (Requirement 1.x)
        capabilities.addMethod('POST', getIntegration(props?.registryHandler), securedMethodOptions('POST'));
        // GET /v1/capabilities — Search capabilities (Requirement 2.x)
        capabilities.addMethod('GET', getIntegration(props?.registryHandler), securedMethodOptions('GET', {
            'method.request.querystring.query': false,
            'method.request.querystring.provider': false,
            'method.request.querystring.category': false,
            'method.request.querystring.minReliability': false,
            'method.request.querystring.status': false,
            'method.request.querystring.page': false,
            'method.request.querystring.pageSize': false,
        }));
        // /v1/capabilities/{id}
        const capabilityById = capabilities.addResource('{id}');
        // GET /v1/capabilities/{id} — Capability details (Requirement 2.5)
        capabilityById.addMethod('GET', getIntegration(props?.registryHandler), securedMethodOptions('GET', {
            'method.request.path.id': true,
        }));
        // DELETE /v1/capabilities/{id} — Deactivate capability (Requirement 9.3)
        capabilityById.addMethod('DELETE', getIntegration(props?.registryHandler), securedMethodOptions('DELETE', {
            'method.request.path.id': true,
        }));
        // /v1/capabilities/{id}/versions
        const capabilityVersions = capabilityById.addResource('versions');
        // GET /v1/capabilities/{id}/versions — List versions (Requirement 3.x)
        capabilityVersions.addMethod('GET', getIntegration(props?.registryHandler), securedMethodOptions('GET', {
            'method.request.path.id': true,
        }));
        // POST /v1/capabilities/{id}/versions — Publish new version (Requirement 3.1)
        capabilityVersions.addMethod('POST', getIntegration(props?.registryHandler), securedMethodOptions('POST', {
            'method.request.path.id': true,
        }));
        // /v1/capabilities/{id}/versions/{v}
        const capabilityVersionByNumber = capabilityVersions.addResource('{v}');
        // PATCH /v1/capabilities/{id}/versions/{v} — Update version status (Requirement 3.8)
        capabilityVersionByNumber.addMethod('PATCH', getIntegration(props?.registryHandler), securedMethodOptions('PATCH', {
            'method.request.path.id': true,
            'method.request.path.v': true,
        }));
        // ------ Generation API: /v1/generate ------
        const generate = v1.addResource('generate');
        // POST /v1/generate — Start generation pipeline (Requirement 4.x, 5.x)
        generate.addMethod('POST', getIntegration(props?.registryHandler), securedMethodOptions('POST'));
        // /v1/generate/{execution_id}
        const generateByExecutionId = generate.addResource('{execution_id}');
        // GET /v1/generate/{execution_id} — Get generation status
        generateByExecutionId.addMethod('GET', getIntegration(props?.registryHandler), securedMethodOptions('GET', {
            'method.request.path.execution_id': true,
        }));
        // ------ Invocation API: /v1/invoke/{capability_id} ------
        const invoke = v1.addResource('invoke');
        const invokeByCapabilityId = invoke.addResource('{capability_id}');
        // POST /v1/invoke/{capability_id} — Invoke capability (Requirement 8.x)
        invokeByCapabilityId.addMethod('POST', getIntegration(props?.executionProxy), securedMethodOptions('POST', {
            'method.request.path.capability_id': true,
        }));
        // ------ Operations API ------
        const usage = v1.addResource('usage');
        // GET /v1/usage — Rate limit usage for caller (Requirement 13.5)
        usage.addMethod('GET', getIntegration(props?.registryHandler), securedMethodOptions('GET'));
        // ------ Permission Engine API: /v1/policies ------
        const policies = v1.addResource('policies');
        // POST /v1/policies — Create policy
        policies.addMethod('POST', getIntegration(props?.permissionsHandler), securedMethodOptions('POST'));
        // GET /v1/policies — List policies
        policies.addMethod('GET', getIntegration(props?.permissionsHandler), securedMethodOptions('GET', {
            'method.request.querystring.agentId': false,
            'method.request.querystring.page': false,
            'method.request.querystring.pageSize': false,
        }));
        // /v1/policies/{id}
        const policyById = policies.addResource('{id}');
        // GET /v1/policies/{id} — Get single policy
        policyById.addMethod('GET', getIntegration(props?.permissionsHandler), securedMethodOptions('GET', { 'method.request.path.id': true }));
        // PATCH /v1/policies/{id} — Update policy
        policyById.addMethod('PATCH', getIntegration(props?.permissionsHandler), securedMethodOptions('PATCH', { 'method.request.path.id': true }));
        // DELETE /v1/policies/{id} — Delete policy
        policyById.addMethod('DELETE', getIntegration(props?.permissionsHandler), securedMethodOptions('DELETE', { 'method.request.path.id': true }));
        // ------ Observability Dashboard API: /v1/dashboard ------
        const dashboard = v1.addResource('dashboard');
        const dashboardAgents = dashboard.addResource('agents');
        const dashboardAgentsById = dashboardAgents.addResource('{agentId}');
        const dashboardCapabilities = dashboard.addResource('capabilities');
        const dashboardCapabilitiesById = dashboardCapabilities.addResource('{id}');
        const dashboardCapabilitiesUsage = dashboardCapabilitiesById.addResource('usage');
        const dashboardBlocked = dashboard.addResource('blocked');
        // GET /v1/dashboard/agents — list active agents + tool call summary
        dashboardAgents.addMethod('GET', getIntegration(props?.observabilityHandler), securedMethodOptions('GET'));
        // GET /v1/dashboard/agents/{agentId} — agent timeline (tools used, decisions, failures)
        dashboardAgentsById.addMethod('GET', getIntegration(props?.observabilityHandler), securedMethodOptions('GET', {
            'method.request.path.agentId': true,
            'method.request.querystring.page': false,
            'method.request.querystring.pageSize': false,
        }));
        // GET /v1/dashboard/capabilities/{id}/usage — usage + reliability for a capability
        dashboardCapabilitiesUsage.addMethod('GET', getIntegration(props?.observabilityHandler), securedMethodOptions('GET', {
            'method.request.path.id': true,
        }));
        // GET /v1/dashboard/blocked — list of blocked/denied tool calls
        dashboardBlocked.addMethod('GET', getIntegration(props?.observabilityHandler), securedMethodOptions('GET', {
            'method.request.querystring.page': false,
            'method.request.querystring.pageSize': false,
        }));
        // ------ Testing API: /v1/test ------
        const test = v1.addResource('test');
        const testCapability = test.addResource('capability');
        const testCapabilityById = testCapability.addResource('{id}');
        const testCapabilityByIdReport = testCapabilityById.addResource('report');
        const testMcp = test.addResource('mcp');
        const testMcpById = testMcp.addResource('{id}');
        // POST /v1/test/capability/{id} — run a test invocation with sample input and validate response against output schema
        testCapabilityById.addMethod('POST', getIntegration(props?.testingHandler), securedMethodOptions('POST', {
            'method.request.path.id': true,
        }));
        // POST /v1/test/mcp/{id} — validate MCP server schema compliance for a capability
        testMcpById.addMethod('POST', getIntegration(props?.testingHandler), securedMethodOptions('POST', {
            'method.request.path.id': true,
        }));
        // GET /v1/test/capability/{id}/report — get last test run report
        testCapabilityByIdReport.addMethod('GET', getIntegration(props?.testingHandler), securedMethodOptions('GET', {
            'method.request.path.id': true,
        }));
        // POST /v1/register — Public developer self-registration (NO API key required).
        // Returns a provider identity + provider API key so any developer can onboard.
        const register = v1.addResource('register');
        register.addMethod('POST', getIntegration(props?.registryHandler), {
            apiKeyRequired: false,
            methodResponses: [
                {
                    statusCode: '201',
                    responseParameters: {
                        'method.response.header.Access-Control-Allow-Origin': true,
                    },
                },
                { statusCode: '400' },
                { statusCode: '500' },
            ],
        });
        // GET /v1/health — Health check (NO API key required per spec)
        const health = v1.addResource('health');
        health.addMethod('GET', getIntegration(props?.registryHandler), {
            // Health check is public — no API key required
            apiKeyRequired: false,
            methodResponses: [
                {
                    statusCode: '200',
                    responseParameters: {
                        'method.response.header.Access-Control-Allow-Origin': true,
                    },
                },
                { statusCode: '503' },
            ],
        });
        // -------------------------------------------------------------------------
        // API Keys
        // Requirements: 9.1, 9.6 — unique API key of at least 32 characters
        // -------------------------------------------------------------------------
        const invocationApiKey = new apigateway.ApiKey(this, 'InvocationApiKey', {
            apiKeyName: 'capabilityos-invocation-key',
            description: 'API key for capability invocation and registry access (invocation-plan)',
            enabled: true,
        });
        const generationApiKey = new apigateway.ApiKey(this, 'GenerationApiKey', {
            apiKeyName: 'capabilityos-generation-key',
            description: 'API key for generation pipeline access (generation-plan)',
            enabled: true,
        });
        // -------------------------------------------------------------------------
        // Usage Plans
        //
        // invocation-plan: 1000 req/s sustained, burst 200
        //   Applies to: /v1/capabilities/*, /v1/invoke/*
        //
        // generation-plan: 10 req/min = ~0.167 req/s, burst 1
        //   Applies to: /v1/generate
        //
        // Requirements: 10.2, 13.1, 13.2, 13.4
        // -------------------------------------------------------------------------
        const invocationPlan = new apigateway.UsagePlan(this, 'InvocationUsagePlan', {
            name: 'invocation-plan',
            description: '1000 req/s sustained, burst 200 — for invocation and registry endpoints',
            throttle: {
                rateLimit: 1000, // requests per second
                burstLimit: 200,
            },
            apiStages: [
                {
                    api,
                    stage: api.deploymentStage,
                    throttle: [
                        // Per-method throttling for /v1/capabilities (POST)
                        {
                            method: capabilities.node.findChild('POST'),
                            throttle: { rateLimit: 1000, burstLimit: 200 },
                        },
                        // Per-method throttling for /v1/capabilities (GET)
                        {
                            method: capabilities.node.findChild('GET'),
                            throttle: { rateLimit: 1000, burstLimit: 200 },
                        },
                        // Per-method throttling for /v1/invoke/{capability_id} (POST)
                        {
                            method: invokeByCapabilityId.node.findChild('POST'),
                            throttle: { rateLimit: 1000, burstLimit: 200 },
                        },
                    ],
                },
            ],
        });
        invocationPlan.addApiKey(invocationApiKey);
        const generationPlan = new apigateway.UsagePlan(this, 'GenerationUsagePlan', {
            name: 'generation-plan',
            description: '10 req/min (burst 1) — for generation pipeline endpoint',
            throttle: {
                // 10 requests per 60 seconds = 0.1667 req/s
                rateLimit: 10 / 60,
                burstLimit: 1,
            },
            apiStages: [
                {
                    api,
                    stage: api.deploymentStage,
                    throttle: [
                        // Per-method throttling for POST /v1/generate
                        {
                            method: generate.node.findChild('POST'),
                            throttle: { rateLimit: 10 / 60, burstLimit: 1 },
                        },
                    ],
                },
            ],
        });
        generationPlan.addApiKey(generationApiKey);
        // -------------------------------------------------------------------------
        // Outputs
        // -------------------------------------------------------------------------
        this.apiId = api.restApiId;
        this.apiUrl = api.url;
        this.invocationApiKeyId = invocationApiKey.keyId;
        this.generationApiKeyId = generationApiKey.keyId;
        new CfnOutput(this, 'ApiId', {
            value: api.restApiId,
            description: 'CapabilityOS REST API ID',
            exportName: 'CapabilityOS-ApiId',
        });
        new CfnOutput(this, 'ApiUrl', {
            value: api.url,
            description: 'CapabilityOS REST API invoke URL',
            exportName: 'CapabilityOS-ApiUrl',
        });
        new CfnOutput(this, 'InvocationApiKeyId', {
            value: invocationApiKey.keyId,
            description: 'API key ID for the invocation usage plan',
            exportName: 'CapabilityOS-InvocationApiKeyId',
        });
        new CfnOutput(this, 'GenerationApiKeyId', {
            value: generationApiKey.keyId,
            description: 'API key ID for the generation usage plan',
            exportName: 'CapabilityOS-GenerationApiKeyId',
        });
    }
}
//# sourceMappingURL=api-stack.js.map