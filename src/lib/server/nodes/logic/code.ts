import type { TextResult } from "#lib/server/engine/types.ts";
import engineFile from "@jitl/quickjs-wasmfile-release-sync";
import {
  newQuickJSWASMModuleFromVariant,
  shouldInterruptAfterDeadline,
  type QuickJSWASMModule,
} from "quickjs-emscripten-core";

const MEMORY_LIMIT_MB = 32;
/** Node's own stack runs out at about twice this, and that leaves the engine broken instead of stopping the code. */
const STACK_LIMIT_BYTES = 256 * 1024;
const MAX_LOG_LINES = 100;

const TOO_DEEP = "The code calls itself too many times, or is nested too deeply, and was stopped.";

let engine: Promise<QuickJSWASMModule> | undefined;

/** What the code returned, as the node's output text. */
function resultText(value: unknown): string {
  if (value === undefined || value === null) {
    return "";
  }

  return typeof value === "string" ? value : JSON.stringify(value, null, 2);
}

/**
 * Runs a Code node's JavaScript in QuickJS, a separate engine compiled to WebAssembly. The code can't reach
 * Node, files or the network, and it's stopped when it runs too long or uses too much memory.
 * The code sees `input` (text) and `data` (the input parsed as JSON, or null); what it returns is the output.
 */
export async function runCode(
  source: string,
  input: string,
  timeoutSeconds: number,
): Promise<TextResult> {
  const QuickJS = await (engine ??= newQuickJSWASMModuleFromVariant(engineFile));
  try {
    return evaluate(QuickJS, source, {
      input,
      timeoutSeconds,
    });
  } catch (error) {
    // The engine itself stopped halfway, which would break the code of later runs too. They get a new one.
    if (error instanceof RangeError || error instanceof WebAssembly.RuntimeError) {
      engine = undefined;
      throw new Error(TOO_DEEP, { cause: error });
    }

    throw error;
  }
}

function evaluate(
  QuickJS: QuickJSWASMModule,
  source: string,
  {
    input,
    timeoutSeconds,
  }: {
    input: string;
    timeoutSeconds: number;
  },
): TextResult {
  const runtime = QuickJS.newRuntime();

  runtime.setMemoryLimit(MEMORY_LIMIT_MB * 1024 * 1024);
  runtime.setMaxStackSize(STACK_LIMIT_BYTES);
  runtime.setInterruptHandler(shouldInterruptAfterDeadline(Date.now() + timeoutSeconds * 1000));

  const context = runtime.newContext();
  const logs: string[] = [];

  try {
    const rawInput = context.newString(input);

    context.setProp(context.global, "__input", rawInput);
    rawInput.dispose();

    // console.log / console.error lines go to the run details.
    const consoleObject = context.newObject();
    for (const method of ["log", "info", "warn", "error"]) {
      const callback = context.newFunction(method, (...args) => {
        if (logs.length < MAX_LOG_LINES) {
          logs.push(
            args
              .map((argument) =>
                typeof context.dump(argument) === "string"
                  ? context.dump(argument)
                  : JSON.stringify(context.dump(argument)),
              )
              .join(" "),
          );
        }
      });

      context.setProp(consoleObject, method, callback);
      callback.dispose();
    }

    context.setProp(context.global, "console", consoleObject);
    consoleObject.dispose();

    // The user's code is the body of a function, so `return` sets the output.
    const wrapped = `"use strict";
const input = __input;
const data = (() => { try { return JSON.parse(input); } catch { return null; } })();
(function (input, data) {
${source}
})(input, data);`;

    const result = context.evalCode(wrapped, "code.js");
    if (result.error) {
      const error = context.dump(result.error) as
        | {
            name?: string;
            message?: string;
          }
        | string;

      result.error.dispose();
      throw new Error(describe(error, timeoutSeconds));
    }

    const value = context.dump(result.value) as unknown;

    result.value.dispose();

    return { text: resultText(value), meta: logs.length ? { logs } : {} };
  } finally {
    context.dispose();
    runtime.dispose();
  }
}

/** Turns a QuickJS error into a sentence. */
function describe(
  error:
    | {
        name?: string;
        message?: string;
      }
    | string,
  timeoutSeconds: number,
): string {
  if (typeof error === "string") {
    return error;
  }

  if (error.message === "interrupted") {
    return `The code ran longer than ${timeoutSeconds} seconds and was stopped.`;
  }

  if (error.message === "stack overflow") {
    return TOO_DEEP;
  }

  if (error.message === "out of memory") {
    return `The code used more than ${MEMORY_LIMIT_MB} MB of memory and was stopped.`;
  }

  return `${error.name ?? "Error"}: ${error.message ?? "unknown error"}`;
}
