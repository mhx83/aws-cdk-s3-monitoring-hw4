import boto3
import json
import time
import os

s3 = boto3.client("s3")
dynamodb = boto3.resource("dynamodb")
table = dynamodb.Table(os.environ["TABLE_NAME"])

def handler(event, context):
    """
    Size tracker:
    - triggered via SQS fanout (SNS → SQS)
    - recount total bucket size each time
    - store into DynamoDB using your own schema:
        size_bytes, total_objects
    """

    for record in event.get("Records", []):
        sns_msg = json.loads(record["body"])
        s3_event = json.loads(sns_msg["Message"])

        # handle each S3 record inside SNS message
        for s3rec in s3_event.get("Records", []):
            bucket = s3rec["s3"]["bucket"]["name"]

            # === Re-scan entire bucket to compute total size ===
            total_size = 0
            total_objects = 0

            paginator = s3.get_paginator("list_objects_v2")
            for page in paginator.paginate(Bucket=bucket):
                for obj in page.get("Contents", []):
                    total_objects += 1
                    total_size += obj["Size"]

            ts = int(time.time())

            # === Write to DynamoDB ===
            table.put_item(Item={
                "bucket_name": bucket,
                "timestamp": ts,
                "size_bytes": total_size,
                "total_objects": total_objects
            })

            print(json.dumps({
                "bucket_name": bucket,
                "timestamp": ts,
                "size_bytes": total_size,
                "total_objects": total_objects
            }))

    return {
        "statusCode": 200,
        "body": json.dumps("Bucket size recorded.")
    }
