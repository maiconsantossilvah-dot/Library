export class HttpError extends Error {
  constructor(status, code, message = code) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export function isAccountSlot(value) {
  return /^ac[1-9]\d{0,61}$/.test(String(value || "").toLowerCase());
}

export function frontendOrigin(env) {
  const origin = String(env.FRONTEND_ORIGIN || "").replace(/\/$/, "");
  if (!origin) throw new Error("FRONTEND_ORIGIN não configurado");
  return origin;
}

export function assertFrontendOrigin(request, env) {
  const origin = request.headers.get("Origin");
  if (origin !== frontendOrigin(env)) {
    throw new HttpError(403, "origin_not_allowed", "Origem não autorizada");
  }
  return origin;
}

export function corsHeaders(request, env) {
  const origin = request.headers.get("Origin");
  const allowed = frontendOrigin(env);
  return {
    ...(origin === allowed ? { "Access-Control-Allow-Origin": allowed } : {}),
    Vary: "Origin",
    "Access-Control-Allow-Methods": "GET, POST, PATCH, DELETE, OPTIONS",
    "Access-Control-Allow-Headers":
      "Content-Type, X-Vault-Session, X-Vault-Timestamp, X-Vault-Nonce, X-Vault-Signature",
    "Access-Control-Max-Age": "86400",
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "no-referrer",
  };
}

export function json(request, env, payload, status = 200) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: {
      ...corsHeaders(request, env),
      "Content-Type": "application/json; charset=utf-8",
    },
  });
}

export function noContent(request, env, status = 204) {
  return new Response(null, { status, headers: corsHeaders(request, env) });
}

export async function readJson(request) {
  try {
    const body = await request.json();
    if (!body || typeof body !== "object" || Array.isArray(body))
      throw new Error();
    return body;
  } catch {
    throw new HttpError(400, "invalid_json", "JSON inválido");
  }
}

const oauthPageHeaders = {
  "Cache-Control": "no-store",
  "Content-Security-Policy":
    "default-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'",
  "Cross-Origin-Opener-Policy": "same-origin",
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "no-referrer",
};

export function oauthRedirect(location) {
  return new Response(null, {
    status: 303,
    headers: { ...oauthPageHeaders, Location: location },
  });
}

export function oauthCallbackError(error) {
  const status = error instanceof HttpError ? error.status : 500;
  return new Response(
    '<!doctype html><html lang="pt-BR"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Autorização do VAULT</title><h1>Autorização não concluída</h1><p>Volte ao VAULT, feche esta janela e inicie uma nova tentativa.</p></html>',
    {
      status,
      headers: {
        ...oauthPageHeaders,
        "Content-Type": "text/html; charset=utf-8",
      },
    },
  );
}

export function errorResponse(request, env, error) {
  const status = error instanceof HttpError ? error.status : 500;
  const code = error instanceof HttpError ? error.code : "internal_error";
  return json(
    request,
    env,
    {
      error: {
        code,
        message: status >= 500 ? "Erro interno do VAULT" : error.message,
      },
    },
    status,
  );
}
