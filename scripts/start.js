// Starts the production build with local-only defaults.
// Values from the real environment win, then .env, then these defaults.
import { existsSync } from "node:fs";
import { createServer } from "node:http";

if (existsSync(".env")) process.loadEnvFile(".env");

process.env.HOST ||= "127.0.0.1"; // HTTP nodes can reach anything this machine can: stay local.
process.env.PORT ||= "3000";

/**
 * The address of a file of the built app. Imported by address, so type checks don't read the build.
 * @param {string} file
 */
const built = (file) => new URL(`../build/${file}`, import.meta.url).href;

if (process.env.ORIGIN) {
  // A fixed public address (for example behind a reverse proxy): use adapter-node's own server.
  await import(built("index.js"));
} else {
  // Without ORIGIN, take the origin from the address the browser used, so http://localhost:3000 and
  // http://127.0.0.1:3000 both pass SvelteKit's same-origin checks. adapter-node assumes https when no
  // protocol header is present, so plain-HTTP requests are marked as http here.
  process.env.PROTOCOL_HEADER ||= "x-forwarded-proto";
  process.env.HOST_HEADER ||= "host";

  const { handler } = await import(built("handler.js"));
  const protocolHeader = process.env.PROTOCOL_HEADER.toLowerCase();
  const server = createServer((request, response) => {
    request.headers[protocolHeader] ??= "http";
    handler(request, response);
  });
  server.listen(Number(process.env.PORT), process.env.HOST, () => {
    console.log(`Listening on http://${process.env.HOST}:${process.env.PORT}`);
  });

  const stop = () => server.close(() => process.exit(0));
  process.on("SIGINT", stop);
  process.on("SIGTERM", stop);
}
