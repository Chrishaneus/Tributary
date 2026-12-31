// The "web" test service: a sample site with an RSS feed over HTTP, and a webhook catcher over HTTPS
// (the Slack, Discord and Teams nodes only post to https:// URLs). Test only; no dependencies.
//
//   http://127.0.0.1:8091/…            files from ./site
//   https://127.0.0.1:8443/hooks/<name>  POST: records the request and answers like the service would
//   https://127.0.0.1:8443/_requests/<name>  GET: what was posted there, oldest first; DELETE: forget it
//
// The certificate is signed by certs/ca.crt; tests trust it with NODE_EXTRA_CA_CERTS.
import { readFile } from "node:fs/promises";
import { createServer as createHttp } from "node:http";
import { createServer as createHttps } from "node:https";
import path from "node:path";

const here = path.dirname(new URL(import.meta.url).pathname);
const site = path.join(here, "site");
const TYPES = { ".html": "text/html; charset=utf-8", ".xml": "application/rss+xml", ".json": "application/json" };

/** Recorded webhook requests, per hook name. */
const received = new Map();

async function serveSite(req, res) {
  const url = new URL(req.url, "http://localhost");
  if (url.pathname === "/health") return res.writeHead(200).end("ok");
  if (url.pathname === "/status/500") {
    return res.writeHead(500, { "content-type": "text/plain" }).end("Broken on purpose");
  }
  const file = path.join(site, path.normalize(url.pathname === "/" ? "/index.html" : url.pathname));
  if (!file.startsWith(site + path.sep)) return res.writeHead(404).end();
  try {
    const body = await readFile(file);
    res.writeHead(200, { "content-type": TYPES[path.extname(file)] ?? "text/plain" }).end(body);
  } catch {
    res.writeHead(404, { "content-type": "text/plain" }).end("Not found");
  }
}

async function serveHooks(req, res) {
  const url = new URL(req.url, "https://localhost");
  const [, area, name] = url.pathname.split("/");
  if (area === "hooks" && name && req.method === "POST") {
    let body = "";
    for await (const chunk of req) body += chunk;
    const list = received.get(name) ?? [];
    list.push({ at: new Date().toISOString(), headers: req.headers, body });
    received.set(name, list);
    // A hook named "gone" answers like a deleted webhook.
    if (name === "gone") return res.writeHead(404, { "content-type": "text/plain" }).end("no_service");
    return res.writeHead(200, { "content-type": "text/plain" }).end("ok");
  }
  if (area === "_requests" && name) {
    if (req.method === "DELETE") {
      received.delete(name);
      return res.writeHead(204).end();
    }
    return res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify(received.get(name) ?? []));
  }
  return serveSite(req, res);
}

const [key, cert] = await Promise.all([
  readFile(path.join(here, "certs/server.key")),
  readFile(path.join(here, "certs/server.crt")),
]);
createHttp(serveSite).listen(8091, "0.0.0.0");
createHttps({ key, cert }, serveHooks).listen(8443, "0.0.0.0");
console.log("Test web service on http :8091 and https :8443");
