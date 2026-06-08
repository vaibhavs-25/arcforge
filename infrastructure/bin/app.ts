#!/usr/bin/env node
import 'aws-cdk-lib';
import { App } from 'aws-cdk-lib';

// Stacks are added incrementally as subsequent tasks are completed
const app = new App();

// Stack imports will be added in tasks 1.2 – 1.5
// e.g. new NetworkStack(app, 'CapabilityOS-Network', { env });
//      new StorageStack(app, 'CapabilityOS-Storage', { env });
//      new ApiStack(app, 'CapabilityOS-Api', { env });
//      new ComputeStack(app, 'CapabilityOS-Compute', { env });

app.synth();
