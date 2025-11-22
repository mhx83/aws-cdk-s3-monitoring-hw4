import {
  Stack,
  StackProps,
  Duration,
  RemovalPolicy,
  aws_s3 as s3,
  aws_dynamodb as dynamodb,
  aws_lambda as lambda,
  aws_s3_notifications as s3n,
  aws_sns as sns,
  aws_sns_subscriptions as subs,
  aws_sqs as sqs,
  aws_cloudwatch as cw,
  aws_cloudwatch_actions as cw_actions,
  aws_logs as logs,
  aws_lambda_event_sources as lambdaEventSources,
  aws_apigateway as apigw,
  aws_iam as iam,
} from "aws-cdk-lib";
import { Construct } from "constructs";

export class Hw4Stack extends Stack {
  constructor(scope: Construct, id: string, props?: StackProps) {
    super(scope, id, props);

    // =======================
    //  API Gateway
    // =======================
    const api = new apigw.RestApi(this, "PlotAPI", {
      restApiName: "Plot API",
      deployOptions: { stageName: "prod" },
    });

    // =======================
    // Lambda Execution Role
    // =======================
    const lambdaRole = new iam.Role(this, "LambdaExecutionRole", {
      assumedBy: new iam.ServicePrincipal("lambda.amazonaws.com"),
      managedPolicies: [
        iam.ManagedPolicy.fromAwsManagedPolicyName(
          "service-role/AWSLambdaBasicExecutionRole"
        ),
        iam.ManagedPolicy.fromAwsManagedPolicyName("AmazonS3FullAccess"),
        iam.ManagedPolicy.fromAwsManagedPolicyName("AmazonDynamoDBFullAccess"),
        iam.ManagedPolicy.fromAwsManagedPolicyName("CloudWatchLogsFullAccess"),
      ],
    });

    // =======================
    // S3 bucket
    // =======================
    const bucket = new s3.Bucket(this, "TestBucket", {
      removalPolicy: RemovalPolicy.DESTROY,
      autoDeleteObjects: true,
    });

    // =======================
    // DynamoDB Table
    // =======================
    const table = new dynamodb.Table(this, "ObjectSizeTable", {
      partitionKey: {
        name: "bucket_name",
        type: dynamodb.AttributeType.STRING,
      },
      sortKey: { name: "timestamp", type: dynamodb.AttributeType.NUMBER },
      billingMode: dynamodb.BillingMode.PAY_PER_REQUEST,
      removalPolicy: RemovalPolicy.DESTROY,
    });

    table.addGlobalSecondaryIndex({
      indexName: "MaxSizeIndex",
      partitionKey: {
        name: "bucket_name",
        type: dynamodb.AttributeType.STRING,
      },
      sortKey: { name: "size_bytes", type: dynamodb.AttributeType.NUMBER },
      projectionType: dynamodb.ProjectionType.ALL,
    });

    // =======================
    // SNS → SQS fanout
    // =======================
    const topic = new sns.Topic(this, "S3EventTopic");

    const sizeQueue = new sqs.Queue(this, "SizeTrackerQueue");
    const logQueue = new sqs.Queue(this, "LoggingQueue");

    topic.addSubscription(new subs.SqsSubscription(sizeQueue));
    topic.addSubscription(new subs.SqsSubscription(logQueue));

    bucket.addEventNotification(
      s3.EventType.OBJECT_CREATED,
      new s3n.SnsDestination(topic)
    );
    bucket.addEventNotification(
      s3.EventType.OBJECT_REMOVED,
      new s3n.SnsDestination(topic)
    );

    // =======================
    // Size Tracker Lambda
    // =======================
    const sizeTrackingLambda = new lambda.Function(this, "SizeTrackingLambda", {
      runtime: lambda.Runtime.PYTHON_3_12,
      handler: "size_tracker.handler",
      code: lambda.Code.fromAsset("lambda"),
      environment: {
        BUCKET_NAME: bucket.bucketName,
        TABLE_NAME: table.tableName,
      },
      role: lambdaRole,
      timeout: Duration.seconds(30),
    });

    sizeTrackingLambda.addEventSource(
      new lambdaEventSources.SqsEventSource(sizeQueue)
    );

    // =======================
    // Logging Lambda
    // =======================
    const loggingLambda = new lambda.Function(this, "LoggingLambda", {
      runtime: lambda.Runtime.PYTHON_3_12,
      handler: "logging_handler.handler",
      code: lambda.Code.fromAsset("lambda"),
      timeout: Duration.seconds(30),
      role: lambdaRole,
    });

    loggingLambda.addEventSource(
      new lambdaEventSources.SqsEventSource(logQueue)
    );

    const logGroup = loggingLambda.logGroup;

    // =======================
    // Cleaner Lambda
    // =======================
    const cleanerLambda = new lambda.Function(this, "CleanerLambda", {
      runtime: lambda.Runtime.PYTHON_3_12,
      handler: "cleaner.handler",
      code: lambda.Code.fromAsset("lambda"),
      environment: {
        BUCKET_NAME: bucket.bucketName,
      },
      role: lambdaRole,
      timeout: Duration.seconds(30),
    });

    // =======================
    // Plotting Lambda
    // =======================
    const matplotlibLayer = lambda.LayerVersion.fromLayerVersionArn(
      this,
      "MatplotlibLayer",
      "arn:aws:lambda:us-east-1:770693421928:layer:Klayers-p311-matplotlib:15"
    );

    const plottingLambda = new lambda.Function(this, "PlottingLambda", {
      runtime: lambda.Runtime.PYTHON_3_11,
      handler: "plotting.handler",
      code: lambda.Code.fromAsset("lambda"),
      layers: [matplotlibLayer],
      environment: {
        BUCKET_NAME: bucket.bucketName,
        TABLE_NAME: table.tableName,
      },
      role: lambdaRole,
      timeout: Duration.seconds(60),
    });

    // =======================
    // Driver Lambda
    // =======================
    const driverLambda = new lambda.Function(this, "DriverLambda", {
      runtime: lambda.Runtime.PYTHON_3_12,
      handler: "driver.handler",
      code: lambda.Code.fromAsset("lambda"),
      environment: {
        BUCKET_NAME: bucket.bucketName,
        PLOTTING_API: `https://${api.restApiId}.execute-api.${this.region}.amazonaws.com/prod/plot`,
        SIZE_TRACKER_NAME: sizeTrackingLambda.functionName
      },
      role: lambdaRole,
      timeout: Duration.seconds(60),
    });

    // Grants
    bucket.grantReadWrite(sizeTrackingLambda);
    bucket.grantReadWrite(loggingLambda);
    bucket.grantReadWrite(cleanerLambda);
    bucket.grantReadWrite(plottingLambda);
    bucket.grantReadWrite(driverLambda);

    table.grantReadWriteData(sizeTrackingLambda);
    table.grantReadData(plottingLambda);

    // =======================
    // Metric Filter
    // =======================
    const metricFilter = new logs.MetricFilter(
      this,
      "SizeDeltaMetricFilter",
      {
        logGroup,
        metricNamespace: "Assignment4App",
        metricName: "TotalObjectSize",
        filterPattern: logs.FilterPattern.exists("$.size_delta"),
        metricValue: "$.size_delta",
      }
    );

    // =======================
    // CloudWatch Alarm
    // =======================
    const alarm = new cw.Alarm(this, "SizeAlarm", {
      metric: metricFilter.metric({
        statistic: "Sum",
        period: Duration.seconds(10),
      }),
      threshold: 20,
      evaluationPeriods: 1,
    });

    cleanerLambda.addPermission("AllowCWInvoke", {
      principal: new iam.ServicePrincipal("cloudwatch.amazonaws.com"),
      action: "lambda:InvokeFunction",
      sourceArn: alarm.alarmArn,
    });

    alarm.addAlarmAction(new cw_actions.LambdaAction(cleanerLambda));

    // =======================
    // API Gateway Routes
    // =======================
    api.root
      .addResource("plot")
      .addMethod("GET", new apigw.LambdaIntegration(plottingLambda));

    api.root
      .addResource("driver")
      .addMethod("GET", new apigw.LambdaIntegration(driverLambda));
  }
}
