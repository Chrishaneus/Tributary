/** Shell syntax, which commands can't use: they run as a program with its arguments, without a shell. */
const SHELL_SYNTAX = /[|&;<>`$()]/;

/** One argument: parts in single quotes, in double quotes or without any, next to each other. */
const ARGUMENT = /(?:'[^']*'|"[^"]*"|[^\s'"])+/g;
const QUOTED_PART = /'([^']*)'|"([^"]*)"/g;

/** What's wrong with a command, as a sentence, or nothing. */
export function commandProblem(command: string): string | undefined {
  const unquoted = command.replace(QUOTED_PART, "");
  if (/['"]/.test(unquoted)) {
    return `A quote isn't closed in "${command}".`;
  }

  if (SHELL_SYNTAX.test(unquoted)) {
    return `"${command}" uses shell syntax. Write one program with its arguments per line, or put the rest in a script.`;
  }

  if (/^\w+=/.test(command)) {
    return `"${command}" must start with a program, not a variable.`;
  }

  return undefined;
}

/** Splits a command into its program and arguments. */
export function splitCommand(command: string): string[] {
  const parts = command.match(ARGUMENT) ?? [];

  return parts.map((part) =>
    part.replace(QUOTED_PART, (_match, single?: string, double?: string) => single ?? double!),
  );
}
