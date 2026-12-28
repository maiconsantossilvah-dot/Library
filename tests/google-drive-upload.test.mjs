import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { hashBrowserFile } from "../modules/file-hash.js";
import { createByteLimiter } from "../modules/async-queue.js";
import { GoogleDriveManager } from "../modules/google-drive.js";

function connectedManager(onSessionInvalid) {
  const manager = new GoogleDriveManager({ onSessionInvalid });
  manager.sessions.set("ac1", {
    accessToken: "test-token",
    expiresAt: Date.now() + 3_600_000,
  });
  return manager;
}

function mockXhr(status = 200, response = { id: "drive-file" }) {
  const original = globalThis.XMLHttpRequest;
  const requests = [];
  globalThis.XMLHttpRequest = class {
    constructor() {
      this.headers = {};
      this.upload = {};
      requests.push(this);
    }
    open(method, url) {
      this.method = method;
      this.url = url;
    }
    setRequestHeader(name, value) {
      this.headers[name] = value;
    }
    send(body) {
      this.body = body;
      queueMicrotask(() => {
        this.status = status;
        this.responseText = JSON.stringify(
          status >= 200 && status < 300 && response.size === undefined
            ? { ...response, size: String(body.size) }
            : response,
        );
        this.upload.onprogress?.({
          lengthComputable: true,
          loaded: body.size,
          total: body.size,
        });
        this.onload();
      });
    }
  };
  return {
    requests,
    restore: () => (globalThis.XMLHttpRequest = original),
  };
}

test("arquivo pequeno envia os bytes por sessão retomável", async () => {
  const originalFetch = globalThis.fetch;
  const xhr = mockXhr();
  let initiation;
  globalThis.fetch = async (url, options) => {
    initiation = { url, options };
    return new Response(null, {
      status: 200,
      headers: { location: "https://upload.example/session" },
    });
  };
  try {
    const manager = connectedManager();
    const file = new Blob(["imagem de teste"], { type: "image/png" });
    file.name = "pagina.png";
    const progress = [];
    const saved = await manager.uploadFile("ac1", file, "pasta", {
      onProgress: (loaded, total) => progress.push([loaded, total]),
    });
    assert.equal(saved.id, "drive-file");
    assert.equal(xhr.requests.length, 1);
    assert.match(initiation.url, /uploadType=resumable/);
    assert.deepEqual(JSON.parse(initiation.options.body), {
      name: "pagina.png",
      mimeType: "image/png",
      parents: ["pasta"],
    });
    const request = xhr.requests[0];
    assert.equal(request.method, "PUT");
    assert.equal(request.body, file);
    assert.equal(await request.body.text(), "imagem de teste");
    assert.deepEqual(progress, [[file.size, file.size]]);
  } finally {
    globalThis.fetch = originalFetch;
    xhr.restore();
  }
});

test("retentativa com ID reservado recupera o envio confirmado pelo Drive", async (t) => {
  const manager = connectedManager();
  const file = new File(["conteúdo"], "arquivo.txt", { type: "text/plain" });
  const methods = [];
  t.mock.method(globalThis, "fetch", async (url, options) => {
    const path = new URL(url).pathname;
    methods.push([path, options.method || "GET"]);
    if (path.endsWith("/generateIds"))
      return Response.json({ ids: ["reservado"] });
    if (options.method === "POST") {
      assert.equal(JSON.parse(options.body).id, "reservado");
      return Response.json(
        { error: { message: "Já existe" } },
        { status: 409 },
      );
    }
    return Response.json({ id: "reservado", size: String(file.size) });
  });
  const fileId = await manager.reserveFileId("ac1");
  const uploaded = await manager.uploadFile("ac1", file, "pasta", { fileId });
  assert.equal(uploaded.id, "reservado");
  assert.deepEqual(methods, [
    ["/drive/v3/files/generateIds", "GET"],
    ["/upload/drive/v3/files", "POST"],
    ["/drive/v3/files/reservado", "GET"],
  ]);
});

