import boto3
import os
import io
import json
import time
import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
from boto3.dynamodb.conditions import Key

s3 = boto3.client("s3")
dynamodb = boto3.resource("dynamodb")

bucket_name = os.environ["BUCKET_NAME"]
table = dynamodb.Table(os.environ["TABLE_NAME"])


def handler(event, context):
    """
    Plotting Lambda
    - fetch recent size history from DynamoDB
    - fetch max size from GSI
    - generate PNG plot
    - upload to TestBucket as key 'plot'
    """

    now = int(time.time())
    start_time = now - 60

    # ===============================
    # Query recent size history
    # ===============================
    response_recent = table.query(
        KeyConditionExpression=Key("bucket_name").eq(bucket_name) &
                               Key("timestamp").between(start_time, now)
    )
    items = response_recent.get("Items", [])

    timestamps = [item["timestamp"] for item in items]
    sizes = [item["size_bytes"] for item in items]

    print("Recent Items:", items)

    # ===============================
    # Query maximum size via GSI
    # ===============================
    response_max = table.query(
        IndexName="MaxSizeIndex",
        KeyConditionExpression=Key("bucket_name").eq(bucket_name),
        ScanIndexForward=False,   # descending order
        Limit=1
    )

    max_items = response_max.get("Items", [])
    max_size = max_items[0]["size_bytes"] if max_items else 0

    print("Max size:", max_size)

    # ===============================
    # Generate plot
    # ===============================
    plt.figure(figsize=(8, 6))

    if timestamps and sizes:
        plt.plot(timestamps, sizes, marker="o", linestyle="-", label="Recent Bucket Size")
    else:
        plt.plot([now], [0], marker="o", linestyle="-", label="No Recent Data")

    plt.axhline(
        y=max_size,
        color="r",
        linestyle="--",
        label=f"Max Bucket Size: {max_size}"
    )

    plt.xlabel("Timestamp")
    plt.ylabel("Total Size (bytes)")
    plt.title("Bucket Size (Last 60 seconds)")
    plt.legend()

    # save to buffer
    buf = io.BytesIO()
    plt.savefig(buf, format="png")
    plt.close()
    buf.seek(0)

    # ===============================
    # Upload result to S3
    # ===============================
    s3.put_object(
        Bucket=bucket_name,
        Key="plot",
        Body=buf.getvalue(),
        ContentType="image/png"
    )

    return {
        "statusCode": 200,
        "body": json.dumps("Plot generated and uploaded as 'plot'.")
    }
