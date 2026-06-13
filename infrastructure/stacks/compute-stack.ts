import { Stack, StackProps, CfnOutput, Duration } from 'aws-cdk-lib';
import { Construct } from 'constructs';
import * as lambda from 'aws-cdk-lib/aws-lambda';
import { NodejsFunction } from 'aws-cdk-lib/aws-lambda-nodejs';
import * as iam from 'aws-cdk-lib/aws-iam';
import * as sfn from 'aws-cdk-lib/aws-stepfunctions';
import * as tasks from 'aws-cdk-lib/aws-stepfunctions-tasks';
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
export class ComputeStack extends Stack {
  /** ARN of the registry-handler Lambda */
  public readonly registryHandlerArn: string;

  /** ARN of the execution-proxy Lambda */
  public readonly executionProxyArn: string;

  /** ARN of the generation-pipeline Step Functions state machine */
  public readonly generationStateMachineArn: string;

  /** The registry-handler Lambda function object */
  public readonly registryHandler: lambda.IFunction;

  /** The execution-proxy Lambda function object */
  public readonly executionProxy: lambda.IFunction;

  /** The permissions-handler Lambda function object (Module 5: Permission Engine) */
  public readonly permissionsHandler: lambda.IFunction;

  /** The observability-handler Lambda function object (Module 7: Observability) */
  public readonly observabilityHandler: lambda.IFunction;

  /** The testing-handler Lambda function object (Module 8: Testing) */
  public readonly testingHandler: lambda.IFunction;

