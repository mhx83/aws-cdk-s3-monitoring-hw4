#!/usr/bin/env node
import * as cdk from 'aws-cdk-lib';
import { Hw4Stack } from '../lib/hw4-stack';

const app = new cdk.App();

new Hw4Stack(app, "Hw4Stack", {
  env: {
    account: process.env.CDK_DEFAULT_ACCOUNT,
    region: "us-east-1",
  },
});
