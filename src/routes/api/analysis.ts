import { createFileRoute } from "@tanstack/react-router";
import { auth } from "@/lib/auth/server";
import { loadHome } from "@/lib/server/home-db";
import { hostedEnabled } from "@/lib/server/hosted/config";
import { resolveHostedAuth } from "@/lib/server/hosted/library";
import { ANALYSIS_RETENTION_MS } from "@/lib/home/analysis-series";
import { loadAnalysis, unauthorizedAnalysis } from "@/lib/server/analysis";

function clampRange(fromRaw: string | null, toRaw: string | null) {
  const now = Date.now();
  const maxFrom = new Date(now - ANALYSIS_RETENTION_MS).toISOString();
  const fallbackTo = new Date(now).toISOString();
  const fallbackFrom = new Date(now - 24 * 60 * 60 * 1000).toISOString();
  const fromTime = fromRaw ? Date.parse(fromRaw) : NaN;
  const toTime = toRaw ? Date.parse(toRaw) : NaN;
  const from = Number.isNaN(fromTime) ? fallbackFrom : new Date(fromTime).toISOString();
  const to = Number.isNaN(toTime) ? fallbackTo : new Date(toTime).toISOString();
  return {
    from: from < maxFrom ? maxFrom : from,
    to,
  };
}

export const Route = createFileRoute("/api/analysis")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        let userId: string;
        if (hostedEnabled()) {
          const authRes = await resolveHostedAuth(request);
          if (!authRes.ok) return authRes.response;
          userId = authRes.owner.id;
        } else {
          const session = await auth.api.getSession({ headers: request.headers });
          if (!session?.user?.id) return unauthorizedAnalysis();
          userId = session.user.id;
        }
        const { id, snap } = await loadHome(userId);
        const url = new URL(request.url);
        const { from, to } = clampRange(url.searchParams.get("from"), url.searchParams.get("to"));
        return Response.json(loadAnalysis(id, from, to, snap), {
          headers: { "Cache-Control": "private, no-store" },
        });
      },
    },
  },
});
