import boto3
import time
import os
import urllib.request

def handler(event, context):
    # ---- Environment variables ----
    bucket = os.environ["BUCKET_NAME"]
    api_url = os.environ["PLOTTING_API"]

    s3 = boto3.client("s3")

    # -----------------------------
    # 1. Create assignment1.txt
    # -----------------------------
    s3.put_object(
        Bucket=bucket,
        Key="assignment1.txt",
        Body="Empty Assignment 1"
    )
    time.sleep(10)

    # -----------------------------
    # 2. Create assignment2.txt
    # -----------------------------
    s3.put_object(
        Bucket=bucket,
        Key="assignment2.txt",
        Body="Empty Assignment 2222222222"
    )
    time.sleep(10)

    # -----------------------------
    # 3. Create assignment3.txt
    # -----------------------------
    s3.put_object(
        Bucket=bucket,
        Key="assignment3.txt",
        Body="33"
    )
    time.sleep(10)

    # -----------------------------
    # 4. Call Plot API
    # -----------------------------
    print("Calling plot API:", api_url)
    try:
        with urllib.request.urlopen(api_url) as r:
            output = r.read().decode()
    except Exception as e:
        output = f"Plot API error: {e}"

    return {
        "result": "driver done",
        "plot_api_response": output,
    }
