import { createFileRoute } from "@tanstack/react-router";
import { auth } from "@/lib/auth/server";
import { handleAlexaEvent } from "@/lib/server/alexa";
import type { AlexaEvent } from "@/lib/server/alexa-core";
import { handleAlexaCustom } from "@/lib/server/alexa-custom";
import { allowedAlexaRedirect } from "@/lib/server/alexa-core";
import {
  BodyTooLargeError,
  MAX_API_BODY_BYTES,
  payloadTooLargeResponse,
  readBoundedJson,
  readBoundedText,
} from "@/lib/server/body-limit";
import { hostedEnabled } from "@/lib/server/hosted/config";
import { resolveHostedAuth } from "@/lib/server/hosted/library";
import { consumeLinkCode, makeLinkCode } from "@/lib/server/hosted/link-code";
import { linkCodePage } from "@/lib/server/hosted/link-page";
import { getSqlite } from "@/lib/server/sqlite";
import { publicOrigin } from "@/lib/server/origin";
import { redirectResponse } from "@/lib/server/redirect-response";
import {
  alexaOAuthConfigured,
  consumeAlexaCode,
  issueAlexaCode,
  issueAlexaTokens,
  refreshAlexaTokens,
  verifyAlexaClient,
} from "@/lib/server/alexa-oauth";

async function readTokenBody(request: Request) {
  const type = request.headers.get("content-type") ?? "";
  const text = await readBoundedText(request, MAX_API_BODY_BYTES);
  if (type.includes("application/json")) {
    return (text ? JSON.parse(text) : {}) as Record<string, string>;
  }
  return Object.fromEntries(new URLSearchParams(text)) as Record<string, string>;
}

function clientFromBasic(request: Request) {
  const header = request.headers.get("authorization") ?? "";
  if (!header.startsWith("Basic ")) return {};
  const decoded = atob(header.slice(6));
  const i = decoded.indexOf(":");
  if (i < 0) return {};
  return { client_id: decoded.slice(0, i), client_secret: decoded.slice(i + 1) };
}

async function authorize(request: Request) {
  if (!alexaOAuthConfigured()) return new Response("Alexa が未設定です", { status: 503 });
  const url = new URL(request.url);
  const clientId = url.searchParams.get("client_id") ?? "";
  const redirectUri = url.searchParams.get("redirect_uri") ?? "";
  const state = url.searchParams.get("state") ?? "";
  const responseType = url.searchParams.get("response_type") ?? "";
  if (responseType !== "code" || !verifyAlexaClient(clientId) || !allowedAlexaRedirect(redirectUri)) {
    return new Response("認可の要求が不正です", { status: 400 });
  }
  if (hostedEnabled()) return linkCodePage(url.search);
  const session = await auth.api.getSession({ headers: request.headers });
  if (!session?.user?.id) {
    const next = `/api/alexa/oauth/authorize${url.search}`;
    return redirectResponse(new URL(`/login?next=${encodeURIComponent(next)}`, publicOrigin()));
  }
  const code = issueAlexaCode(session.user.id, redirectUri);
  const dest = new URL(redirectUri);
  dest.searchParams.set("code", code);
  if (state) dest.searchParams.set("state", state);
  return redirectResponse(dest);
}

function clientSourceOf(request: Request): string {
  return (
    request.headers.get("cf-connecting-ip")?.trim() ||
    request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
    "unknown"
  );
}

