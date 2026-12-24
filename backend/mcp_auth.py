"""OAuth for remote MCP clients. Each consent creates a separate Supabase session."""

import base64
import hashlib
import html
import json
import secrets
import time
from urllib.parse import urlparse

import httpx
from cryptography.fernet import Fernet
from mcp.server.auth.provider import (
    AccessToken,
    AuthorizationCode,
    AuthorizeError,
    RefreshToken,
    RegistrationError,
    TokenError,
    construct_redirect_uri,
)
from mcp.shared.auth import OAuthClientInformationFull, OAuthToken
from starlette.requests import Request
from starlette.responses import HTMLResponse, RedirectResponse
from starlette.concurrency import run_in_threadpool

import server

ORIGIN = "https://cambridge.srimanth.me"
RESOURCE = ORIGIN + "/mcp"
SCOPE = "workspace"
HEADERS = {
    "Cache-Control": "no-store",
    "Referrer-Policy": "no-referrer",
    "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; img-src 'self'; frame-ancestors 'none'; base-uri 'none'",
    "X-Frame-Options": "DENY",
}


def now():
    return int(time.time())


def fresh():
    return secrets.token_urlsafe(36)


class Grants:
    """Only opaque handles leave the server. DELETE RETURNING consumes a handle once."""

    def __init__(self):
        if not server.url or not server.service_key:
            raise RuntimeError("MCP requires Supabase")
        self.table = server.url + "/rest/v1/cambridge_mcp_grants"
        self.headers = {
            "apikey": server.service_key,
            "Authorization": "Bearer " + server.service_key,
        }
        key = hashlib.sha256(
            ("cambridge-mcp-v1:" + server.service_key).encode()
        ).digest()
        self.cipher = Fernet(base64.urlsafe_b64encode(key))

    def key(self, kind, value):
        return kind + "-" + hashlib.sha256(value.encode()).hexdigest()

    async def put(self, kind, handle, data, expiry):
        payload = self.cipher.encrypt(json.dumps(data).encode()).decode()
        async with httpx.AsyncClient(headers=self.headers, timeout=15) as db:
            result = await db.post(
                self.table,
                json={
                    "id": self.key(kind, handle),
                    "payload": payload,
                    "expires": expiry,
                },
            )
            result.raise_for_status()

    async def get(self, kind, handle, consume=False):
        params = {"id": "eq." + self.key(kind, handle), "expires": f"gt.{now()}"}
        async with httpx.AsyncClient(headers=self.headers, timeout=15) as db:
            result = await db.request(
                "DELETE" if consume else "GET",
                self.table,
                params=params,
                headers={"Prefer": "return=representation"},
            )
            result.raise_for_status()
            rows = result.json()
        return json.loads(self.cipher.decrypt(rows[0]["payload"])) if rows else None

    async def prune(self):
        async with httpx.AsyncClient(headers=self.headers, timeout=15) as db:
            result = await db.delete(self.table, params={"expires": f"lte.{now()}"})
            result.raise_for_status()


grants = Grants()


class Provider:
    async def register_client(self, client_info):
        for redirect in client_info.redirect_uris:
            local = redirect.scheme == "http" and redirect.host in (
                "localhost",
                "127.0.0.1",
                "[::1]",
            )
            if (
                (redirect.scheme != "https" and not local)
                or redirect.fragment
                or redirect.username
                or redirect.password
            ):
                raise RegistrationError(
                    "invalid_redirect_uri", "Use HTTPS or a loopback callback."
                )
        await grants.prune()
        await grants.put(
            "client",
            client_info.client_id,
            client_info.model_dump(mode="json"),
            now() + 31536000,
        )

    async def get_client(self, client_id):
        data = await grants.get("client", client_id)
        return OAuthClientInformationFull(**data) if data else None

    async def authorize(self, client, params):
        if params.resource and params.resource.rstrip("/") != RESOURCE:
            raise AuthorizeError("invalid_request", "Incorrect resource")
        ticket = fresh()
        data = params.model_dump(mode="json")
        data.update(
            client_id=client.client_id,
            client_name=client.client_name or "MCP client",
            resource=RESOURCE,
            scopes=[SCOPE],
        )
        await grants.put("consent", ticket, data, now() + 600)
        return ORIGIN + "/connect?ticket=" + ticket

    async def load_authorization_code(self, client, authorization_code):
        data = await grants.get("code", authorization_code)
        if data and data["client_id"] == client.client_id:
            return AuthorizationCode(code=authorization_code, **data)

    async def exchange_authorization_code(self, client, authorization_code):
        data = await grants.get("code", authorization_code.code, consume=True)
        if not data:
            raise TokenError("invalid_grant", "Start a new connection.")
        return await self.issue(client, data["session"], data["write"])

    async def issue(self, client, session, write):
        access, refresh = fresh(), fresh()
        lifetime = min(2700, session.get("expires_in", 3600) - 60)
        base = dict(
            client_id=client.client_id, scopes=[SCOPE], resource=RESOURCE, write=write
        )
        await grants.put(
            "access",
            access,
            dict(base, jwt=session["access_token"], expires_at=now() + lifetime),
            now() + lifetime,
        )
        expires = now() + 30 * 86400
        await grants.put(
            "refresh",
            refresh,
            dict(
                base,
                refresh=session["refresh_token"],
                access=access,
                expires_at=expires,
            ),
            expires,
        )
        return OAuthToken(
            access_token=access,
            token_type="Bearer",
            expires_in=lifetime,
            refresh_token=refresh,
            scope=SCOPE,
        )

    async def load_access_token(self, token):
        data = await grants.get("access", token)
        if data:
            return AccessToken(
                token=token, claims={"jwt": data["jwt"], "write": data["write"]}, **data
            )

    async def load_refresh_token(self, client, refresh_token):
        data = await grants.get("refresh", refresh_token)
        if data and data["client_id"] == client.client_id:
            return RefreshToken(token=refresh_token, **data)

    async def exchange_refresh_token(self, client, refresh_token, scopes):
        data = await grants.get("refresh", refresh_token.token, consume=True)
        if not data:
            raise TokenError("invalid_grant", "Reconnect your account.")
        async with httpx.AsyncClient(timeout=20) as api:
            result = await api.post(
                server.url + "/auth/v1/token?grant_type=refresh_token",
                headers={"apikey": server.anon},
                json={"refresh_token": data["refresh"]},
            )
        if not result.is_success:
            raise TokenError("invalid_grant", "Reconnect your account.")
        await grants.get("access", data["access"], consume=True)
        return await self.issue(client, result.json(), data["write"])

    async def revoke_token(self, token):
        if isinstance(token, RefreshToken):
            data = await grants.get("refresh", token.token, consume=True)
            if data:
                await grants.get("access", data["access"], consume=True)
        else:
            await grants.get("access", token.token, consume=True)


