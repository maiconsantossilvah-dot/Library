import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { IDBFactory } from "fake-indexeddb";
import { PersistentDriveCredentialProvider } from "../modules/drive-credential-provider.js";
import { GoogleDriveManager } from "../modules/google-drive.js";

const relayScript = readFileSync(
  new URL("../oauth-complete.js", import.meta.url),
  "utf8",
);
const encoder = new TextEncoder();

function browser(t, navigate) {
  function setGlobal(name, value) {
    const previous = Object.getOwnPropertyDescriptor(globalThis, name);
    Object.defineProperty(globalThis, name, {
      configurable: true,
      writable: true,
      value,
    });
    t.after(() => {
      if (previous) Object.defineProperty(globalThis, name, previous);
      else delete globalThis[name];
    });
  }
  const values = new Map();
  const opened = [];
  const history = [];
  let blankClosed = 0;
  let relayClosed;
  const finished = new Promise((resolve) => {
    relayClosed = resolve;
  });
  setGlobal("localStorage", {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, value),
    removeItem: (key) => values.delete(key),
  });
  setGlobal("indexedDB", new IDBFactory());
  const app = {
    location: new URL("https://example.github.io/Library/"),
    open: (_url, target) => {
      const popup = {
        location: { replace: (url) => navigate(url) },
        get closed() {
          assert.fail("COOP can report an open popup as closed");
        },
        close() {
          blankClosed++;
        },
      };
      opened.push({ target, popup });
      return popup;
    },
  };
  setGlobal("window", app);
  const channels = [];
  t.after(() => channels.forEach((channel) => channel.close()));
  return {
    opened,
    values,
    history,
    finished,
    get blankClosed() {
      return blankClosed;
    },
    relay(url) {
      const window = {
        location: { href: url.href, hash: url.hash, replace: navigate },
        history: { replaceState: (_state, _title, path) => history.push(path) },
        close: relayClosed,
      };
      window.top = window;
      runInNewContext(relayScript, {
        window,
        URL,
        URLSearchParams,
        document: { getElementById: () => ({ addEventListener() {} }) },
        BroadcastChannel: class extends BroadcastChannel {
          constructor(name) {
            super(name);
            channels.push(this);
          }
        },
      });
    },
  };
}

async function encryptReturn(options, state, purpose, payload) {
  const key = await crypto.subtle.importKey(
    "raw",
    Buffer.from(options.completionKey, "base64url"),
    "AES-GCM",
    false,
    ["encrypt"],
  );
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const data = await crypto.subtle.encrypt(
    {
      name: "AES-GCM",
      iv,
      additionalData: encoder.encode(`${purpose}:${state}`),
    },
    key,
    encoder.encode(JSON.stringify(payload)),
  );
  const url = new URL(options.returnUrl);
  url.hash = new URLSearchParams({
    channel: Buffer.from(
      await crypto.subtle.digest(
        "SHA-256",
        encoder.encode(options.completionKey),
      ),
    ).toString("base64url"),
    state,
    iv: Buffer.from(iv).toString("base64url"),
    result: Buffer.from(data).toString("base64url"),
  });
  return url;
}

