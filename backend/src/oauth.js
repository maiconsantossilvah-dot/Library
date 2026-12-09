import {
  base64UrlDecode,
  base64UrlEncode,
  createPkcePair,
  encryptRefreshToken,
  randomToken,
  sha256,
} from "./crypto.js";
import {
  consumeOauthState,
  createDeviceSession,
  getDriveAccountForSlot,
  saveOauthState,
  upsertDriveAccount,
  upsertOwner,
} from "./database.js";
import {
  frontendOrigin,
  HttpError,
  isAccountSlot,
  oauthRedirect,
} from "./http.js";

const GOOGLE_AUTH_URL = "https://accounts.google.com/o/oauth2/v2/auth";
const GOOGLE_TOKEN_URL = "https://oauth2.googleapis.com/token";
const GOOGLE_USERINFO_URL = "https://openidconnect.googleapis.com/v1/userinfo";
const OWNER_SCOPES = "openid email";
const DRIVE_FILE_SCOPE = "https://www.googleapis.com/auth/drive.file";
const DRIVE_SCOPES = `${OWNER_SCOPES} ${DRIVE_FILE_SCOPE}`;
const STATE_LIFETIME_MS = 10 * 60 * 1000;
const GOOGLE_TIMEOUT_MS = 20 * 1000;
const TOKEN_PATTERN = /^[a-zA-Z0-9_-]{43}$/;
const encoder = new TextEncoder();

function oauthConfig(env) {
  const clientId = String(env.GOOGLE_CLIENT_ID || "");
  const clientSecret = String(env.GOOGLE_CLIENT_SECRET || "");
  const redirectUri = String(env.OAUTH_REDIRECT_URI || "");
  if (!clientId || !clientSecret || !redirectUri) {
    throw new HttpError(
      503,
      "oauth_unavailable",
      "Google OAuth indisponível no VAULT",
    );
  }
  return { clientId, clientSecret, redirectUri };
}

async function validatePublicKeyJwk(value) {
  if (
    !value ||
    value.kty !== "EC" ||
    value.crv !== "P-256" ||
    typeof value.x !== "string" ||
    typeof value.y !== "string" ||
    !TOKEN_PATTERN.test(value.x) ||
    !TOKEN_PATTERN.test(value.y)
  ) {
    throw new HttpError(
      400,
      "invalid_device_key",
      "Chave do dispositivo inválida",
    );
  }
  const key = { kty: "EC", crv: "P-256", x: value.x, y: value.y, ext: true };
  try {
    await crypto.subtle.importKey(
      "jwk",
      key,
      { name: "ECDSA", namedCurve: "P-256" },
      false,
      ["verify"],
    );
    return key;
  } catch {
    throw new HttpError(
      400,
      "invalid_device_key",
      "Chave do dispositivo inválida",
    );
  }
}

function validateReturn(env, body) {
  const returnUrl = URL.parse(body.returnUrl);
  if (
    !returnUrl ||
    returnUrl.origin !== frontendOrigin(env) ||
    !returnUrl.pathname.endsWith("/oauth-complete.html") ||
    returnUrl.username ||
    returnUrl.password ||
    returnUrl.search ||
    returnUrl.hash ||
    typeof body.completionKey !== "string" ||
    !TOKEN_PATTERN.test(body.completionKey)
  ) {
    throw new HttpError(
      400,
      "invalid_oauth_return",
      "Página de retorno inválida. Atualize o VAULT e tente novamente.",
    );
  }
  return { returnUrl: returnUrl.href, completionKey: body.completionKey };
}

function authorizationUrl({ clientId, redirectUri }, options) {
  return `${GOOGLE_AUTH_URL}?${new URLSearchParams({
    client_id: clientId,
    redirect_uri: redirectUri,
    response_type: "code",
    scope: options.scope,
    state: options.state,
    code_challenge: options.codeChallenge,
    code_challenge_method: "S256",
    access_type: options.offline ? "offline" : "online",
    prompt: options.prompt,
  })}`;
}

async function createState(env, values) {
  const rawState = randomToken(32);
  const { verifier, challenge } = await createPkcePair();
  await saveOauthState(env.DB, {
    ...values,
    rawState,
    codeVerifier: verifier,
    frontendOrigin: frontendOrigin(env),
    expiresAt: Date.now() + STATE_LIFETIME_MS,
  });
  return { rawState, challenge };
}

export async function startOwnerAuthorization(env, body) {
  const devicePublicJwk = await validatePublicKeyJwk(body.publicKeyJwk);
  const returnOptions = validateReturn(env, body);
  const config = oauthConfig(env);
  const { rawState, challenge } = await createState(env, {
    ...returnOptions,
    purpose: "owner",
    devicePublicJwk,
  });
  return {
    expiresIn: STATE_LIFETIME_MS,
    authorizationUrl: authorizationUrl(config, {
      state: rawState,
      codeChallenge: challenge,
      scope: OWNER_SCOPES,
      prompt: "select_account",
      offline: false,
    }),
  };
}

