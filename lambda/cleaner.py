import boto3
import os

s3 = boto3.client("s3")

def handler(event, context):
    bucket = os.environ["BUCKET_NAME"]

    # scan all objects
    resp = s3.list_objects_v2(Bucket=bucket)
    if "Contents" not in resp:
        return {"status": "empty"}

    # find biggest object
    largest = max(resp["Contents"], key=lambda x: x["Size"])

    # delete biggest
    s3.delete_object(Bucket=bucket, Key=largest["Key"])

    return {
        "deleted": largest["Key"],
        "size": largest["Size"]
    }
