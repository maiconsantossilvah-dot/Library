import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { handleRequest } from "../src/index.js";
import {
  base64UrlEncode,
  base64UrlDecode,
  randomToken,
  sha256,
  signaturePayload,
} from "../src/crypto.js";

const FRONTEND = "https://example.github.io";
const API = "https://vault-auth.example.workers.dev";
const CALLBACK = `${API}/api/oauth/callback`;
const RETURN = `${FRONTEND}/Library/oauth-complete.html`;
const DRIVE = "https://www.googleapis.com/auth/drive.file";
const OWNER = {
  sub: "owner-sub",
  email: "owner@example.com",
  email_verified: true,
};
const encoder = new TextEncoder();

function database(t) {
  const sqlite = new DatabaseSync(":memory:");
  t.after(() => sqlite.close());
  for (const file of ["0001_initial.sql", "0002_oauth_return.sql"]) {
    sqlite.exec(
      readFileSync(new URL(`../migrations/${file}`, import.meta.url), "utf8"),
    );
  }
  const db = {
    prepare(sql) {
      return {
        bind(...values) {
          const statement = sqlite.prepare(sql);
          return {
            first: async () => statement.get(...values) ?? null,
            run: async () => ({ meta: statement.run(...values) }),
            all: async () => ({ results: statement.all(...values) }),
          };
        },
      };
    },
    async batch(statements) {
      sqlite.exec("BEGIN");
      try {
        const result = [];
        for (const statement of statements) result.push(await statement.run());
        sqlite.exec("COMMIT");
        return result;
      } catch (error) {
        sqlite.exec("ROLLBACK");
        throw error;
      }
    },
  };
  return { db, sqlite };
}

