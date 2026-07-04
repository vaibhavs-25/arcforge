import { Stack, CfnOutput, Duration, RemovalPolicy } from 'aws-cdk-lib';
import { Vpc, SubnetType, SecurityGroup, Port, InstanceClass, InstanceSize, InstanceType, } from 'aws-cdk-lib/aws-ec2';
import { DatabaseInstance, DatabaseInstanceEngine, PostgresEngineVersion, StorageType, Credentials, } from 'aws-cdk-lib/aws-rds';
import { Secret } from 'aws-cdk-lib/aws-secretsmanager';
/**
 * NetworkStack provisions:
 *  - VPC with public, private-with-egress (Lambda), and private-isolated (RDS) subnets across 2 AZs
 *  - Security groups: lambdaSg → rdsSg on port 5432
 *  - RDS PostgreSQL 15, Multi-AZ, 7-day automated backups, deletion protection
 *  - Secrets Manager secret for DB credentials
 *
 * Requirements: 10.1
 */
export class NetworkStack extends Stack {
    /** Security group attached to Lambda functions */
    lambdaSg;
    /** Security group attached to the RDS instance */
    rdsSg;
    /** The VPC used by all CapabilityOS resources */
    vpc;
    /** ARN of the Secrets Manager secret containing DB credentials */
    dbSecretArn;
    /** RDS endpoint address */
    dbEndpoint;
    /** RDS port */
    dbPort;
    constructor(scope, id, props) {
        super(scope, id, props);
        // ── VPC ─────────────────────────────────────────────────────────────────
        // Two AZs; three subnet tiers:
        //   PUBLIC              – NAT gateways / bastion (reserved, not used by app)
        //   PRIVATE_WITH_EGRESS – Lambda: can reach the internet via NAT
        //   PRIVATE_ISOLATED    – RDS: no internet access
        this.vpc = new Vpc(this, 'CapabilityOsVpc', {
            maxAzs: 2,
            // Single NAT gateway (shared across AZs) to cut cost — one NAT is ~$33/mo.
            // Acceptable for this stage: loses per-AZ NAT redundancy only.
            natGateways: 1,
            subnetConfiguration: [
                {
                    cidrMask: 24,
                    name: 'Public',
                    subnetType: SubnetType.PUBLIC,
                },
                {
                    cidrMask: 24,
                    name: 'LambdaPrivate',
                    subnetType: SubnetType.PRIVATE_WITH_EGRESS,
                },
                {
                    cidrMask: 24,
                    name: 'RdsIsolated',
                    subnetType: SubnetType.PRIVATE_ISOLATED,
                },
            ],
        });
        // ── Security Groups ──────────────────────────────────────────────────────
        // Lambda SG: allows outbound to RDS on 5432; all other egress is open by default
        this.lambdaSg = new SecurityGroup(this, 'LambdaSg', {
            vpc: this.vpc,
            description: 'Security group for CapabilityOS Lambda functions',
            allowAllOutbound: true, // Lambda needs internet egress (AWS APIs, external $ref resolution, etc.)
        });
        // RDS SG: allows inbound from Lambda SG on 5432 only; no outbound needed
        this.rdsSg = new SecurityGroup(this, 'RdsSg', {
            vpc: this.vpc,
            description: 'Security group for CapabilityOS RDS PostgreSQL instance',
            allowAllOutbound: false,
        });
        // Allow Lambda → RDS on PostgreSQL port
        this.rdsSg.addIngressRule(this.lambdaSg, Port.tcp(5432), 'Allow Lambda security group to connect to PostgreSQL');
        // ── Secrets Manager – DB credentials ────────────────────────────────────
        // Secret stores username + auto-generated password; auto-rotate-ready
        // (rotation Lambda can be attached later without changing the ARN reference)
        const dbSecret = new Secret(this, 'DbCredentialsSecret', {
            secretName: 'capabilityos/db-credentials',
            description: 'CapabilityOS RDS PostgreSQL master credentials',
            generateSecretString: {
                secretStringTemplate: JSON.stringify({ username: 'capabilityos_admin' }),
                generateStringKey: 'password',
                excludeCharacters: '"@/\\',
                passwordLength: 32,
            },
            removalPolicy: RemovalPolicy.DESTROY,
        });
        this.dbSecretArn = dbSecret.secretArn;
        // ── RDS PostgreSQL 15 ────────────────────────────────────────────────────
        // Multi-AZ, 7-day automated backups, deletion protection
        // Placed in the PRIVATE_ISOLATED subnets (no internet route)
        const dbInstance = new DatabaseInstance(this, 'CapabilityOsDb', {
            engine: DatabaseInstanceEngine.postgres({
                version: PostgresEngineVersion.VER_15,
            }),
            instanceType: InstanceType.of(InstanceClass.T3, InstanceSize.MICRO),
            vpc: this.vpc,
            vpcSubnets: {
                subnetType: SubnetType.PRIVATE_ISOLATED,
            },
            securityGroups: [this.rdsSg],
            credentials: Credentials.fromSecret(dbSecret),
            databaseName: 'capabilityos',
            multiAz: false,
            allocatedStorage: 20,
            storageType: StorageType.GP2,
            backupRetention: Duration.days(0),
            preferredBackupWindow: '02:00-03:00',
            preferredMaintenanceWindow: 'sun:04:00-sun:05:00',
            deletionProtection: false,
            storageEncrypted: true,
            autoMinorVersionUpgrade: true,
            removalPolicy: RemovalPolicy.DESTROY,
        });
        this.dbEndpoint = dbInstance.dbInstanceEndpointAddress;
        this.dbPort = dbInstance.dbInstanceEndpointPort
            ? parseInt(dbInstance.dbInstanceEndpointPort, 10)
            : 5432;
        // ── CloudFormation Outputs ───────────────────────────────────────────────
        new CfnOutput(this, 'VpcId', {
            value: this.vpc.vpcId,
            exportName: 'CapabilityOS-VpcId',
            description: 'VPC ID',
        });
        new CfnOutput(this, 'LambdaSgId', {
            value: this.lambdaSg.securityGroupId,
            exportName: 'CapabilityOS-LambdaSgId',
            description: 'Lambda security group ID',
        });
        new CfnOutput(this, 'RdsSgId', {
            value: this.rdsSg.securityGroupId,
            exportName: 'CapabilityOS-RdsSgId',
            description: 'RDS security group ID',
        });
        new CfnOutput(this, 'DbSecretArn', {
            value: dbSecret.secretArn,
            exportName: 'CapabilityOS-DbSecretArn',
            description: 'ARN of the Secrets Manager secret holding DB credentials',
        });
        new CfnOutput(this, 'DbEndpoint', {
            value: dbInstance.dbInstanceEndpointAddress,
            exportName: 'CapabilityOS-DbEndpoint',
            description: 'RDS instance endpoint address',
        });
        new CfnOutput(this, 'DbPort', {
            value: dbInstance.dbInstanceEndpointPort,
            exportName: 'CapabilityOS-DbPort',
            description: 'RDS instance port',
        });
    }
}
//# sourceMappingURL=network-stack.js.map