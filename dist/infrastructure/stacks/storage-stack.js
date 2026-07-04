import { Stack, RemovalPolicy, CfnOutput, Duration, } from 'aws-cdk-lib';
import * as s3 from 'aws-cdk-lib/aws-s3';
import * as events from 'aws-cdk-lib/aws-events';
import * as sns from 'aws-cdk-lib/aws-sns';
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
export class StorageStack extends Stack {
    /** The S3 bucket used to store OpenAPI specs and generation artifacts */
    specsBucket;
    /** The EventBridge custom event bus for capability lifecycle events */
    eventBus;
    /** The SNS topic for alarm notifications */
    alarmTopic;
    constructor(scope, id, props) {
        super(scope, id, props);
        // -------------------------------------------------------------------------
        // S3 Bucket — specs and generation artifacts
        // Requirement 10.4: server-side encryption (AES-256) and bucket versioning
        // -------------------------------------------------------------------------
        this.specsBucket = new s3.Bucket(this, 'SpecsArtifactsBucket', {
            bucketName: `capability-os-specs-artifacts-${this.account}-${this.region}`,
            // AES-256 S3-managed server-side encryption
            encryption: s3.BucketEncryption.S3_MANAGED,
            // Bucket versioning enabled
            versioned: true,
            // Block all public access (internal use only)
            blockPublicAccess: s3.BlockPublicAccess.BLOCK_ALL,
            publicReadAccess: false,
            // Enforce HTTPS-only access
            enforceSSL: true,
            // Retain bucket on stack deletion to prevent accidental data loss in production
            removalPolicy: RemovalPolicy.RETAIN,
            // Automatically clean up incomplete multipart uploads after 7 days
            lifecycleRules: [
                {
                    id: 'abort-incomplete-multipart-uploads',
                    abortIncompleteMultipartUploadAfter: Duration.days(7),
                    enabled: true,
                },
            ],
        });
        // NOTE: The OpenSearch domain was removed to cut cost. Capability search
        // falls back to PostgreSQL (see registry/handler.ts handleSearch), which is
        // sufficient at this stage. Re-introduce a domain here when semantic/kNN
        // ranking is needed at scale.
        // -------------------------------------------------------------------------
        // EventBridge custom event bus — capability lifecycle events
        // Requirement 15.1: publish events for each capability lifecycle transition
        // -------------------------------------------------------------------------
        this.eventBus = new events.EventBus(this, 'CapabilityEventBus', {
            eventBusName: 'capability-os-events',
        });
        // -------------------------------------------------------------------------
        // SNS Topic — CloudWatch alarm notifications
        // Requirement 12.3: emit alarm to SNS topic when ≥5 5xx errors in 1 minute
        // -------------------------------------------------------------------------
        this.alarmTopic = new sns.Topic(this, 'AlarmTopic', {
            topicName: 'capability-os-alarms',
            displayName: 'CapabilityOS Alarm Notifications',
        });
        // -------------------------------------------------------------------------
        // Stack Outputs / Exports
        // -------------------------------------------------------------------------
        // S3 exports
        new CfnOutput(this, 'SpecBucketName', {
            exportName: 'specBucketName',
            value: this.specsBucket.bucketName,
            description: 'Name of the S3 bucket for OpenAPI specs and generation artifacts',
        });
        new CfnOutput(this, 'SpecBucketArn', {
            exportName: 'specBucketArn',
            value: this.specsBucket.bucketArn,
            description: 'ARN of the S3 bucket for OpenAPI specs and generation artifacts',
        });
        // EventBridge exports
        new CfnOutput(this, 'EventBusName', {
            exportName: 'eventBusName',
            value: this.eventBus.eventBusName,
            description: 'Name of the EventBridge custom event bus',
        });
        new CfnOutput(this, 'EventBusArn', {
            exportName: 'eventBusArn',
            value: this.eventBus.eventBusArn,
            description: 'ARN of the EventBridge custom event bus',
        });
        // SNS exports
        new CfnOutput(this, 'AlarmTopicArn', {
            exportName: 'alarmTopicArn',
            value: this.alarmTopic.topicArn,
            description: 'ARN of the SNS topic for CloudWatch alarm notifications',
        });
    }
}
//# sourceMappingURL=storage-stack.js.map