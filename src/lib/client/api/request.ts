/** Throws a failed response's error: the server's own message, or else its status. */
async function throwFailure(response: Response): Promise<never> {
  const body = (await response.json().catch(() => null)) as { message?: string } | null;
  throw new Error(body?.message ?? `${response.status} ${response.statusText}`);
}

/** Sends a request, with `body` as JSON when there is one, and returns the response; throws when it failed. */
export async function request(
  method: string,
  url: string,
  {
    body,
    accept,
    signal,
  }: {
    body?: unknown;
    accept?: string;
    signal?: AbortSignal;
  } = {},
): Promise<Response> {
  const headers: Record<string, string> = {};
  if (body !== undefined) {
    headers["Content-Type"] = "application/json";
  }

  if (accept) {
    headers.Accept = accept;
  }

  const response = await fetch(url, {
    method,
    headers,
    body: JSON.stringify(body),
    signal,
  });

  return response.ok ? response : throwFailure(response);
}

/** Sends a request and returns the JSON it answers with. */
export async function send<T>(
  method: string,
  url: string,
  body?: unknown,
): Promise<T> {
  const response = await request(method, url, { body });
  return (await response.json()) as T;
}

/** Sends a request whose answer has nothing to read. */
export async function sendOnly(
  method: string,
  url: string,
): Promise<void> {
  await request(method, url);
}

/** The values of a newline-delimited JSON response, as they arrive. Stopping early closes the connection. */
export async function* readNdjson<T>(response: Response): AsyncGenerator<T> {
  if (!response.body) {
    return;
  }

  const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
  let buffer = "";
  try {
    for (;;) {
      const { done, value } = await reader.read();

      buffer += value ?? "";

      const lines = buffer.split("\n");

      // The last line may still be arriving, until the response ends.
      buffer = done ? "" : lines.pop()!;
      for (const line of lines) {
        if (line.trim()) {
          yield JSON.parse(line) as T;
        }
      }

      if (done) {
        return;
      }
    }
  } finally {
    await reader.cancel().catch(() => {});
  }
}