/** Hosted: the person typed the code the app made for them (no cookie, no browser key). */
async function authorizeWithCode(request: Request) {
  if (!alexaOAuthConfigured()) return new Response("Alexa が未設定です", { status: 503 });
  let text: string;
  try {
    text = await readBoundedText(request, MAX_API_BODY_BYTES);
  } catch (err) {
    if (err instanceof BodyTooLargeError) return payloadTooLargeResponse();
    throw err;
  }
  const form = new URLSearchParams(text);
  const query = new URLSearchParams(form.get("query") ?? "");
  const clientId = query.get("client_id") ?? "";
  const redirectUri = query.get("redirect_uri") ?? "";
  const state = query.get("state") ?? "";
  if (query.get("response_type") !== "code" || !verifyAlexaClient(clientId) || !allowedAlexaRedirect(redirectUri)) {
    return new Response("認可の要求が不正です", { status: 400 });
  }
  const entry = consumeLinkCode(getSqlite(), (form.get("code") ?? "").trim(), Date.now(), clientSourceOf(request));
  if (!entry) return linkCodePage(`?${query.toString()}`, "コードが違うか、期限が切れています。アプリでコードを出し直してください。");
  const dest = new URL(redirectUri);
  dest.searchParams.set("code", issueAlexaCode(entry, redirectUri));
  if (state) dest.searchParams.set("state", state);
  return redirectResponse(dest);
}

async function token(request: Request) {
  if (!alexaOAuthConfigured()) return Response.json({ error: "invalid_client" }, { status: 401 });
  let body: Record<string, string>;
  try {
    body = await readTokenBody(request);
  } catch (err) {
    if (err instanceof BodyTooLargeError) return payloadTooLargeResponse();
    throw err;
  }
  const basic = clientFromBasic(request);
  const clientId = body.client_id || basic.client_id || "";
  const clientSecret = body.client_secret || basic.client_secret || "";
  if (!verifyAlexaClient(clientId, clientSecret)) {
    return Response.json({ error: "invalid_client" }, { status: 401 });
  }
  if (body.grant_type === "authorization_code") {
    const userId = consumeAlexaCode(body.code ?? "", body.redirect_uri ?? "");
    if (!userId) return Response.json({ error: "invalid_grant" }, { status: 400 });
    return Response.json(issueAlexaTokens(userId));
  }
  if (body.grant_type === "refresh_token") {
    const tokens = refreshAlexaTokens(body.refresh_token ?? "");
    if (!tokens) return Response.json({ error: "invalid_grant" }, { status: 400 });
    return Response.json(tokens);
  }
  return Response.json({ error: "unsupported_grant_type" }, { status: 400 });
}

async function skill(request: Request) {
  if (!alexaOAuthConfigured()) return Response.json({ error: "Alexa が未設定です" }, { status: 503 });
  let event: AlexaEvent;
  try {
    event = await readBoundedJson<AlexaEvent>(request, MAX_API_BODY_BYTES);
  } catch (err) {
    if (err instanceof BodyTooLargeError) return payloadTooLargeResponse();
    throw err;
  }
  return Response.json(await handleAlexaEvent(event));
}

function alexaPath(request: Request) {
  return new URL(request.url).pathname.replace(/^\/api\/alexa\/?/, "");
}

export const Route = createFileRoute("/api/alexa/$")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        if (alexaPath(request) === "oauth/authorize") return authorize(request);
        return new Response("Not Found", { status: 404 });
      },
      POST: async ({ request }) => {
        const path = alexaPath(request);
        if (path === "oauth/token") return token(request);
        if (path === "oauth/authorize" && hostedEnabled()) return authorizeWithCode(request);
        if (path === "link-code" && hostedEnabled()) {
          const authRes = await resolveHostedAuth(request);
          if (!authRes.ok) return authRes.response;
          const code = makeLinkCode(getSqlite(), authRes.owner.id);
          return code
            ? Response.json({ code, expiresInSeconds: 600 }, { headers: { "Cache-Control": "private, no-store" } })
            : Response.json({ error: "too_many_codes" }, { status: 429, headers: { "Cache-Control": "private, no-store" } });
        }
        if (path === "smart-home") return skill(request);
        if (path === "custom") {
          if (!alexaOAuthConfigured()) return Response.json({ error: "Alexa が未設定です" }, { status: 503 });
          try {
            return Response.json(await handleAlexaCustom(await readBoundedJson(request, MAX_API_BODY_BYTES)));
          } catch (err) {
            if (err instanceof BodyTooLargeError) return payloadTooLargeResponse();
            throw err;
          }
        }
        return new Response("Not Found", { status: 404 });
      },
    },
  },
});
