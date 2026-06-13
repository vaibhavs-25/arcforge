import { Stack, StackProps } from 'aws-cdk-lib';
import * as s3 from 'aws-cdk-lib/aws-s3';
import * as opensearch from 'aws-cdk-lib/aws-opensearchservice';
import * as events from 'aws-cdk-lib/aws-events';
import * as sns from 'aws-cdk-lib/aws-sns';
import { Construct } from 'constructs';
/**
 * CapabilityOS Storage Stack
 *
 * Provisions:
 *  - S3 bucket for OpenAPI specs and generation artifacts (AES-256 SSE, versioning)
 *  - OpenSearch domain for capability metadata indexing and semantic (kNN) search
 *  - EventBridge custom event bus for capability lifecycle events
 *  - SNS topic for CloudWatch alarm notifications
 *
 * Requirements: 10.4, 10.5, 15.1
 */
export declare class StorageStack extends Stack {
    /** The S3 bucket used to store OpenAPI specs and generation artifacts */
    readonly specsBucket: s3.Bucket;
    /** The OpenSearch domain used for capability search */
    readonly openSearchDomain: opensearch.Domain;
    /** The EventBridge custom event bus for capability lifecycle events */
    readonly eventBus: events.EventBus;
    /** The SNS topic for alarm notifications */
    readonly alarmTopic: sns.Topic;
    constructor(scope: Construct, id: string, props?: StackProps);
}
//# sourceMappingURL=storage-stack.d.ts.map