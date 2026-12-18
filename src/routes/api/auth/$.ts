import { createFileRoute } from "@tanstack/react-router";
import { auth } from "@/lib/auth/server";
import { hostedEnabled } from "@/lib/server/hosted/config";

export const Route = createFileRoute("/api/auth/$")({
  server: {
    handlers: {
      GET: ({ request }) => (hostedEnabled() ? Response.json({ error: "not_found" }, { status: 404 }) : auth.handler(request)),
      POST: ({ request }) => (hostedEnabled() ? Response.json({ error: "not_found" }, { status: 404 }) : auth.handler(request)),
    },
  },
});
