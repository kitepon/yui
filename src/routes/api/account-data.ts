import { createFileRoute } from "@tanstack/react-router";
import { pushBackupAfterRemoval } from "@/lib/server/home-backup";
import { clientHome, loadHome } from "@/lib/server/home-db";
import { hostedEnabled } from "@/lib/server/hosted/config";
import { deleteAccountDataForOwner } from "@/lib/server/hosted/entry-events";
import { resolveHostedAuth } from "@/lib/server/hosted/library";
import { getSqlite } from "@/lib/server/sqlite";

/** DELETE: step 1 of parent account deletion (403 not_parent for child). GET: export of the home without vendor secrets. */
export const Route = createFileRoute("/api/account-data")({
  server: {
    handlers: {
      DELETE: async ({ request }) => {
        if (!hostedEnabled()) return new Response("Not Found", { status: 404 });
        const authRes = await resolveHostedAuth(request);
        if (!authRes.ok) return authRes.response;
        const res = deleteAccountDataForOwner(getSqlite(), authRes.owner);
        if (res.ok) pushBackupAfterRemoval();
        return res;
      },
      GET: async ({ request }) => {
        if (!hostedEnabled()) return new Response("Not Found", { status: 404 });
        const authRes = await resolveHostedAuth(request);
        if (!authRes.ok) return authRes.response;
        const { snap } = await loadHome(authRes.owner.id);
        return Response.json(clientHome(snap, request.headers.get("host")), {
          headers: { "Cache-Control": "private, no-store" },
        });
      },
    },
  },
});
