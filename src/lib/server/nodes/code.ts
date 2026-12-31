import type { TextResult } from "#lib/server/engine/types.ts";
import engineFile from "@jitl/quickjs-wasmfile-release-sync";
import {
  newQuickJSWASMModuleFromVariant,
  shouldInterruptAfterDeadline,
  type QuickJSWASMModule,
} from "quickjs-emscripten-core";

const MEMORY_LIMIT_MB = 32;
const STACK_LIMIT_BYTES = 1024 * 1024;
const MAX_LOG_LINES = 100;

let engine: Promise<QuickJSWASMModule> | undefined;

/** What the code returned, as the node's output text. */
function resultText(value: unknown): string {
  if (value === undefined || value === null) return "";
  return typeof value === "string" ? value : JSON.stringify(value, null, 2);
}

/**
 * Runs a Code node's JavaScript in QuickJS, a separate engine compiled to WebAssembly. The code can't reach
 * Node, files or the network, and it's stopped when it runs too long or uses too much memory.
 * The code sees `input` (text) and `data` (the input parsed as JSON, or null); what it returns is the output.
 */
export async function runCode(source: string, input: string, timeoutSeconds: number): Promise<TextResult> {
  const QuickJS = await (engine ??= newQuickJSWASMModuleFromVariant(engineFile));
  const runtime = QuickJS.newRuntime();
  runtime.setMemoryLimit(MEMORY_LIMIT_MB * 1024 * 1024);
  runtime.setMaxStackSize(STACK_LIMIT_BYTES);
  runtime.setInterruptHandler(shouldInterruptAfterDeadline(Date.now() + timeoutSeconds * 1000));

  const vm = runtime.newContext();
  const logs: string[] = [];

  try {
    const rawInput = vm.newString(input);
    vm.setProp(vm.global, "__input", rawInput);
    rawInput.dispose();

    // console.log / console.error lines go to the run details.
    const consoleObject = vm.newObject();
    for (const method of ["log", "info", "warn", "error"]) {
      const fn = vm.newFunction(method, (...args) => {
        if (logs.length < MAX_LOG_LINES) {
          logs.push(
            args.map((a) => (typeof vm.dump(a) === "string" ? vm.dump(a) : JSON.stringify(vm.dump(a)))).join(" "),
          );
        }
      });

      vm.setProp(consoleObject, method, fn);
      fn.dispose();
    }

    vm.setProp(vm.global, "console", consoleObject);
    consoleObject.dispose();

    // The user's code is the body of a function, so `return` sets the output.
    const wrapped = `"use strict";
const input = __input;
const data = (() => { try { return JSON.parse(input); } catch { return null; } })();
(function (input, data) {
${source}
})(input, data);`;

    const result = vm.evalCode(wrapped, "code.js");
    if (result.error) {
      const error = vm.dump(result.error) as
        | {
            name?: string;
            message?: string;
          }
        | string;

      result.error.dispose();
      throw new Error(describe(error, timeoutSeconds));
    }

    const value = vm.dump(result.value) as unknown;
    result.value.dispose();

    return { text: resultText(value), meta: logs.length ? { logs } : {} };
  } finally {
    vm.dispose();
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
  if (typeof error === "string") return error;
  if (error.message === "interrupted") return `The code ran longer than ${timeoutSeconds} seconds and was stopped.`;

  if (error.message === "out of memory") {
    return `The code used more than ${MEMORY_LIMIT_MB} MB of memory and was stopped.`;
  }

  return `${error.name ?? "Error"}: ${error.message ?? "unknown error"}`;
}