async function fixture(t) {
  const { db, sqlite } = database(t);
  const env = {
    DB: db,
    FRONTEND_ORIGIN: FRONTEND,
    GOOGLE_CLIENT_ID: "test-client",
    GOOGLE_CLIENT_SECRET: "test-secret",
    OAUTH_REDIRECT_URI: CALLBACK,
    TOKEN_ENCRYPTION_KEY: "1".repeat(64),
    VAULT_OWNER_GOOGLE_SUB: OWNER.sub,
  };
  const device = await crypto.subtle.generateKey(
    { name: "ECDSA", namedCurve: "P-256" },
    false,
    ["sign", "verify"],
  );
  const publicKeyJwk = await crypto.subtle.exportKey("jwk", device.publicKey);
  const request = (path, options) =>
    handleRequest(new Request(new URL(path, API), options), env);
  const post = (path, body, origin = FRONTEND) =>
    request(path, {
      method: "POST",
      headers: { Origin: origin, "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
  const signed = async (
    path,
    sessionId,
    {
      body,
      method = "GET",
      nonce = crypto.randomUUID(),
      privateKey = device.privateKey,
    } = {},
  ) => {
    const serialized = body === undefined ? "" : JSON.stringify(body);
    const timestamp = String(Date.now());
    const payload = signaturePayload({
      method,
      path,
      bodyHash: await sha256(serialized),
      timestamp,
      nonce,
    });
    const signature = await crypto.subtle.sign(
      { name: "ECDSA", hash: "SHA-256" },
      privateKey,
      encoder.encode(payload),
    );
    return request(path, {
      method,
      headers: {
        Origin: FRONTEND,
        "Content-Type": "application/json",
        "X-Vault-Session": sessionId,
        "X-Vault-Timestamp": timestamp,
        "X-Vault-Nonce": nonce,
        "X-Vault-Signature": base64UrlEncode(new Uint8Array(signature)),
      },
      body: body === undefined ? undefined : serialized,
    });
  };
  const start = async (sessionId, body = {}) => {
    const completionKey = randomToken();
    const data = { completionKey, returnUrl: RETURN, ...body };
    const response = sessionId
      ? await signed("/api/drive/accounts/connect", sessionId, {
          method: "POST",
          body: { legacySlot: "ac27", ...data },
        })
      : await post("/api/auth/owner/start", { publicKeyJwk, ...data });
    assert.equal(response.status, 200);
    const { authorizationUrl, expiresIn } = await response.json();
    const params = new URL(authorizationUrl).searchParams;
    return {
      purpose: sessionId ? "drive" : "owner",
      completionKey,
      state: params.get("state"),
      params,
      expiresIn,
    };
  };
  const callback = (attempt, response = { code: "test-authorization-code" }) =>
    request(
      `/api/oauth/callback?${new URLSearchParams({ state: attempt.state, ...response })}`,
    );
  return { request, post, signed, start, callback, sqlite, publicKeyJwk };
}

async function decryptResult(response, attempt) {
  assert.equal(response.status, 303);
  assert.equal(response.headers.get("cache-control"), "no-store");
  assert.equal(response.headers.get("referrer-policy"), "no-referrer");
  assert.equal(
    response.headers.get("cross-origin-opener-policy"),
    "same-origin",
  );
  assert.doesNotMatch(
    response.headers.get("content-security-policy"),
    /unsafe-inline/,
  );
  const url = new URL(response.headers.get("location"));
  const fragment = new URLSearchParams(url.hash.slice(1));
  assert.equal(`${url.origin}${url.pathname}`, RETURN);
  assert.equal(url.search, "");
  assert.equal(fragment.get("state"), attempt.state);
  assert.equal(fragment.get("channel"), await sha256(attempt.completionKey));
  const key = await crypto.subtle.importKey(
    "raw",
    base64UrlDecode(attempt.completionKey),
    "AES-GCM",
    false,
    ["decrypt"],
  );
  const bytes = await crypto.subtle.decrypt(
    {
      name: "AES-GCM",
      iv: base64UrlDecode(fragment.get("iv")),
      additionalData: encoder.encode(`${attempt.purpose}:${attempt.state}`),
    },
    key,
    base64UrlDecode(fragment.get("result")),
  );
  return JSON.parse(new TextDecoder().decode(bytes));
}

function mockGoogle(t) {
  const requests = [];
  let tokenReply = { access_token: "test-access-token" };
  let status = 200;
  let profile = OWNER;
  t.mock.method(globalThis, "fetch", async (url, options) => {
    requests.push({ url, options });
    if (url === "https://oauth2.googleapis.com/token")
      return Response.json(tokenReply, { status });
    if (url === "https://openidconnect.googleapis.com/v1/userinfo")
      return Response.json(profile);
    assert.fail("Unexpected Google endpoint");
  });
  return {
    requests,
    tokens: (result, httpStatus = 200) => {
      tokenReply = result;
      status = httpStatus;
    },
    profile: (value) => {
      profile = value;
    },
  };
}

test("início OAuth valida CORS, a página de retorno e a chave e salva PKCE S256", async (t) => {
  const { request, post, start, sqlite, publicKeyJwk } = await fixture(t);
  const path = "/api/auth/owner/start";
  const preflight = await request(path, {
    method: "OPTIONS",
    headers: { Origin: FRONTEND },
  });
  assert.equal(preflight.status, 204);
  assert.equal(preflight.headers.get("access-control-allow-origin"), FRONTEND);
  assert.match(
    preflight.headers.get("access-control-allow-headers"),
    /X-Vault-Signature/,
  );
  const foreign = await post(path, {}, "https://untrusted.example");
  assert.equal(foreign.status, 403);
  assert.equal(foreign.headers.get("access-control-allow-origin"), null);

  for (const returnUrl of [
    "https://untrusted.example/oauth-complete.html",
    `${RETURN}?redirect=https://untrusted.example`,
    `${RETURN}#anything`,
    `${FRONTEND}/wrong.html`,
  ]) {
    assert.equal(
      (
        await post(path, {
          publicKeyJwk,
          completionKey: randomToken(),
          returnUrl,
        })
      ).status,
      400,
    );
  }
  const invalidKey = await post(path, {
    publicKeyJwk: { ...publicKeyJwk, x: "A".repeat(43) },
    returnUrl: RETURN,
    completionKey: randomToken(),
  });
  assert.equal((await invalidKey.json()).error.code, "invalid_device_key");
  assert.equal(
    sqlite.prepare("SELECT count(*) AS total FROM oauth_states").get().total,
    0,
  );

  const { state, params, completionKey, expiresIn } = await start();
  const row = sqlite.prepare("SELECT * FROM oauth_states").get();
  assert.equal(row.state_hash, await sha256(state));
  assert.match(row.code_verifier, /^[a-zA-Z0-9_-]{64}$/);
  assert.equal(params.get("code_challenge"), await sha256(row.code_verifier));
  assert.equal(params.get("code_challenge_method"), "S256");
  assert.equal(params.get("redirect_uri"), CALLBACK);
  assert.equal(params.get("response_type"), "code");
  assert.equal(params.get("scope"), "openid email");
  assert.equal(params.get("access_type"), "online");
  assert.equal(expiresIn, 600_000);
  assert.equal(params.toString().includes(completionKey), false);
  assert.equal(params.has("code_verifier"), false);
  assert.equal(params.has("client_secret"), false);
});

test("callbacks concorrentes consomem state uma vez e criam uma sessão assinada recuperável", async (t) => {
  const { start, callback, signed, sqlite } = await fixture(t);
  const google = mockGoogle(t);
  const attempt = await start();
  const verifier = sqlite
    .prepare("SELECT code_verifier FROM oauth_states")
    .get().code_verifier;
  const responses = await Promise.all([callback(attempt), callback(attempt)]);
  assert.deepEqual(
    responses.map((response) => response.status).sort(),
    [303, 400],
  );
  const success = responses.find((response) => response.status === 303);
  const rejected = responses.find((response) => response.status === 400);
  assert.match(await rejected.text(), /Autorização não concluída/);
  const { sessionId, owner, expiresAt } = await decryptResult(success, attempt);
  assert.equal(owner.email, OWNER.email);
  assert.ok(expiresAt > Date.now());
  assert.deepEqual(
    google.requests.map(({ url }) => url),
    [
      "https://oauth2.googleapis.com/token",
      "https://openidconnect.googleapis.com/v1/userinfo",
    ],
  );
  const exchange = google.requests[0].options;
  assert.equal(exchange.redirect, "manual");
  assert.equal(exchange.body.get("grant_type"), "authorization_code");
  assert.equal(exchange.body.get("redirect_uri"), CALLBACK);
  assert.equal(exchange.body.get("code_verifier"), verifier);
  assert.equal(exchange.body.get("code"), "test-authorization-code");
  for (const value of [
    sessionId,
    attempt.completionKey,
    "test-authorization-code",
    "test-access-token",
  ]) {
    assert.equal(success.headers.get("location").includes(value), false);
  }
  assert.equal(
    sqlite.prepare("SELECT id_hash FROM sessions").get().id_hash,
    await sha256(sessionId),
  );
  const nonce = crypto.randomUUID();
  const session = await signed("/api/session", sessionId, { nonce });
  assert.deepEqual(await session.json(), {
    authenticated: true,
    owner,
    expiresAt,
  });
  const replay = await signed("/api/session", sessionId, { nonce });
  assert.equal((await replay.json()).error.code, "replayed_request");
  const wrongDevice = await crypto.subtle.generateKey(
    { name: "ECDSA", namedCurve: "P-256" },
    false,
    ["sign", "verify"],
  );
  assert.equal(
    (
      await signed("/api/session", sessionId, {
        privateKey: wrongDevice.privateKey,
      })
    ).status,
    401,
  );
  assert.equal(
    (
      await signed("/api/session/logout", sessionId, {
        method: "POST",
        body: {},
      })
    ).status,
    204,
  );
  assert.equal((await signed("/api/session", sessionId)).status, 401);
});

test("state inválido, expirado ou repetido e callback sem código não chegam à troca", async (t) => {
  const { start, callback, request, sqlite } = await fixture(t);
  const google = mockGoogle(t);
  const expired = await start();
  sqlite.prepare("UPDATE oauth_states SET expires_at = 1").run();
  assert.equal((await callback(expired)).status, 400);
  assert.equal((await callback({ state: randomToken() })).status, 400);
  assert.equal((await request("/api/oauth/callback")).status, 400);
  const attempt = await start();
  assert.equal(
    (
      await request(
        `/api/oauth/callback?state=${attempt.state}&state=${attempt.state}`,
      )
    ).status,
    400,
  );
  const result = await decryptResult(await callback(attempt, {}), attempt);
  assert.equal(result.error.code, "oauth_code_missing");
  assert.equal((await callback(attempt)).status, 400);
  const invalidVerifier = await start();
  sqlite.prepare("UPDATE oauth_states SET code_verifier = 'invalid'").run();
  assert.equal(
    (await decryptResult(await callback(invalidVerifier), invalidVerifier))
      .error.code,
    "invalid_pkce",
  );
  assert.equal(google.requests.length, 0);
});

test("cancelamento, falha na troca e proprietário recusado retornam erros seguros", async (t) => {
  const { start, callback, sqlite } = await fixture(t);
  const google = mockGoogle(t);
  const cancelled = await start();
  const denied = await callback(cancelled, {
    error: "access_denied",
    error_description: "upstream-sensitive-value",
  });
  assert.equal(
    (await decryptResult(denied, cancelled)).error.code,
    "oauth_cancelled",
  );
  assert.equal(google.requests.length, 0);

  google.tokens(
    { error: "invalid_grant", error_description: "upstream-sensitive-value" },
    400,
  );
  const rejected = await start();
  const failed = await decryptResult(await callback(rejected), rejected);
  assert.equal(failed.error.code, "oauth_exchange_failed");
  assert.doesNotMatch(failed.error.message, /upstream-sensitive-value/);

  google.tokens({ access_token: "test-access-token" });
  google.profile({ ...OWNER, sub: "other-sub" });
  const another = await start();
  assert.equal(
    (await decryptResult(await callback(another), another)).error.code,
    "owner_not_allowed",
  );
  assert.equal(
    sqlite.prepare("SELECT count(*) AS total FROM sessions").get().total,
    0,
  );
});

test("Drive exige permissão e refresh token, criptografa a conexão e respeita o logout", async (t) => {
  const { start, callback, signed, sqlite } = await fixture(t);
  const google = mockGoogle(t);
  const login = await start();
  const { sessionId } = await decryptResult(await callback(login), login);
  const limited = await start(sessionId);
  assert.equal(limited.params.get("scope"), `openid email ${DRIVE}`);
  assert.equal(limited.params.get("access_type"), "offline");
  google.tokens({
    access_token: "test-access-token",
    refresh_token: "test-refresh-token",
    scope: "openid email",
  });
  assert.equal(
    (await decryptResult(await callback(limited), limited)).error.code,
    "drive_scope_missing",
  );

  const noRefresh = await start(sessionId);
  google.tokens({ access_token: "test-access-token", scope: DRIVE });
  assert.equal(
    (await decryptResult(await callback(noRefresh), noRefresh)).error.code,
    "refresh_token_missing",
  );

  const wrongEmail = await start(sessionId, {
    expectedEmail: "other@example.com",
  });
  google.tokens({
    access_token: "test-access-token",
    refresh_token: "test-refresh-token",
    scope: DRIVE,
  });
  assert.equal(
    (await decryptResult(await callback(wrongEmail), wrongEmail)).error.code,
    "wrong_google_account",
  );

  const attempts = await Promise.all([start(sessionId), start(sessionId)]);
  const results = await Promise.all(
    attempts.map(async (attempt) =>
      decryptResult(await callback(attempt), attempt),
    ),
  );
  const { account } = results[0];
  assert.equal(account.id, results[1].account.id);
  assert.equal(account.legacySlot, "ac27");
  assert.equal(account.grantedScopes, DRIVE);
  assert.equal(
    sqlite.prepare("SELECT count(*) AS total FROM drive_accounts").get().total,
    1,
  );
  assert.notEqual(
    sqlite
      .prepare("SELECT refresh_token_ciphertext AS token FROM drive_accounts")
      .get().token,
    "test-refresh-token",
  );
  assert.equal(
    (await (await signed("/api/drive/accounts", sessionId)).json()).accounts[0]
      .id,
    account.id,
  );
  google.tokens({ access_token: "test-renewed-token" });
  const refreshed = await signed(
    `/api/drive/accounts/${account.id}/access-token`,
    sessionId,
    { method: "POST", body: {} },
  );
  assert.equal((await refreshed.json()).accessToken, "test-renewed-token");
  assert.equal(
    google.requests.at(-1).options.body.get("refresh_token"),
    "test-refresh-token",
  );

  const afterLogout = await start(sessionId, { legacySlot: "ac28" });
  await signed("/api/session/logout", sessionId, { method: "POST", body: {} });
  google.tokens({
    access_token: "test-access-token",
    refresh_token: "test-refresh-token",
    scope: DRIVE,
  });
  assert.equal(
    (await decryptResult(await callback(afterLogout), afterLogout)).error.code,
    "drive_authorization_interrupted",
  );
  assert.equal(
    sqlite.prepare("SELECT legacy_slot FROM drive_accounts").get().legacy_slot,
    "ac27",
  );
});