export async function startDriveAuthorization(env, session, body) {
  const legacySlot = String(body.legacySlot || "").toLowerCase();
  if (!isAccountSlot(legacySlot)) {
    throw new HttpError(400, "invalid_legacy_slot", "Slot de conta inválido");
  }
  const returnOptions = validateReturn(env, body);
  const config = oauthConfig(env);
  const { rawState, challenge } = await createState(env, {
    ...returnOptions,
    ownerId: session.owner_id,
    initiatingSessionHash: session.id_hash,
    purpose: "drive",
    legacySlot,
    expectedEmail: String(body.expectedEmail || "")
      .trim()
      .toLowerCase(),
  });
  return {
    expiresIn: STATE_LIFETIME_MS,
    authorizationUrl: authorizationUrl(config, {
      state: rawState,
      codeChallenge: challenge,
      scope: DRIVE_SCOPES,
      prompt: "consent select_account",
      offline: true,
    }),
  };
}

async function exchangeAuthorizationCode(env, code, verifier) {
  const { clientId, clientSecret, redirectUri } = oauthConfig(env);
  let response;
  let tokens;
  try {
    response = await fetch(GOOGLE_TOKEN_URL, {
      method: "POST",
      redirect: "manual",
      signal: AbortSignal.timeout(GOOGLE_TIMEOUT_MS),
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        client_id: clientId,
        client_secret: clientSecret,
        code,
        code_verifier: verifier,
        grant_type: "authorization_code",
        redirect_uri: redirectUri,
      }),
    });
    tokens = await response.json();
  } catch {
    throw new HttpError(
      502,
      "google_token_unavailable",
      "O serviço de autorização do Google está indisponível. Tente novamente.",
    );
  }
  if (
    !response.ok ||
    typeof tokens?.access_token !== "string" ||
    !tokens.access_token
  ) {
    throw new HttpError(
      400,
      "oauth_exchange_failed",
      "O Google recusou a troca do código de autorização. Inicie uma nova tentativa.",
    );
  }
  return tokens;
}

