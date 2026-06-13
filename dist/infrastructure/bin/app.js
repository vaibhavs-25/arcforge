#!/usr/bin/env node
import 'aws-cdk-lib';
import { App } from 'aws-cdk-lib';
import { NetworkStack } from '../stacks/network-stack.js';
import { StorageStack } from '../stacks/storage-stack.js';
import { ApiStack } from '../stacks/api-stack.js';
import { ComputeStack } from '../stacks/compute-stack.js';
const app = new App();
// Target environment — reads from CDK CLI context or environment variables.
// For local synth without credentials, these are left undefined (CDK will use
// the account/region from the resolved CDK context or default to env-agnostic stacks).
const env = {
    account: process.env['CDK_DEFAULT_ACCOUNT'] ?? '804501986819',
    region: process.env['CDK_DEFAULT_REGION'] ?? 'us-east-1',
};
// Task 1.2 – Networking and RDS PostgreSQL (Requirement 10.1)
const networkStack = new NetworkStack(app, 'CapabilityOS-Network', { env });
// Task 1.3 – S3, OpenSearch, EventBridge, SNS (Requirements 10.4, 10.5, 15.1)
const storageStack = new StorageStack(app, 'CapabilityOS-Storage', { env });
// Task 1.5 – Lambda functions and Step Functions generation pipeline (Requirements 10.3, 12.4)
const computeStack = new ComputeStack(app, 'CapabilityOS-Compute', {
    env,
    vpc: networkStack.vpc,
    lambdaSg: networkStack.lambdaSg,
    specsBucket: storageStack.specsBucket,
    openSearchDomain: storageStack.openSearchDomain,
    eventBus: storageStack.eventBus,
    alarmTopic: storageStack.alarmTopic,
    dbSecretArn: networkStack.dbSecretArn,
});
// Task 1.4 – API Gateway with auth and rate limiting (Requirements 10.2, 13.1, 13.2, 13.4, 14.1)
new ApiStack(app, 'CapabilityOS-Api', {
    env,
    registryHandler: computeStack.registryHandler,
    executionProxy: computeStack.executionProxy,
    permissionsHandler: computeStack.permissionsHandler,
    observabilityHandler: computeStack.observabilityHandler,
    testingHandler: computeStack.testingHandler,
});
app.synth();
//# sourceMappingURL=app.js.map