  constructor(scope: Construct, id: string, props: ComputeStackProps) {
    super(scope, id, props);

    const {
      vpc,
      lambdaSg,
      specsBucket,
      openSearchDomain,
      eventBus,
      alarmTopic: _alarmTopic, // reserved for future CloudWatch alarm wiring
      dbSecretArn,
    } = props;

    // ── VPC subnet selection: PRIVATE_WITH_EGRESS for all Lambdas ──────────────
    const privateSubnets: ec2.SubnetSelection = {
      subnetType: ec2.SubnetType.PRIVATE_WITH_EGRESS,
    };

    // ── Shared Lambda configuration ────────────────────────────────────────────
    const sharedLambdaProps: Partial<lambda.FunctionProps> = {
      runtime: lambda.Runtime.NODEJS_22_X,
      timeout: Duration.seconds(300),
      tracing: lambda.Tracing.ACTIVE, // X-Ray (Requirement 12.4)
      vpc,
      vpcSubnets: privateSubnets,
      securityGroups: [lambdaSg],
      environment: {
        DB_SECRET_ARN: dbSecretArn,
        OPENSEARCH_ENDPOINT: openSearchDomain.domainEndpoint,
        SPEC_BUCKET_NAME: specsBucket.bucketName,
        EVENTBRIDGE_BUS_ARN: eventBus.eventBusArn,
        LOG_LEVEL: 'INFO',
        NODE_OPTIONS: '--enable-source-maps',
      },
    };

    // ── Helper: create a Lambda function using NodejsFunction ─────────────────
    const makeFn = (
      id: string,
      functionName: string,
      assetPath: string,
      handler: string,
      overrides?: any,
    ): lambda.Function => {
      const [fileName, exportName] = handler.split('.');
      const entry = `${assetPath}/${fileName}.ts`;
      return new NodejsFunction(this, id, {
        ...sharedLambdaProps,
        functionName,
        entry,
        handler: exportName,
        bundling: {
          minify: false,
          sourceMap: true,
          externalModules: ['@aws-sdk/*'],
        },
        ...overrides,
      });
    };

    // ── Helper: grant secretsmanager:GetSecretValue on the DB secret ───────────
    const grantDbSecret = (fn: lambda.Function): void => {
      fn.addToRolePolicy(
        new iam.PolicyStatement({
          sid: 'AllowDbSecretRead',
          effect: iam.Effect.ALLOW,
          actions: ['secretsmanager:GetSecretValue'],
          resources: [dbSecretArn],
        }),
      );
    };

    // ── Helper: grant read/write access to the OpenSearch domain ──────────────
    const grantOpenSearch = (fn: lambda.Function): void => {
      fn.addToRolePolicy(
        new iam.PolicyStatement({
          sid: 'AllowOpenSearchHttp',
          effect: iam.Effect.ALLOW,
          actions: ['es:ESHttpPost', 'es:ESHttpGet', 'es:ESHttpPut'],
          resources: [`${openSearchDomain.domainArn}/*`],
        }),
      );
    };

    // ── Helper: grant S3 object access on the specs bucket ────────────────────
    const grantSpecsBucket = (fn: lambda.Function): void => {
      fn.addToRolePolicy(
        new iam.PolicyStatement({
          sid: 'AllowSpecsBucketAccess',
          effect: iam.Effect.ALLOW,
          actions: ['s3:PutObject', 's3:GetObject', 's3:DeleteObject'],
          resources: [`${specsBucket.bucketArn}/*`],
        }),
      );
    };

    // ── Helper: grant events:PutEvents on the EventBus ────────────────────────
    const grantEventBus = (fn: lambda.Function): void => {
      fn.addToRolePolicy(
        new iam.PolicyStatement({
          sid: 'AllowEventBusPutEvents',
          effect: iam.Effect.ALLOW,
          actions: ['events:PutEvents'],
          resources: [eventBus.eventBusArn],
        }),
      );
    };

    // =========================================================================
    // Lambda Functions
    // =========================================================================

    // ── 1. registry-handler ───────────────────────────────────────────────────
    // Handles all /v1/capabilities routes
    const registryHandler = makeFn(
      'RegistryHandlerFn',
      'registry-handler',
      'src/registry',
      'handler.handler',
    );
    grantDbSecret(registryHandler);
    grantOpenSearch(registryHandler);
    grantEventBus(registryHandler);

    // ── 2. spec-validator — Generation Step 1 ─────────────────────────────────
    const specValidator = makeFn(
      'SpecValidatorFn',
      'spec-validator',
      'src/generation',
      'validator.handler',
    );
    grantDbSecret(specValidator);
    grantSpecsBucket(specValidator);

    // ── 3. spec-parser — Generation Step 2 ───────────────────────────────────
    const specParser = makeFn(
      'SpecParserFn',
      'spec-parser',
      'src/generation',
      'parser.handler',
    );
    grantDbSecret(specParser);
    grantSpecsBucket(specParser);

    // ── 4. mcp-generator — Generation Step 3 ─────────────────────────────────
    const mcpGenerator = makeFn(
      'McpGeneratorFn',
      'mcp-generator',
      'src/generation',
      'mcpGenerator.handler',
    );
    grantDbSecret(mcpGenerator);
    grantSpecsBucket(mcpGenerator);

    // ── 5. capability-publisher — Generation Step 4 ───────────────────────────
    const capabilityPublisher = makeFn(
      'CapabilityPublisherFn',
      'capability-publisher',
      'src/generation',
      'publisher.handler',
    );
    grantDbSecret(capabilityPublisher);
    grantSpecsBucket(capabilityPublisher);
    grantEventBus(capabilityPublisher);

    // ── 6. generation-cleanup — Failure path ──────────────────────────────────
    const generationCleanup = makeFn(
      'GenerationCleanupFn',
      'generation-cleanup',
      'src/generation',
      'cleanup.handler',
    );
    grantDbSecret(generationCleanup);
    grantSpecsBucket(generationCleanup);

    // ── 7. execution-proxy ────────────────────────────────────────────────────
    // Handles all /v1/invoke routes
    const executionProxy = makeFn(
      'ExecutionProxyFn',
      'execution-proxy',
      'src/execution',
      'handler.handler',
    );
    grantDbSecret(executionProxy);
    grantOpenSearch(executionProxy);

    // ── 8. permissions-handler (Module 5: Permission Engine) ──────────────────
    // Handles all /v1/policies routes
    const permissionsHandler = makeFn(
      'PermissionsHandlerFn',
      'permissions-handler',
      'src/permissions',
      'handler.handler',
    );
    grantDbSecret(permissionsHandler);
    grantEventBus(permissionsHandler);

    // ── 9. observability-handler (Module 7: Observability) ──────────────────
    const observabilityHandler = makeFn(
      'ObservabilityHandlerFn',
      'observability-handler',
      'src/observability',
      'handler.handler',
    );
    grantDbSecret(observabilityHandler);

    // ── 10. testing-handler (Module 8: Testing) ─────────────────────────────
    const testingHandler = makeFn(
      'TestingHandlerFn',
      'testing-handler',
      'src/testing',
      'handler.handler',
    );
    grantDbSecret(testingHandler);

    // =========================================================================
    // Step Functions — Generation Pipeline
    // Requirement 10.3: total pipeline timeout ≤ 600 s
    // =========================================================================

    // ── Failure handler (shared Catch target) ─────────────────────────────────
    const cleanupAndFail = new tasks.LambdaInvoke(this, 'CleanupAndFail', {
      lambdaFunction: generationCleanup,
      comment: 'Run cleanup on pipeline failure then transition to Fail state',
      retryOnServiceExceptions: false,
    });

    // Final Fail state
    const failState = new sfn.Fail(this, 'PipelineFailed', {
      comment: 'Generation pipeline failed — cleanup completed',
    });

    cleanupAndFail.next(failState);


    // ── Step 1: ValidateSpec ───────────────────────────────────────────────────
    const validateSpec = new tasks.LambdaInvoke(this, 'ValidateSpec', {
      lambdaFunction: specValidator,
      comment: 'Step 1 — Validate the submitted OpenAPI spec',
      taskTimeout: sfn.Timeout.duration(Duration.seconds(60)),
      retryOnServiceExceptions: false,
    });
    validateSpec.addCatch(cleanupAndFail, {
      errors: ['States.ALL'],
      resultPath: '$.error',
    });

    // ── Step 2: ParseSpec ─────────────────────────────────────────────────────
    const parseSpec = new tasks.LambdaInvoke(this, 'ParseSpec', {
      lambdaFunction: specParser,
      comment: 'Step 2 — Parse and extract capability metadata from the spec',
      taskTimeout: sfn.Timeout.duration(Duration.seconds(60)),
      retryOnServiceExceptions: false,
    });
    parseSpec.addCatch(cleanupAndFail, {
      errors: ['States.ALL'],
      resultPath: '$.error',
    });

    // ── Step 3: GenerateMcp ───────────────────────────────────────────────────
    const generateMcp = new tasks.LambdaInvoke(this, 'GenerateMcp', {
      lambdaFunction: mcpGenerator,
      comment: 'Step 3 — Generate MCP wrapper from parsed spec',
      taskTimeout: sfn.Timeout.duration(Duration.seconds(120)),
      retryOnServiceExceptions: false,
    });
    generateMcp.addCatch(cleanupAndFail, {
      errors: ['States.ALL'],
      resultPath: '$.error',
    });

    // ── Step 4: PublishCapabilities ───────────────────────────────────────────
    const publishCapabilities = new tasks.LambdaInvoke(this, 'PublishCapabilities', {
      lambdaFunction: capabilityPublisher,
      comment: 'Step 4 — Publish generated capability to registry and EventBridge',
      taskTimeout: sfn.Timeout.duration(Duration.seconds(60)),
      retryOnServiceExceptions: false,
    });
    publishCapabilities.addCatch(cleanupAndFail, {
      errors: ['States.ALL'],
      resultPath: '$.error',
    });

    // ── Pipeline chain ─────────────────────────────────────────────────────────
    const definition = validateSpec
      .next(parseSpec)
      .next(generateMcp)
      .next(publishCapabilities);

    // ── State machine ─────────────────────────────────────────────────────────
    // Requirement 10.3: total timeout = 600 s; X-Ray tracing on (Requirement 12.4)
    const stateMachine = new sfn.StateMachine(this, 'GenerationPipeline', {
      stateMachineName: 'generation-pipeline',
      definitionBody: sfn.DefinitionBody.fromChainable(definition),
      stateMachineType: sfn.StateMachineType.STANDARD,
      timeout: Duration.seconds(600),
      tracingEnabled: true, // X-Ray (Requirement 12.4)
      comment:
        'CapabilityOS generation pipeline: validate → parse → generate MCP → publish. ' +
        'Any step failure routes to cleanup then Fail.',
    });

    // Grant registryHandler permission to start and read Step Functions execution (Task 13.2)
    registryHandler.addEnvironment('STATE_MACHINE_ARN', stateMachine.stateMachineArn);
    stateMachine.grantStartExecution(registryHandler);
    stateMachine.grantRead(registryHandler);

     // =========================================================================
    // Assign public properties
    // =========================================================================
    this.registryHandlerArn = registryHandler.functionArn;
    this.executionProxyArn = executionProxy.functionArn;
    this.generationStateMachineArn = stateMachine.stateMachineArn;
    this.registryHandler = registryHandler;
    this.executionProxy = executionProxy;
    this.permissionsHandler = permissionsHandler;
    this.observabilityHandler = observabilityHandler;
    this.testingHandler = testingHandler;

    // =========================================================================
    // CloudFormation Outputs / Exports
    // =========================================================================
    new CfnOutput(this, 'RegistryHandlerArn', {
      value: registryHandler.functionArn,
      exportName: 'CapabilityOS-RegistryHandlerArn',
      description: 'ARN of the registry-handler Lambda function',
    });

    new CfnOutput(this, 'ExecutionProxyArn', {
      value: executionProxy.functionArn,
      exportName: 'CapabilityOS-ExecutionProxyArn',
      description: 'ARN of the execution-proxy Lambda function',
    });

    new CfnOutput(this, 'GenerationStateMachineArn', {
      value: stateMachine.stateMachineArn,
      exportName: 'CapabilityOS-GenerationStateMachineArn',
      description: 'ARN of the generation-pipeline Step Functions state machine',
    });
  }
}