test("queda durante o envio aguarda a conexão e consulta a mesma sessão antes de reenviar", async (t) => {
  const manager = connectedManager();
  const file = new File(["abcdef"], "pagina.txt");
  const session = "https://upload.example/session";
  const requests = [];
  t.mock.method(globalThis, "fetch", async (url, options) => {
    if (options.method === "POST") {
      requests.push("nova sessão");
      return new Response(null, { headers: { location: session } });
    }
    requests.push("consulta");
    assert.equal(url, session);
    assert.equal(options.headers["Content-Range"], "bytes */6");
    return new Response(null, { status: 308, headers: { range: "bytes=0-2" } });
  });
  const originalXHR = globalThis.XMLHttpRequest;
  t.after(() => { globalThis.XMLHttpRequest = originalXHR; });
  globalThis.XMLHttpRequest = class {
    upload = {};
    headers = {};
    open(method, url) {
      assert.equal(method, "PUT");
      assert.equal(url, session);
    }
    setRequestHeader(name, value) {
      this.headers[name] = value;
    }
    send(blob) {
      requests.push([this.headers["Content-Range"], blob.size]);
      if (blob.size === file.size) this.onerror();
      else {
        this.status = 200;
        this.responseText = JSON.stringify({ id: "reserved", size: file.size });
        this.onload();
      }
      this.onloadend();
    }
  };

  const waiting = Promise.withResolvers();
  const online = Promise.withResolvers();
  const upload = manager.uploadFile("ac1", file, "pasta", {
    fileId: "reserved",
    retryDelay: () => {
      waiting.resolve();
      return online.promise;
    },
  });
  await waiting.promise;
  assert.deepEqual(requests, ["nova sessão", [undefined, 6]]);
  online.resolve();
  assert.equal((await upload).id, "reserved");
  assert.deepEqual(requests, ["nova sessão", [undefined, 6], "consulta", ["bytes 3-5/6", 3]]);
});

test("cópia entre contas solicita e envia um trecho por vez", async (t) => {
  const chunkSize = 8 * 1024 * 1024;
  const fileSize = chunkSize + 3;
  const requests = [];
  const manager = connectedManager();
  t.mock.method(globalThis, "fetch", async (url, options) => {
    if (options.method === "POST")
      return new Response(null, {
        headers: { location: "https://upload.example/session" },
      });
    assert.match(url, /alt=media/);
    const matched = options.headers.Range.match(/^bytes=(\d+)-(\d+)$/);
    const [start, end] = matched.slice(1).map(Number);
    requests.push(["download", start, end]);
    return new Response(new Uint8Array(end - start + 1), {
      status: 206,
      headers: { "Content-Range": `bytes ${start}-${end}/${fileSize}` },
    });
  });
  const originalXHR = globalThis.XMLHttpRequest;
  t.after(() => {
    globalThis.XMLHttpRequest = originalXHR;
  });
  globalThis.XMLHttpRequest = class {
    upload = {};
    headers = {};
    open() {}
    setRequestHeader(name, value) {
      this.headers[name] = value;
    }
    getResponseHeader(name) {
      return name === "Range" ? `bytes=0-${chunkSize - 1}` : null;
    }
    send(blob) {
      requests.push(["upload", this.headers["Content-Range"], blob.size]);
      this.status = blob.size === chunkSize ? 308 : 200;
      this.responseText =
        this.status === 200
          ? JSON.stringify({ id: "copy", size: String(fileSize) })
          : "";
      this.onload();
      this.onloadend();
    }
  };
  const uploaded = await manager.uploadFile(
    "ac1",
    { name: "file", size: fileSize },
    "root",
    {
      fileId: "copy",
      readChunk: (start, end) =>
        manager.getBlob("ac1", "original", true, {
          range: { start, end },
        }),
    },
  );
  assert.equal(uploaded.id, "copy");
  assert.deepEqual(requests, [
    ["download", 0, chunkSize - 1],
    ["upload", `bytes 0-${chunkSize - 1}/${fileSize}`, chunkSize],
    ["download", chunkSize, fileSize - 1],
    ["upload", `bytes ${chunkSize}-${fileSize - 1}/${fileSize}`, 3],
  ]);
});

test("hash em partes preserva SHA-256 e a fila respeita o limite de bytes", async () => {
  const bytes = new Uint8Array(1024 * 1024 + 5).fill(47);
  const blob = new Blob([bytes]);
  const file = {
    size: blob.size,
    slice: (...args) => blob.slice(...args),
    arrayBuffer: () =>
      assert.fail("O arquivo grande não deve ser lido por inteiro."),
  };
  assert.equal(
    await hashBrowserFile(file),
    createHash("sha256").update(bytes).digest("hex"),
  );

  const reserve = createByteLimiter(10);
  const release = await reserve(8);
  const controller = new AbortController();
  const blocked = reserve(3, controller.signal);
  controller.abort();
  await assert.rejects(blocked, { name: "AbortError" });
  const releaseTwo = await reserve(2);
  let started = false;
  const waiting = reserve(5).then((next) => {
    started = true;
    return next;
  });
  await Promise.resolve();
  assert.equal(started, false);
  release();
  (await waiting)();
  releaseTwo();
});