def login(username, password):
    with server.app.test_request_context(
        "/api/login", method="POST", json={"username": username, "password": password}
    ):
        response = server.app.make_response(server.login())
        return response.get_json() if response.status_code == 200 else None


async def consent(request: Request):
    ticket = request.query_params.get("ticket", "")
    data = await grants.get("consent", ticket)
    if not data:
        return HTMLResponse(
            "Connection expired. Start again in your AI app.", 400, headers=HEADERS
        )
    error = ""
    callback = data["redirect_uri"]
    if request.method == "POST":
        if request.headers.get("origin") != ORIGIN:
            return HTMLResponse("Invalid origin", 403, headers=HEADERS)
        form = await request.form()
        if form.get("action") != "approve":
            await grants.get("consent", ticket, consume=True)
            return RedirectResponse(
                construct_redirect_uri(
                    callback, error="access_denied", state=data["state"]
                ),
                303,
                headers=HEADERS,
            )
        session = await run_in_threadpool(
            login, form.get("username"), form.get("password")
        )
        if session:
            grant = await grants.get("consent", ticket, consume=True)
            if not grant:
                return HTMLResponse("Connection expired.", 400, headers=HEADERS)
            code = fresh()
            grant.update(
                session=session,
                write=form.get("write") == "yes",
                expires_at=now() + 120,
            )
            await grants.put("code", code, grant, grant["expires_at"])
            return RedirectResponse(
                construct_redirect_uri(callback, code=code, state=data["state"]),
                303,
                headers=HEADERS,
            )
        error = "Check your username and password."
    return HTMLResponse(
        f"""<!doctype html><html lang="en"><meta charset="utf-8">
    <meta name="viewport" content="width=device-width,initial-scale=1"><title>Connect Cambridge Wealth</title>
    <style>body{{font:16px/1.5 system-ui;background:#261f1c;margin:0;color:#282321}}
    form{{background:white;max-width:410px;padding:32px;margin:6vh auto;border-radius:20px}}
    img{{width:32px;vertical-align:middle;margin-right:10px}}p{{overflow-wrap:anywhere}}
    input:not([type=checkbox]),button{{font:inherit;border:1px solid #ddd;border-radius:12px;
    width:100%;box-sizing:border-box;padding:12px;margin:8px 0 16px}}button{{cursor:pointer;background:white}}
    button:last-child{{background:#a75200;color:white}}[role=alert]{{color:#a32900}}</style>
    <form method="post"><strong><img src="/cambridge-wealth.png" alt="">Cambridge Wealth</strong>
    <h1>Connect your workspace</h1>
    <p><bdi>{html.escape(data["client_name"])}</bdi> at <strong>{html.escape(urlparse(callback).hostname)}</strong> requests access.</p>
    <p>Only approve a connection you started. This app will be able to read all your investors,
    transcripts, briefs, audio clips, follow-ups and analytics.</p>
    <p>Return address<br><bdi>{html.escape(callback)}</bdi></p>
    <p role="alert">{error}</p>
    <label>Username<input name="username" autocomplete="username" required></label>
    <label>Password<input type="password" name="password" autocomplete="current-password" required></label>
    <label><input type="checkbox" name="write" value="yes"> Also allow uploads, AI processing, edits and permanent deletions.</label>
    <div style="display:flex;gap:12px;margin-top:16px">
    <button name="action" value="deny" formnovalidate>Cancel</button>
    <button name="action" value="approve">Connect</button></div></form></html>""",
        headers=HEADERS,
    )
