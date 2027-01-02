// A proxy for the Browser node's Chromium. Everything the browser loads goes through it, including what
// Playwright's request hooks don't see (redirects and WebSockets), so all of it follows the network rules.
import {
  BlockedUrlError,
  checkUrl,
  guardedLookup,
} from "#lib/server/security/network-guard.ts";
import type { GuardedProxy, NetworkPolicy } from "#lib/server/security/types.ts";
import {
  createServer,
  request as httpRequest,
  type IncomingMessage,
  type ServerResponse,
} from "node:http";
import { connect, type AddressInfo } from "node:net";
import type { Duplex } from "node:stream";

/** What may be connected to, and the status to answer when it fails. */
interface Rules {
  policy: NetworkPolicy;
  lookup: ReturnType<typeof guardedLookup>;
  statusFor: (error: unknown) => number;
}

/** Passes on a plain HTTP request, whose address is a whole URL. */
function forward(
  request: IncomingMessage,
  response: ServerResponse,
  {
    policy,
    lookup,
    statusFor,
  }: Rules,
): void {
  const fail = (error: unknown) => {
    if (response.headersSent) {
      response.destroy();
    } else {
      response.writeHead(statusFor(error)).end();
    }
  };

  try {
    const url = new URL(request.url ?? "");

    checkUrl(url, policy);

    const { "proxy-connection": _proxyConnection, ...headers } = request.headers;
    const upstream = httpRequest(
      url,
      {
        method: request.method,
        headers,
        lookup,
      },
      (reply) => {
        response.writeHead(reply.statusCode ?? 502, reply.headers);
        reply.on("error", fail).pipe(response);
      },
    );

    upstream.on("error", fail);
    response.on("close", () => upstream.destroy());
    request.pipe(upstream);
  } catch (error) {
    fail(error);
  }
}

/** Opens a tunnel for HTTPS and WebSockets, to the "host:port" the browser asks for. */
function tunnel(
  {
    request,
    socket,
    head,
  }: {
    request: IncomingMessage;
    socket: Duplex;
    head: Buffer;
  },
  {
    policy,
    lookup,
    statusFor,
  }: Rules,
): void {
  const fail = (error: unknown) => socket.end(`HTTP/1.1 ${statusFor(error)} Refused\r\n\r\n`);

  socket.on("error", () => socket.destroy());

  try {
    const url = new URL(`https://${request.url}`);

    checkUrl(url, policy);

    const upstream = connect({
      host: url.hostname.replace(/^\[|\]$/g, ""),
      port: Number(url.port || 443),
      lookup,
    });

    upstream.on("error", fail);
    upstream.once("connect", () => {
      socket.write("HTTP/1.1 200 Connection Established\r\n\r\n");
      upstream.write(head);
      upstream.pipe(socket).pipe(upstream);
    });
    socket.on("close", () => upstream.destroy());
  } catch (error) {
    fail(error);
  }
}

/** Starts a proxy on a free local port that only connects to what the policy allows. */
export async function startGuardedProxy(policy: NetworkPolicy): Promise<GuardedProxy> {
  const tunnels = new Set<Duplex>();
  let refusal: BlockedUrlError | undefined;

  /** The status for a request that failed, keeping the reason when it was refused. */
  const statusFor = (error: unknown) => {
    if (error instanceof BlockedUrlError) {
      refusal = error;
      return 403;
    }

    return 502;
  };

  const rules: Rules = { policy, lookup: guardedLookup(policy), statusFor };
  const server = createServer((request, response) => forward(request, response, rules)).on(
    "connect",
    (request, socket, head) => {
      tunnels.add(socket);
      socket.on("close", () => tunnels.delete(socket));
      tunnel(
        {
          request,
          socket,
          head,
        },
        rules,
      );
    },
  );

  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });

  return {
    url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
    lastRefusal: () => refusal,
    close: () => {
      server.close();
      server.closeAllConnections();
      for (const socket of tunnels) {
        socket.destroy();
      }
    },
  };
}
