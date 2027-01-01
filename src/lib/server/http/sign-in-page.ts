const HTML_ENTITIES: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };

const escapeHtml = (text: string) => text.replace(/[&<>"']/g, (character) => HTML_ENTITIES[character]);

/** The page a browser ends on when it comes back from a sign-in, to an MCP server or a social network. */
export function signInPage(
  title: string,
  text: string,
  status = 200,
): Response {
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${escapeHtml(title)} · Tributary</title>
<style>body{font:15px system-ui,sans-serif;background:#080808;color:#e8e8e8;display:grid;place-items:center;min-height:90vh}
main{max-width:520px;padding:24px;border:1px solid #262626;border-radius:12px;background:#0f0f0f}</style></head>
<body><main><h1>${escapeHtml(title)}</h1><p>${escapeHtml(text)}</p></main></body></html>`;

  return new Response(html, {
    status,
    headers: {
      "content-type": "text/html; charset=utf-8",
      "content-security-policy": "default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'",
    },
  });
}
