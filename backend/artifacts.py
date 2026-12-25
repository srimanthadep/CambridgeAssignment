"""Account-scoped evidence and briefs, stored privately in hosted workspaces."""

import json
from http.cookiejar import DefaultCookiePolicy
from pathlib import Path
from urllib.parse import quote
from uuid import uuid4

import requests
from requests.adapters import HTTPAdapter
from urllib3.util.retry import Retry

BUCKET = "cambridge-artifacts"

# One pool for all Supabase traffic, so each request skips a new TLS handshake. Accounts share it, so it keeps no cookies.
supabase = requests.Session()
supabase.cookies.set_policy(DefaultCookiePolicy(allowed_domains=[]))
supabase.mount("https://", HTTPAdapter(pool_maxsize=32, max_retries=Retry(
    total=2, status=0, backoff_factor=0.2, respect_retry_after_header=False)))


class Artifacts:
    def __init__(self, root, owner, url="", service_key=None):
        self.root = Path(root) / owner
        self.owner = owner
        self.endpoint = f"{url}/storage/v1/object" if url else None
        self.headers = {
            "apikey": service_key,
            "Authorization": f"Bearer {service_key}",
        } if url else {}

    def object_path(self, name):
        return quote(f"{BUCKET}/{self.owner}/{name}", safe="/")

    def read(self, name):
        if self.endpoint:
            response = supabase.get(
                f"{self.endpoint}/authenticated/{self.object_path(name)}",
                headers=self.headers,
                timeout=30,
            )
            if response.status_code in (400, 404):
                if str(response.json().get("statusCode")) == "404":
                    return None
            response.raise_for_status()
            return response.content
        try:
            return (self.root / name).read_bytes()
        except FileNotFoundError:
            return None

    def write(self, name, content, mime):
        if self.endpoint:
            response = supabase.post(
                f"{self.endpoint}/{self.object_path(name)}",
                headers={**self.headers, "Content-Type": mime, "x-upsert": "true"},
                data=content,
                timeout=40,
            )
            response.raise_for_status()
            return
        path = self.root / name
        path.parent.mkdir(parents=True, exist_ok=True)
        temp = path.with_suffix(f".{uuid4().hex}.tmp")
        try:
            temp.write_bytes(content)
            temp.replace(path)
        finally:
            temp.unlink(missing_ok=True)

    def write_json(self, name, data):
        self.write(name, json.dumps(data, ensure_ascii=False).encode(), "application/json")

    def delete(self, names):
        if self.endpoint:
            for start in range(0, len(names), 1000):
                response = supabase.delete(
                    f"{self.endpoint}/{BUCKET}",
                    headers=self.headers,
                    json={"prefixes": [f"{self.owner}/{name}" for name in names[start : start + 1000]]},
                    timeout=30,
                )
                response.raise_for_status()
            return
        for name in names:
            (self.root / name).unlink(missing_ok=True)
