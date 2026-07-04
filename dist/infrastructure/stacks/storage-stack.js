import { Stack, RemovalPolicy, CfnOutput, Duration, } from 'aws-cdk-lib';
import * as s3 from 'aws-cdk-lib/aws-s3';
import * as ec2 from 'aws-cdk-lib/aws-ec2';
import * as opensearch from 'aws-cdk-lib/aws-opensearchservice';
import * as events from 'aws-cdk-lib/aws-events';
import * as sns from 'aws-cdk-lib/aws-sns';
import * as iam from 'aws-cdk-lib/aws-iam';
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
    /** The OpenSearch domain used for capability search */
    openSearchDomain;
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
        // -------------------------------------------------------------------------
        // OpenSearch Domain — capability metadata indexing and kNN semantic search
        // Requirement 10.5: Amazon OpenSearch Service for indexing and semantic search
        // -------------------------------------------------------------------------
        this.openSearchDomain = new opensearch.Domain(this, 'CapabilitySearchDomain', {
            domainName: 'capability-os-search',
            // OpenSearch 2.11 with kNN plugin support
            version: opensearch.EngineVersion.OPENSEARCH_2_11,
            // Single data node for MVP (t3.medium.search)
            capacity: {
                dataNodes: 1,
                dataNodeInstanceType: 't3.medium.search',
                // No dedicated master for MVP single-node setup
                masterNodes: 0,
            },
            // EBS storage: 20 GB gp3
            ebs: {
                enabled: true,
                volumeSize: 20,
                volumeType: ec2.EbsDeviceVolumeType.GP3,
            },
            // Encryption at rest enabled
            encryptionAtRest: {
                enabled: true,
            },
            // Node-to-node encryption enabled
            nodeToNodeEncryption: true,
            // Enforce HTTPS
            enforceHttps: true,
            // Fine-grained access control disabled; using resource-based (domain) policy
            fineGrainedAccessControl: {
                masterUserName: undefined,
            },
            // Advanced security options disabled — rely on resource-based IAM policy
            // (no Cognito, no master user required for MVP)
            // Automated snapshots at 0:00 UTC
            automatedSnapshotStartHour: 0,
            // Retain domain on stack deletion
            removalPolicy: RemovalPolicy.RETAIN,
        });
        // Attach a resource-based access policy that grants the AWS account root
        // full access. Lambda execution roles will be granted specific permissions
        // via IAM in the compute stack.
        this.openSearchDomain.addAccessPolicies(new iam.PolicyStatement({
            sid: 'AllowAccountRootFullAccess',
            effect: iam.Effect.ALLOW,
            principals: [new iam.AccountRootPrincipal()],
            actions: ['es:*'],
            resources: [`${this.openSearchDomain.domainArn}/*`],
        }));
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
        // OpenSearch exports
        new CfnOutput(this, 'OpenSearchEndpoint', {
            exportName: 'openSearchEndpoint',
            value: this.openSearchDomain.domainEndpoint,
            description: 'Endpoint URL of the OpenSearch domain',
        });
        new CfnOutput(this, 'OpenSearchDomainArn', {
            exportName: 'openSearchDomainArn',
            value: this.openSearchDomain.domainArn,
            description: 'ARN of the OpenSearch domain',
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