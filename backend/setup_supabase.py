import os, re, requests
from dotenv import load_dotenv, set_key
from pathlib import Path

backend = Path(__file__).resolve().parent
env_file = backend.parent / ".env"
load_dotenv(env_file)
ref = (
    os.environ["SUPABASE_PROJECT_REF"]
    .removeprefix("https://")
    .rstrip("/")
    .removesuffix(".supabase.co")
)
assert re.fullmatch("[a-z0-9]{20}", ref), "Set SUPABASE_PROJECT_REF first"
url = "https://api.supabase.com/v1/projects/" + ref
headers = {"Authorization": "Bearer " + os.environ["SUPABASE_ACCESS_TOKEN"]}
r = requests.post(
    url + "/database/query",
    headers=headers,
    json={"query": (backend / "schema.sql").read_text()},
    timeout=45,
)
r.raise_for_status()
r = requests.get(url + "/api-keys", headers=headers, timeout=30)
r.raise_for_status()
key = next(
    x["api_key"]
    for x in r.json()
    if x["name"] == "anon" or x.get("type") == "publishable"
)
set_key(str(env_file), "SUPABASE_PROJECT_REF", ref)
set_key(str(env_file), "SUPABASE_ANON_KEY", key)
service = next(x["api_key"] for x in r.json() if x["name"] == "service_role")
set_key(str(env_file), "SUPABASE_SERVICE_ROLE_KEY", service)
print("Configured. Remove management token from .env and restart server.")
