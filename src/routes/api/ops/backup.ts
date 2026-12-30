import { timingSafeEqual } from "node:crypto";
import { createFileRoute } from "@tanstack/react-router";
import {
  BodyTooLargeError,
  MAX_API_BODY_BYTES,
  payloadTooLargeResponse,
  readBoundedJson,
} from "@/lib/server/body-limit";
import { backupConfigured, pushBackup, restoreLatest } from "@/lib/server/home-backup";

function requireOps(request: Request) {
  // Use a dedicated inbound ops secret separate from outbound R2 YUI_BACKUP_SECRET (SEC-136).
  const secret = process.env.YUI_OPS_BACKUP_SECRET?.trim();
  if (!secret) return false;
  const header = request.headers.get("authorization") ?? "";
  const token = header.startsWith("Bearer ") ? header.slice(7) : "";
  const a = Buffer.from(token, "utf8");
  const b = Buffer.from(secret, "utf8");
  return a.length === b.length && timingSafeEqual(a, b);
}

export const Route = createFileRoute("/api/ops/backup")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        if (!requireOps(request)) {
          return Response.json({ error: "権限が無い" }, { status: 401 });
        }
        if (!backupConfigured()) {
          return Response.json({ error: "バックアップ先が無い" }, { status: 503 });
        }
        let body: { op?: string };
        try {
          body = await readBoundedJson<{ op?: string }>(request, MAX_API_BODY_BYTES);
        } catch (err) {
          if (err instanceof BodyTooLargeError) return payloadTooLargeResponse();
          body = {};
        }
        if (body.op === "backup") {
          const info = await pushBackup({ replace: true });
          return Response.json(info);
        }
        if (body.op === "restore") {
          await restoreLatest();
          return Response.json({ ok: true, restored: "yuihome/latest.enc" });
        }
        return Response.json({ error: "op は backup か restore" }, { status: 400 });
      },
    },
  },
});