test(
  "o retorno isolado por COOP conclui login e Drive no mesmo pop-up",
  { timeout: 3000 },
  async (t) => {
    const account = { id: "drive-27", legacySlot: "ac27" };
    const sessionId = "test-session-id";
    const starts = new Map();
    const verifiedKey = [];
    let popupResult;
    const simulated = browser(t, (url) => {
      const { state, options, purpose, payload } = starts.get(
        new URL(url).searchParams.get("state"),
      );
      popupResult = (async () => {
        const invalid = await encryptReturn(options, state, purpose, {
          ok: false,
          error: { code: "forged" },
        });
        const fragment = new URLSearchParams(invalid.hash.slice(1));
        fragment.set("result", Buffer.alloc(32).toString("base64url"));
        const channel = new BroadcastChannel(
          `vault-oauth:${fragment.get("channel")}`,
        );
        channel.postMessage({
          type: "result",
          state: "B".repeat(43),
          iv: fragment.get("iv"),
          result: fragment.get("result"),
        });
        channel.postMessage({
          type: "result",
          state,
          iv: fragment.get("iv"),
          result: fragment.get("result"),
        });
        channel.close();
        if (purpose === "owner")
          await new Promise((resolve) => setTimeout(resolve, 550));
        simulated.relay(await encryptReturn(options, state, purpose, payload));
      })();
    });
    const fetchImpl = async (url, request) => {
      if (
        url.pathname === "/api/drive/accounts" ||
        url.pathname === "/api/session"
      ) {
        assert.equal(request.headers["X-Vault-Session"], sessionId);
        assert.ok(request.headers["X-Vault-Signature"]);
        return Response.json(
          url.pathname === "/api/session"
            ? { authenticated: true }
            : { accounts: [] },
        );
      }
      const options = JSON.parse(request.body);
      assert.equal(
        options.returnUrl,
        "https://example.github.io/Library/oauth-complete.html",
      );
      const purpose =
        url.pathname === "/api/auth/owner/start" ? "owner" : "drive";
      const state = (purpose === "owner" ? "A" : "C").repeat(43);
      if (purpose === "drive") {
        assert.equal(request.headers["X-Vault-Session"], sessionId);
        assert.equal(options.legacySlot, "ac27");
      } else {
        verifiedKey.push(options.publicKeyJwk);
      }
      const payload =
        purpose === "owner" ? { ok: true, sessionId } : { ok: true, account };
      starts.set(state, { purpose, state, options, payload });
      return Response.json({
        authorizationUrl: `https://accounts.google.com/o/oauth2/v2/auth?state=${state}`,
        expiresIn: 600_000,
      });
    };
    const provider = new PersistentDriveCredentialProvider({
      apiBase: "https://vault-auth.example.workers.dev",
      fetchImpl,
    });
    assert.deepEqual(
      await provider.connectAccount({ legacySlot: "ac27" }),
      account,
    );
    await popupResult;
    await simulated.finished;
    assert.equal(simulated.opened.length, 1);
    assert.equal(simulated.opened[0].popup.opener, null);
    assert.equal(simulated.blankClosed, 0);
    assert.equal(verifiedKey[0].crv, "P-256");
    assert.deepEqual(simulated.history, [
      "https://example.github.io/Library/oauth-complete.html",
      "https://example.github.io/Library/oauth-complete.html",
    ]);
    const reloaded = new PersistentDriveCredentialProvider({
      apiBase: "https://vault-auth.example.workers.dev",
      fetchImpl,
    });
    assert.deepEqual(await reloaded.getSession(), { authenticated: true });
  },
);

test(
  "um erro autenticado do callback encerra a tentativa sem gravar sessão",
  { timeout: 3000 },
  async (t) => {
    const state = "A".repeat(43);
    let options;
    let delivered;
    const simulated = browser(t, () => {
      delivered = encryptReturn(options, state, "owner", {
        ok: false,
        error: { code: "oauth_cancelled", message: "Autorização cancelada" },
      }).then((url) => simulated.relay(url));
    });
    const provider = new PersistentDriveCredentialProvider({
      apiBase: "https://vault-auth.example.workers.dev",
      fetchImpl: async (_url, request) => {
        options = JSON.parse(request.body);
        return Response.json({
          authorizationUrl: `https://accounts.google.com/o/oauth2/v2/auth?state=${state}`,
          expiresIn: 600_000,
        });
      },
    });
    await assert.rejects(provider.loginOwner(), { code: "oauth_cancelled" });
    await delivered;
    await simulated.finished;
    assert.equal(simulated.values.size, 0);
  },
);

