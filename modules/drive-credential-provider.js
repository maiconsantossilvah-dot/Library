const AUTH_DB_NAME = "vault-persistent-auth-v1";
const AUTH_STORE_NAME = "device";
const AUTH_DEVICE_KEY = "primary";
const SESSION_STORAGE_KEY = "vault_persistent_session_v1";
const OAUTH_STATE_PATTERN = /^[a-zA-Z0-9_-]{43}$/;

const encoder = new TextEncoder();
const decoder = new TextDecoder();

function bytesToBase64Url(bytes) {
  let binary = "";
  for (let offset = 0; offset < bytes.length; offset += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + 0x8000));
  }
  return btoa(binary)
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/g, "");
}

function base64UrlToBytes(value) {
  return Uint8Array.from(
    atob(value.replace(/-/g, "+").replace(/_/g, "/")),
    (character) => character.charCodeAt(0),
  );
}

async function sha256(value) {
  const bytes = typeof value === "string" ? encoder.encode(value) : value;
  return bytesToBase64Url(
    new Uint8Array(await crypto.subtle.digest("SHA-256", bytes)),
  );
}

function openAuthDatabase() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(AUTH_DB_NAME, 1);
    request.onupgradeneeded = () => {
      if (!request.result.objectStoreNames.contains(AUTH_STORE_NAME)) {
        request.result.createObjectStore(AUTH_STORE_NAME);
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function readDeviceKey() {
  const db = await openAuthDatabase();
  try {
    return await new Promise((resolve, reject) => {
      const request = db
        .transaction(AUTH_STORE_NAME, "readonly")
        .objectStore(AUTH_STORE_NAME)
        .get(AUTH_DEVICE_KEY);
      request.onsuccess = () => resolve(request.result || null);
      request.onerror = () => reject(request.error);
    });
  } finally {
    db.close();
  }
}

async function storeDeviceKey(candidate) {
  const db = await openAuthDatabase();
  try {
    return await new Promise((resolve, reject) => {
      const transaction = db.transaction(AUTH_STORE_NAME, "readwrite");
      const store = transaction.objectStore(AUTH_STORE_NAME);
      const request = store.get(AUTH_DEVICE_KEY);
      let device;
      request.onsuccess = () => {
        device = request.result || candidate;
        if (!request.result) store.add(device, AUTH_DEVICE_KEY);
      };
      transaction.oncomplete = () => resolve(device);
      transaction.onabort = () => reject(transaction.error);
    });
  } finally {
    db.close();
  }
}

async function createDeviceKey() {
  const generated = await crypto.subtle.generateKey(
    { name: "ECDSA", namedCurve: "P-256" },
    false,
    ["sign", "verify"],
  );
  const publicKeyJwk = await crypto.subtle.exportKey(
    "jwk",
    generated.publicKey,
  );
  return storeDeviceKey({ privateKey: generated.privateKey, publicKeyJwk });
}

async function deviceKey() {
  return (await readDeviceKey()) || createDeviceKey();
}

async function responsePayload(response) {
  if (response.status === 204) return null;
  const type = response.headers.get("content-type") || "";
  return type.includes("application/json") ? response.json() : response.text();
}

function apiError(payload, fallback) {
  return authorizationError(
    payload?.error?.code || "request_failed",
    payload?.error?.message || fallback,
  );
}

function authorizationError(code, message) {
  const error = new Error(message);
  error.code = code;
  return error;
}

function waitForAuthorization(
  channel,
  key,
  state,
  purpose,
  timeoutMs,
  navigate,
) {
  return new Promise((resolve, reject) => {
    const finish = (callback, value) => {
      clearTimeout(timeout);
      channel.onmessage = null;
      callback(value);
    };
    const timeout = setTimeout(() => {
      finish(
        reject,
        authorizationError(
          "popup_timeout",
          "A autorização não retornou ao VAULT. Se fechou a janela do Google, inicie uma nova tentativa.",
        ),
      );
    }, timeoutMs);
    channel.onmessage = async ({ data }) => {
      if (data?.type !== "result" || data.state !== state) return;
      let payload;
      try {
        const bytes = await crypto.subtle.decrypt(
          {
            name: "AES-GCM",
            iv: base64UrlToBytes(data.iv),
            additionalData: encoder.encode(`${purpose}:${state}`),
          },
          key,
          base64UrlToBytes(data.result),
        );
        payload = JSON.parse(decoder.decode(bytes));
      } catch {
        return; // Ignore unauthenticated messages, including ones mimicking this attempt.
      }
      if (channel.onmessage !== onMessage) return;
      if (payload?.ok === true) finish(resolve, payload);
      else finish(reject, apiError(payload, "Autorização não concluída"));
    };
    const onMessage = channel.onmessage;
    try {
      navigate();
    } catch {
      finish(
        reject,
        authorizationError(
          "popup_navigation_failed",
          "Não foi possível abrir a autorização do Google",
        ),
      );
    }
  });
}

export class PersistentDriveCredentialProvider {
  constructor({ apiBase, fetchImpl } = {}) {
    const parsed = new URL(apiBase);
    const local = ["localhost", "127.0.0.1"].includes(parsed.hostname);
    if (
      parsed.protocol !== "https:" &&
      !(local && parsed.protocol === "http:")
    ) {
      throw new Error("A API de autenticação precisa usar HTTPS");
    }
    this.apiBase = parsed.origin;
    this.fetchImpl =
      fetchImpl || ((...arguments_) => globalThis.fetch(...arguments_));
    this.sessionId = localStorage.getItem(SESSION_STORAGE_KEY) || "";
  }

  async signedFetch(path, { method = "GET", body, signal } = {}) {
    const sessionId = this.sessionId;
    if (!sessionId) {
      const error = new Error("Entre no VAULT para continuar");
      error.code = "session_required";
      throw error;
    }
    const url = new URL(path, this.apiBase);
    const serializedBody = body === undefined ? "" : JSON.stringify(body);
    const timestamp = String(Date.now());
    const nonce = crypto.randomUUID();
    const payload = [
      method.toUpperCase(),
      `${url.pathname}${url.search}`,
      await sha256(encoder.encode(serializedBody)),
      timestamp,
      nonce,
    ].join("\n");
    const { privateKey } = await deviceKey();
    const signature = bytesToBase64Url(
      new Uint8Array(
        await crypto.subtle.sign(
          { name: "ECDSA", hash: "SHA-256" },
          privateKey,
          encoder.encode(payload),
        ),
      ),
    );
    const response = await this.fetchImpl(url, {
      method,
      signal,
      redirect: "error",
      headers: {
        ...(body === undefined ? {} : { "Content-Type": "application/json" }),
        "X-Vault-Session": sessionId,
        "X-Vault-Timestamp": timestamp,
        "X-Vault-Nonce": nonce,
        "X-Vault-Signature": signature,
      },
      ...(body === undefined ? {} : { body: serializedBody }),
    });
    const result = await responsePayload(response);
    if (!response.ok) {
      if (
        response.status === 401 &&
        ["session_expired", "invalid_session_proof"].includes(
          result?.error?.code,
        )
      )
        this.clearSession(sessionId);
      throw apiError(result, `Falha ${response.status} na API do VAULT`);
    }
    return result;
  }

  clearSession(sessionId = this.sessionId) {
    if (this.sessionId !== sessionId) return;
    this.sessionId = "";
    if (localStorage.getItem(SESSION_STORAGE_KEY) === sessionId) {
      localStorage.removeItem(SESSION_STORAGE_KEY);
    }
  }

  async getSession() {
    if (!this.sessionId) return { authenticated: false };
    try {
      return await this.signedFetch("/api/session");
    } catch (error) {
      if (["session_expired", "invalid_session_proof"].includes(error.code)) {
        return { authenticated: false };
      }
      throw error;
    }
  }

  openPopup() {
    const popup = window.open(
      "about:blank",
      "_blank",
      "popup,width=560,height=720",
    );
    if (!popup) {
      const error = new Error("O navegador bloqueou a janela do Google");
      error.code = "popup_failed_to_open";
      throw error;
    }
    return popup;
  }

  async withAuthorization(operation) {
    const popup = this.openPopup();
    let channel;
    let navigated = false;
    try {
      popup.opener = null;
      const keyBytes = crypto.getRandomValues(new Uint8Array(32));
      const completionKey = bytesToBase64Url(keyBytes);
      const returnUrl = new URL("./oauth-complete.html", window.location.href)
        .href;
      const key = await crypto.subtle.importKey(
        "raw",
        keyBytes,
        "AES-GCM",
        false,
        ["decrypt"],
      );
      channel = new BroadcastChannel(
        `vault-oauth:${await sha256(completionKey)}`,
      );
      const authorize = async (purpose, start) => {
        const signal = AbortSignal.timeout(30_000);
        let result;
        let authorization;
        try {
          result = await start({ completionKey, returnUrl }, signal);
        } catch (error) {
          if (signal.aborted) {
            throw authorizationError(
              "oauth_start_timeout",
              "O Worker demorou para iniciar a autorização.",
            );
          }
          if (error instanceof TypeError) {
            throw authorizationError(
              "oauth_worker_unreachable",
              "Não foi possível acessar o Worker de autenticação.",
            );
          }
          throw error;
        }
        try {
          authorization = new URL(result?.authorizationUrl);
        } catch {
          throw authorizationError(
            "invalid_oauth_start",
            "Resposta de autorização incompatível. Atualize o VAULT e o Worker.",
          );
        }
        const state = authorization?.searchParams.get("state");
        if (
          authorization?.origin !== "https://accounts.google.com" ||
          authorization.pathname !== "/o/oauth2/v2/auth" ||
          !OAUTH_STATE_PATTERN.test(state || "") ||
          !Number.isInteger(result.expiresIn) ||
          result.expiresIn <= 0 ||
          result.expiresIn > 600_000
        ) {
          throw authorizationError(
            "invalid_oauth_start",
            "Resposta de autorização incompatível. Atualize o VAULT e o Worker.",
          );
        }
        // A callback that claims state just before it expires can still be
        // exchanging the code and loading the profile.
        return waitForAuthorization(
          channel,
          key,
          state,
          purpose,
          result.expiresIn + 45_000,
          () => {
            if (navigated) {
              channel.postMessage({
                type: "navigate",
                url: authorization.href,
              });
            } else {
              popup.location.replace(authorization.href);
              navigated = true;
            }
          },
        );
      };
      return await operation(authorize);
    } finally {
      if (navigated) channel.postMessage({ type: "close" });
      else popup.close();
      channel?.close();
    }
  }

  async loginOwner(authorize = null) {
    const current = await this.getSession();
    if (current.authenticated) return current;
    if (!authorize)
      return this.withAuthorization((start) => this.authorizeOwner(start));
    return this.authorizeOwner(authorize);
  }

  async authorizeOwner(authorize) {
    const { publicKeyJwk } = await deviceKey();
    const result = await authorize("owner", async (returnOptions, signal) => {
      const response = await this.fetchImpl(
        new URL("/api/auth/owner/start", this.apiBase),
        {
          method: "POST",
          signal,
          redirect: "error",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ ...returnOptions, publicKeyJwk }),
        },
      );
      const payload = await responsePayload(response);
      if (!response.ok)
        throw apiError(payload, "Não foi possível iniciar o login");
      return payload;
    });
    if (typeof result.sessionId !== "string" || !result.sessionId) {
      throw authorizationError(
        "invalid_oauth_session",
        "O Worker não retornou uma sessão válida.",
      );
    }
    localStorage.setItem(SESSION_STORAGE_KEY, result.sessionId);
    this.sessionId = result.sessionId;
    return {
      authenticated: true,
      owner: result.owner,
      expiresAt: result.expiresAt,
    };
  }

  async listAccounts() {
    const result = await this.signedFetch("/api/drive/accounts");
    return result.accounts || [];
  }

  async connectAccount({ legacySlot, expectedEmail = "" }) {
    return this.withAuthorization(async (authorize) => {
      await this.loginOwner(authorize);
      const existing = (await this.listAccounts()).find(
        (account) => account.legacySlot === legacySlot && !account.revokedAt,
      );
      if (existing) return existing;
      const result = await authorize("drive", (returnOptions, signal) =>
        this.signedFetch("/api/drive/accounts/connect", {
          method: "POST",
          body: { ...returnOptions, legacySlot, expectedEmail },
          signal,
        }),
      );
      return result.account;
    });
  }

  async getAccessToken(accountId) {
    return this.signedFetch(
      `/api/drive/accounts/${encodeURIComponent(accountId)}/access-token`,
      { method: "POST", body: {} },
    );
  }

  async updateAccount(accountId, changes) {
    const result = await this.signedFetch(
      `/api/drive/accounts/${encodeURIComponent(accountId)}`,
      { method: "PATCH", body: changes },
    );
    return result.account;
  }

  async disconnectAccount(accountId) {
    await this.signedFetch(
      `/api/drive/accounts/${encodeURIComponent(accountId)}`,
      { method: "DELETE" },
    );
  }

  async logout() {
    const sessionId = this.sessionId;
    if (sessionId) {
      try {
        await this.signedFetch("/api/session/logout", {
          method: "POST",
          body: {},
        });
      } finally {
        this.clearSession(sessionId);
      }
    }
  }
}
