import { Stack, StackProps } from 'aws-cdk-lib';
import { Construct } from 'constructs';
import * as lambda from 'aws-cdk-lib/aws-lambda';
import * as ec2 from 'aws-cdk-lib/aws-ec2';
import * as s3 from 'aws-cdk-lib/aws-s3';
import * as opensearch from 'aws-cdk-lib/aws-opensearchservice';
import * as events from 'aws-cdk-lib/aws-events';
import * as sns from 'aws-cdk-lib/aws-sns';
/**
 * Props for ComputeStack — all resources come from NetworkStack and StorageStack.
 */
export interface ComputeStackProps extends StackProps {
    vpc: ec2.Vpc;
    lambdaSg: ec2.SecurityGroup;
    specsBucket: s3.Bucket;
    openSearchDomain: opensearch.Domain;
    eventBus: events.EventBus;
    alarmTopic: sns.Topic;
    dbSecretArn: string;
}
/**
 * CapabilityOS Compute Stack
 *
 * Provisions:
 *  - Lambda functions for registry, generation pipeline steps, and execution proxy
 *    (Node.js 22, 300 s timeout, reserved concurrency 50, X-Ray active tracing,
 *     VPC-placed in PRIVATE_WITH_EGRESS subnets)
 *  - Step Functions STANDARD state machine implementing the five-step generation pipeline
 *    with a catch-all failure path (X-Ray tracing enabled, 600 s total timeout)
 *
 * Requirements: 10.3, 12.4
 */
export declare class ComputeStack extends Stack {
    /** ARN of the registry-handler Lambda */
    readonly registryHandlerArn: string;
    /** ARN of the execution-proxy Lambda */
    readonly executionProxyArn: string;
    /** ARN of the generation-pipeline Step Functions state machine */
    readonly generationStateMachineArn: string;
    /** The registry-handler Lambda function object */
    readonly registryHandler: lambda.IFunction;
    /** The execution-proxy Lambda function object */
    readonly executionProxy: lambda.IFunction;
    /** The permissions-handler Lambda function object (Module 5: Permission Engine) */
    readonly permissionsHandler: lambda.IFunction;
    /** The observability-handler Lambda function object (Module 7: Observability) */
    readonly observabilityHandler: lambda.IFunction;
    /** The testing-handler Lambda function object (Module 8: Testing) */
    readonly testingHandler: lambda.IFunction;
    constructor(scope: Construct, id: string, props: ComputeStackProps);
}
//# sourceMappingURL=compute-stack.d.ts.map