test("arquivos grandes continuam com sessão resumível", async () => {
  const originalFetch = globalThis.fetch;
  const xhr = mockXhr();
  let initiation;
  globalThis.fetch = async (url, options) => {
    initiation = { url, options };
    return new Response(null, {
      status: 200,
      headers: { location: "https://upload.example/session" },
    });
  };
  try {
    const manager = connectedManager();
    const file = new Blob([new Uint8Array(5 * 1024 * 1024 + 1)]);
    file.name = "grande.bin";
    const saved = await manager.uploadFile("ac1", file, "pasta");
    assert.equal(saved.id, "drive-file");
    assert.match(initiation.url, /uploadType=resumable/);
    assert.deepEqual(JSON.parse(initiation.options.body), {
      name: "grande.bin",
      mimeType: "application/octet-stream",
      parents: ["pasta"],
    });
    assert.equal(
      initiation.options.headers["X-Upload-Content-Length"],
      undefined,
    );
    assert.equal(xhr.requests[0].method, "PUT");
    assert.equal(xhr.requests[0].url, "https://upload.example/session");
    assert.equal(xhr.requests[0].body, file);
  } finally {
    globalThis.fetch = originalFetch;
    xhr.restore();
  }
});

test("falha de rede ao abrir sessão mostra orientação, sem erro bruto", async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => {
    throw new TypeError("Failed to fetch");
  };
  try {
    const file = new Blob([new Uint8Array(5 * 1024 * 1024 + 1)]);
    file.name = "grande.bin";
    await assert.rejects(
      connectedManager().uploadFile("ac1", file, "pasta"),
      /Verifique a conexão ou algum bloqueio a www\.googleapis\.com/,
    );
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("arquivo vazio é recusado antes de criar um item no Drive", async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = () => {
    throw new Error("não deveria acessar o Drive");
  };
  try {
    const file = new Blob([], { type: "image/jpeg" });
    file.name = "pagina.jpg";
    await assert.rejects(
      connectedManager().uploadFile("ac1", file, "pasta"),
      /arquivo está vazio \(0 B\)/,
    );
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("tamanho diferente no Drive impede sucesso falso", async () => {
  const originalFetch = globalThis.fetch;
  const xhr = mockXhr(200, { id: "drive-file", size: "0" });
  globalThis.fetch = async (url) => {
    if (url.includes("uploadType=resumable"))
      return new Response(null, {
        status: 200,
        headers: { location: "https://upload.example/session" },
      });
    return new Response(JSON.stringify({ id: "drive-file", size: "0" }), {
      status: 200,
      headers: { "content-type": "application/json" },
    });
  };
  try {
    const file = new Blob(["conteúdo"], { type: "image/jpeg" });
    file.name = "pagina.jpg";
    await assert.rejects(
      connectedManager().uploadFile("ac1", file, "pasta"),
      /O Drive recebeu 0 B de 9 B/,
    );
    assert.equal(xhr.requests[0].body, file);
  } finally {
    globalThis.fetch = originalFetch;
    xhr.restore();
  }
});

test("resposta 401 na transferência invalida a sessão", async () => {
  const originalFetch = globalThis.fetch;
  const xhr = mockXhr(401, { error: { message: "Token expirado" } });
  globalThis.fetch = async () =>
    new Response(null, {
      status: 200,
      headers: { location: "https://upload.example/session" },
    });
  let invalidated = false;
  try {
    const manager = connectedManager(() => (invalidated = true));
    const file = new Blob(["arquivo"]);
    file.name = "arquivo.txt";
    await assert.rejects(
      manager.uploadFile("ac1", file, "pasta"),
      /Token expirado/,
    );
    assert.equal(invalidated, true);
    assert.equal(manager.sessions.has("ac1"), false);
  } finally {
    globalThis.fetch = originalFetch;
    xhr.restore();
  }
});