test("um backend sem o protocolo de retorno falha antes de navegar", async (t) => {
  const simulated = browser(t, () =>
    assert.fail("Outdated callback must not be opened"),
  );
  const provider = new PersistentDriveCredentialProvider({
    apiBase: "https://vault-auth.example.workers.dev",
    fetchImpl: async () =>
      Response.json({
        authorizationUrl: `https://accounts.google.com/o/oauth2/v2/auth?state=${"A".repeat(43)}`,
      }),
  });
  await assert.rejects(provider.loginOwner(), { code: "invalid_oauth_start" });
  assert.equal(simulated.blankClosed, 1);
});

test("ausência de callback expira após a janela completa do state", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  let openedGoogle;
  const navigation = new Promise((resolve) => {
    openedGoogle = resolve;
  });
  const simulated = browser(t, openedGoogle);
  const provider = new PersistentDriveCredentialProvider({
    apiBase: "https://vault-auth.example.workers.dev",
    fetchImpl: async () =>
      Response.json({
        authorizationUrl: `https://accounts.google.com/o/oauth2/v2/auth?state=${"A".repeat(43)}`,
        expiresIn: 600_000,
      }),
  });
  const attempt = provider.loginOwner();
  const outcome = assert.rejects(attempt, { code: "popup_timeout" });
  await navigation;
  const pending = Symbol();
  t.mock.timers.tick(600_000);
  assert.equal(
    await Promise.race([attempt, Promise.resolve(pending)]),
    pending,
  );
  t.mock.timers.tick(45_000);
  await outcome;
  assert.equal(simulated.blankClosed, 0);
  assert.equal(simulated.values.size, 0);
});

test("logins concorrentes no mesmo dispositivo conservam a mesma chave pública", async (t) => {
  const simulated = browser(t, () => assert.fail("No OAuth URL was supplied"));
  const keys = [];
  const fetchImpl = async (_url, request) => {
    keys.push(JSON.parse(request.body).publicKeyJwk);
    return Response.json({});
  };
  const options = {
    apiBase: "https://vault-auth.example.workers.dev",
    fetchImpl,
  };
  const attempts = await Promise.allSettled([
    new PersistentDriveCredentialProvider(options).loginOwner(),
    new PersistentDriveCredentialProvider(options).loginOwner(),
  ]);
  assert.ok(
    attempts.every(({ reason }) => reason?.code === "invalid_oauth_start"),
  );
  assert.equal(keys.length, 2);
  assert.deepEqual(keys[0], keys[1]);
  assert.equal(simulated.blankClosed, 2);
});

test("provider chama o fetch nativo com o receptor global correto", async () => {
  const originalFetch = globalThis.fetch;
  const originalIndexedDb = globalThis.indexedDB;
  const originalLocalStorage = globalThis.localStorage;
  const values = new Map([["vault_persistent_session_v1", "session-id"]]);
  globalThis.localStorage = {
    getItem: (key) => values.get(key) || null,
    setItem: (key, value) => values.set(key, value),
    removeItem: (key) => values.delete(key),
  };
  globalThis.indexedDB = new IDBFactory();
  let receiver;
  globalThis.fetch = function () {
    receiver = this;
    return Promise.resolve(
      new Response(JSON.stringify({ authenticated: true }), {
        status: 200,
        headers: { "content-type": "application/json" },
      }),
    );
  };
  try {
    const provider = new PersistentDriveCredentialProvider({
      apiBase: "https://vault-auth.example.workers.dev",
    });
    await provider.getSession();
    assert.equal(receiver, globalThis);
  } finally {
    globalThis.fetch = originalFetch;
    globalThis.indexedDB = originalIndexedDb;
    globalThis.localStorage = originalLocalStorage;
  }
});

function persistentManager(provider) {
  const manager = new GoogleDriveManager({
    accounts: [
      { slot: "ac1", email: "vault@example.com", persistentId: "remote-1" },
    ],
  });
  manager.credentialProvider = provider;
  manager.getAccount("ac1").persistentAvailable = true;
  return manager;
}

