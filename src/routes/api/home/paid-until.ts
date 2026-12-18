import { createFileRoute } from "@tanstack/react-router";
import { MAX_API_BODY_BYTES, decodeJsonBytes } from "@/lib/server/body-limit";
import { ensureHome } from "@/lib/server/home-db";
import { hostedEnabled } from "@/lib/server/hosted/config";
import { resolveHostedAuth } from "@/lib/server/hosted/library";
import { PaidDateError, statePaidUntil } from "@/lib/server/hosted/paid";
import { getSqlite } from "@/lib/server/sqlite";

/** Any key of the entry, from app code only, states the date its own store gave (docs/hosted-login-billing-contract.md). */
export const Route = createFileRoute("/api/home/paid-until")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        if (!hostedEnabled()) return new Response("Not Found", { status: 404 });
        const authRes = await resolveHostedAuth(request, MAX_API_BODY_BYTES);
        if (!authRes.ok) return authRes.response;
        let body: { paidUntil?: unknown };
        try {
          body = decodeJsonBytes<{ paidUntil?: unknown }>(authRes.body);
        } catch {
          body = {};
        }
        await ensureHome(authRes.owner.id);
        try {
          const stored = statePaidUntil(getSqlite(), authRes.owner.id, body.paidUntil);
          return Response.json({ paidUntil: stored });
        } catch (err) {
          if (err instanceof PaidDateError) return Response.json({ error: err.message }, { status: 400 });
          throw err;
        }
      },
    },
  },
});