async function fetchGoogleProfile(accessToken) {
  let response;
  let profile;
  try {
    response = await fetch(GOOGLE_USERINFO_URL, {
      redirect: "manual",
      signal: AbortSignal.timeout(GOOGLE_TIMEOUT_MS),
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    profile = await response.json();
  } catch {
    throw new HttpError(
      502,
      "google_profile_unavailable",
      "O serviço de identificação do Google está indisponível. Tente novamente.",
    );
  }
  if (
    !response.ok ||
    typeof profile?.sub !== "string" ||
    !profile.sub ||
    typeof profile.email !== "string" ||
    !profile.email ||
    profile.email_verified !== true
  ) {
    throw new HttpError(
      400,
      "profile_unavailable",
      "Conta Google não identificada",
    );
  }
  return profile;
}

function assertOwner(profile, env) {
  const expectedSub = String(env.VAULT_OWNER_GOOGLE_SUB || "").trim();
  const expectedEmail = String(env.VAULT_OWNER_EMAIL || "")
    .trim()
    .toLowerCase();
  const allowed = expectedSub
    ? profile.sub === expectedSub
    : expectedEmail && profile.email.toLowerCase() === expectedEmail;
  if (!allowed) {
    throw new HttpError(
      403,
      "owner_not_allowed",
      "Esta conta não é proprietária do VAULT",
    );
  }
}

function mapDriveAccount(account) {
  return {
    id: account.id,
    email: account.email,
    friendlyName: account.friendly_name || "",
    legacySlot: account.legacy_slot || "",
    grantedScopes: account.granted_scopes || "",
    createdAt: account.created_at,
    updatedAt: account.updated_at,
    lastTokenAt: account.last_token_at,
    revokedAt: account.revoked_at,
  };
}

async function completeOwnerCallback(env, state, profile) {
  assertOwner(profile, env);
  const owner = await upsertOwner(env.DB, profile);
  const publicKeyJwk = JSON.parse(state.device_public_jwk);
  const deviceSession = await createDeviceSession(
    env.DB,
    owner.id,
    publicKeyJwk,
  );
  return {
    ok: true,
    sessionId: deviceSession.sessionId,
    expiresAt: deviceSession.expiresAt,
    owner: { email: owner.email },
  };
}

async function completeDriveCallback(env, state, tokens, profile) {
  const grantedScopes = tokens.scope ?? DRIVE_SCOPES;
  if (
    typeof grantedScopes !== "string" ||
    !grantedScopes.split(/\s+/).includes(DRIVE_FILE_SCOPE)
  ) {
    throw new HttpError(
      403,
      "drive_scope_missing",
      "Autorize o acesso aos arquivos do Google Drive para conectar a conta.",
    );
  }
  if (typeof tokens.refresh_token !== "string" || !tokens.refresh_token) {
    throw new HttpError(
      400,
      "refresh_token_missing",
      "O Google não forneceu acesso permanente. Remova o acesso antigo do VAULT na Conta Google e tente novamente.",
    );
  }
  const expectedEmail = String(state.expected_email || "").toLowerCase();
  if (expectedEmail && profile.email.toLowerCase() !== expectedEmail) {
    throw new HttpError(
      409,
      "wrong_google_account",
      `A conta escolhida foi ${profile.email}, mas ${state.legacy_slot.toUpperCase()} está configurada como ${state.expected_email}`,
    );
  }
  // A concurrent callback can create the same account before this write.
  // Retry with the persisted ID so the refresh token stays bound to that ID.
  for (let attempt = 0; attempt < 2; attempt++) {
    const occupied = await getDriveAccountForSlot(
      env.DB,
      state.owner_id,
      state.legacy_slot,
    );
    if (occupied && occupied.google_sub !== profile.sub) {
      throw new HttpError(
        409,
        "slot_already_connected",
        `${state.legacy_slot.toUpperCase()} já está ligada a outra Conta Google`,
      );
    }
    const existing = await env.DB.prepare(
      "SELECT id FROM drive_accounts WHERE owner_id = ? AND google_sub = ?",
    )
      .bind(state.owner_id, profile.sub)
      .first();
    const accountId = existing?.id || crypto.randomUUID();
    const keyVersion = 1;
    const encrypted = await encryptRefreshToken(
      tokens.refresh_token,
      env.TOKEN_ENCRYPTION_KEY,
      {
        ownerId: state.owner_id,
        accountId,
        keyVersion,
      },
    );
    const account = await upsertDriveAccount(env.DB, {
      id: accountId,
      ownerId: state.owner_id,
      googleSub: profile.sub,
      email: profile.email,
      legacySlot: state.legacy_slot,
      ciphertext: encrypted.ciphertext,
      iv: encrypted.iv,
      keyVersion,
      grantedScopes,
      initiatingSessionHash: state.initiating_session_hash,
    });
    if (account) return { ok: true, account: mapDriveAccount(account) };
  }
  throw new HttpError(
    409,
    "drive_authorization_interrupted",
    "A sessão ou a conta mudou durante a autorização. Inicie uma nova tentativa.",
  );
}

export async function completeAuthorizationCallback(request, env) {
  const url = new URL(request.url);
  const rawState = url.searchParams.get("state") || "";
  if (
    !TOKEN_PATTERN.test(rawState) ||
    url.searchParams.getAll("state").length !== 1
  ) {
    throw new HttpError(
      400,
      "invalid_state",
      "Autorização inválida ou expirada. Inicie uma nova tentativa no VAULT.",
    );
  }
  const state = await consumeOauthState(env.DB, rawState);
  const { returnUrl, completionKey } = validateReturn(env, {
    returnUrl: state.return_url,
    completionKey: state.completion_key,
  });
  let result;
  try {
    const googleError = url.searchParams.get("error");
    if (googleError === "access_denied") {
      throw new HttpError(
        400,
        "oauth_cancelled",
        "A autorização do Google foi cancelada ou recusada.",
      );
    }
    if (googleError) {
      throw new HttpError(
        400,
        "google_authorization_failed",
        "O Google não concluiu a autorização.",
      );
    }
    const code = url.searchParams.get("code");
    if (!code || url.searchParams.getAll("code").length !== 1) {
      throw new HttpError(
        400,
        "oauth_code_missing",
        "O Google não retornou um código de autorização válido.",
      );
    }
    if (!/^[a-zA-Z0-9._~-]{43,128}$/.test(state.code_verifier)) {
      throw new HttpError(
        400,
        "invalid_pkce",
        "Autorização inválida. Inicie uma nova tentativa no VAULT.",
      );
    }
    const tokens = await exchangeAuthorizationCode(
      env,
      code,
      state.code_verifier,
    );
    const profile = await fetchGoogleProfile(tokens.access_token);
    result =
      state.purpose === "owner"
        ? await completeOwnerCallback(env, state, profile)
        : await completeDriveCallback(env, state, tokens, profile);
  } catch (error) {
    result = {
      ok: false,
      error:
        error instanceof HttpError
          ? { code: error.code, message: error.message }
          : {
              code: "oauth_failed",
              message: "Não foi possível concluir a conexão no VAULT.",
            },
    };
  }
  // The returning browser relays only the ciphertext. The initiating page
  // retains the decryption key it sent in the start request.
  const key = await crypto.subtle.importKey(
    "raw",
    base64UrlDecode(completionKey),
    "AES-GCM",
    false,
    ["encrypt"],
  );
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ciphertext = await crypto.subtle.encrypt(
    {
      name: "AES-GCM",
      iv,
      additionalData: encoder.encode(`${state.purpose}:${rawState}`),
    },
    key,
    encoder.encode(JSON.stringify(result)),
  );
  const target = new URL(returnUrl);
  target.hash = new URLSearchParams({
    channel: await sha256(completionKey),
    state: rawState,
    iv: base64UrlEncode(iv),
    result: base64UrlEncode(new Uint8Array(ciphertext)),
  });
  return oauthRedirect(target.href);
}

export { mapDriveAccount };