test("renovação concorrente pede somente um access token ao backend", async () => {
  let calls = 0;
  const manager = persistentManager({
    getAccessToken: async () => {
      calls += 1;
      await new Promise((resolve) => setTimeout(resolve, 5));
      return { accessToken: "fresh-token", expiresAt: Date.now() + 3_600_000 };
    },
  });
  const sessions = await Promise.all([
    manager.getValidSession("ac1"),
    manager.getValidSession("ac1"),
    manager.getValidSession("ac1"),
  ]);
  assert.equal(calls, 1);
  assert.ok(sessions.every((session) => session.accessToken === "fresh-token"));
});

test("401 do Drive renova uma vez e repete a operação", async () => {
  const originalFetch = globalThis.fetch;
  const tokens = [];
  let tokenCalls = 0;
  let driveCalls = 0;
  const manager = persistentManager({
    getAccessToken: async () => ({
      accessToken: `token-${++tokenCalls}`,
      expiresAt: Date.now() + 3_600_000,
    }),
  });
  globalThis.fetch = async (_url, options) => {
    driveCalls += 1;
    tokens.push(new Headers(options.headers).get("Authorization"));
    if (driveCalls === 1) {
      return new Response(JSON.stringify({ error: { message: "expired" } }), {
        status: 401,
        headers: { "content-type": "application/json" },
      });
    }
    return new Response(JSON.stringify({ files: [] }), {
      status: 200,
      headers: { "content-type": "application/json" },
    });
  };
  try {
    const result = await manager.request("ac1", "https://drive.example/files");
    assert.deepEqual(result, { files: [] });
    assert.equal(tokenCalls, 2);
    assert.deepEqual(tokens, ["Bearer token-1", "Bearer token-2"]);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("restauração associa contas persistentes aos slots legados", async () => {
  const manager = persistentManager({
    getSession: async () => ({ authenticated: true }),
    listAccounts: async () => [
      {
        id: "remote-1",
        email: "persistente@example.com",
        friendlyName: "Fotos pessoais",
        legacySlot: "ac1",
        updatedAt: Date.now(),
        revokedAt: null,
      },
    ],
  });
  await manager.restorePersistentConnections();
  assert.equal(manager.isConnected("ac1"), true);
  assert.equal(manager.getAccount("ac1").email, "persistente@example.com");
  assert.equal(manager.getAccount("ac1").friendlyName, "Fotos pessoais");
});

test("contas crescem além de Ac4 sem recriar cartões legados vazios", async () => {
  const changes = [];
  const manager = new GoogleDriveManager({
    accounts: [
      { slot: "ac1", email: "principal@example.com" },
      { slot: "ac2" },
      { slot: "ac3" },
      { slot: "ac4" },
    ],
    onAccountsChange: async (accounts) => changes.push(accounts),
  });

  assert.deepEqual(
    manager.getAccounts().map((account) => account.slot),
    ["ac1"],
  );
  const fifth = await manager.addAccount();
  const sixth = await manager.addAccount();
  assert.equal(fifth.slot, "ac5");
  assert.equal(sixth.slot, "ac6");
  assert.equal(manager.getAccountSequence(), "6");
  assert.equal(changes.length, 2);
});

test("restauração inclui contas dinâmicas existentes apenas no backend", async () => {
  const manager = new GoogleDriveManager({
    accounts: [{ slot: "ac1", email: "principal@example.com" }],
  });
  manager.credentialProvider = {
    getSession: async () => ({ authenticated: true }),
    listAccounts: async () => [
      {
        id: "remote-12",
        email: "arquivo@example.com",
        friendlyName: "Arquivo",
        legacySlot: "ac12",
        updatedAt: Date.now(),
        revokedAt: null,
      },
    ],
  };

  await manager.restorePersistentConnections();
  assert.equal(manager.isConnected("ac12"), true);
  assert.equal(manager.getAccount("ac12").email, "arquivo@example.com");
  assert.equal(manager.getAccountSequence(), "12");
});
