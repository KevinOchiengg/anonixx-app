"""
r2_cors.py

Lets the website read media from the R2 bucket with JavaScript (needed for HLS video pieces).
Adds one GET/HEAD rule for the site's origins and keeps every rule already on the bucket.

Usage (from Backend/, with the R2 keys in .env):
    python -m scripts.r2_cors           # add the rule
    python -m scripts.r2_cors --show    # print the current rules
"""
import json
import sys

from app.utils.r2_storage import _client
from app.config import settings

ORIGINS = ["https://anonixx.com", "https://www.anonixx.com", "http://localhost:3000"]
RULE = {
    "ID": "anonixx-web-read",
    "AllowedOrigins": ORIGINS,
    "AllowedMethods": ["GET", "HEAD"],
    "AllowedHeaders": ["*"],
    "ExposeHeaders": ["Content-Length", "Content-Range", "ETag"],
    "MaxAgeSeconds": 86400,
}


def current_rules(client) -> list:
    try:
        return client.get_bucket_cors(Bucket=settings.R2_BUCKET_NAME).get("CORSRules", [])
    except client.exceptions.ClientError as e:
        if "NoSuchCORSConfiguration" in str(e):
            return []
        raise


def main():
    client = _client()
    rules = current_rules(client)
    if "--show" in sys.argv:
        print(json.dumps(rules, indent=2))
        return
    rules = [r for r in rules if r.get("ID") != RULE["ID"]] + [RULE]
    client.put_bucket_cors(Bucket=settings.R2_BUCKET_NAME, CORSConfiguration={"CORSRules": rules})
    print(f"Done: {len(rules)} CORS rule(s) on {settings.R2_BUCKET_NAME}.")
    print(json.dumps(rules, indent=2))


if __name__ == "__main__":
    main()
