import boto3
import json
import logging
import os
import time

logger = logging.getLogger()
logger.setLevel(logging.INFO)

logs = boto3.client("logs")

def handler(event, context):

    for record in event["Records"]:
        sns_msg = json.loads(record["body"])
        s3_event = json.loads(sns_msg["Message"])

        for s3rec in s3_event["Records"]:
            key = s3rec["s3"]["object"]["key"]
            event_type = s3rec["eventName"]

            # case: create object
            if "ObjectCreated" in event_type:
                size = s3rec["s3"]["object"]["size"]
                delta = size

            # case: delete object
            else:
                response = logs.filter_log_events(
                    log_group_name = context.log_group_name,
                    startTime=int((time.time() - 600) * 1000),
                    endTime=int(time.time() * 1000),
                    filterPattern=key
                )

                if response["events"]:
                    msg = json.loads(response["events"][0]["message"])
                    size = msg.get("size_delta", 0)
                else:
                    size = 0

                delta = -size

            logger.info(json.dumps({
                "object_name": key,
                "size_delta": delta
            }))

    return {"status": "logged"}
