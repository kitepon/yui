import { createFileRoute } from "@tanstack/react-router";
import { DEFAULT_LOCALE, LOCALES, localizedPath, PUBLIC_LOCALIZED_PATHS } from "@/lib/i18n/locales";

function xmlEscape(s: string) {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

function buildSitemapXml(origin: string): string {
  const urls: string[] = [];
  for (const basePath of PUBLIC_LOCALIZED_PATHS) {
    const alternates = [
      ...LOCALES.map(
        (l) =>
          `    <xhtml:link rel="alternate" hreflang="${l.id}" href="${xmlEscape(`${origin}${localizedPath(l.id, basePath)}`)}" />`,
      ),
      `    <xhtml:link rel="alternate" hreflang="x-default" href="${xmlEscape(`${origin}${localizedPath(DEFAULT_LOCALE, basePath)}`)}" />`,
    ].join("\n");

    for (const l of LOCALES) {
      const loc = xmlEscape(`${origin}${localizedPath(l.id, basePath)}`);
      urls.push(`  <url>\n    <loc>${loc}</loc>\n${alternates}\n  </url>`);
    }
  }
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">\n${urls.join("\n")}\n</urlset>\n`;
}

export const Route = createFileRoute("/sitemap.xml")({
  server: {
    handlers: {
      GET: ({ request }) => {
        const host = import.meta.env.VITE_PUBLIC_HOSTNAME?.trim() || process.env.VITE_PUBLIC_HOSTNAME?.trim();
        const url = new URL(request.url);
        const proto = request.headers.get("x-forwarded-proto")?.split(",")[0]?.trim() || "https";
        const origin = host ? `https://${host}` : `${proto}://${url.host}`;
        return new Response(buildSitemapXml(origin), {
          headers: {
            "Content-Type": "application/xml; charset=utf-8",
            "Cache-Control": "public, max-age=3600",
          },
        });
      },
    },
  },
});
