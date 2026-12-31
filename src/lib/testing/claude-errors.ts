import Anthropic from "@anthropic-ai/sdk";

/** An error as the Anthropic SDK makes it from an API reply, for tests. */
export const apiError = (
  status: number,
  type: string,
  message: string,
) =>
  Anthropic.APIError.generate(
    status,
    {
      type: "error",
      error: { type, message },
    },
    message,
    new Headers(),
  );
