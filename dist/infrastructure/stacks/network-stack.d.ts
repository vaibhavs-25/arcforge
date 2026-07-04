import { Stack, StackProps } from 'aws-cdk-lib';
import { Vpc, SecurityGroup } from 'aws-cdk-lib/aws-ec2';
import { Construct } from 'constructs';
/**
 * NetworkStack provisions:
 *  - VPC with public, private-with-egress (Lambda), and private-isolated (RDS) subnets across 2 AZs
 *  - Security groups: lambdaSg → rdsSg on port 5432
 *  - RDS PostgreSQL 15, Multi-AZ, 7-day automated backups, deletion protection
 *  - Secrets Manager secret for DB credentials
 *
 * Requirements: 10.1
 */
export declare class NetworkStack extends Stack {
    /** Security group attached to Lambda functions */
    readonly lambdaSg: SecurityGroup;
    /** Security group attached to the RDS instance */
    readonly rdsSg: SecurityGroup;
    /** The VPC used by all CapabilityOS resources */
    readonly vpc: Vpc;
    /** ARN of the Secrets Manager secret containing DB credentials */
    readonly dbSecretArn: string;
    /** RDS endpoint address */
    readonly dbEndpoint: string;
    /** RDS port */
    readonly dbPort: number;
    constructor(scope: Construct, id: string, props?: StackProps);
}
//# sourceMappingURL=network-stack.d.ts.map