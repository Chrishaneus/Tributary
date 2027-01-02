import { MAX_FILE_BYTES } from "#lib/common/constants";
import { checkFields } from "#lib/server/agent/check-fields.ts";
import type {
  AgentTool,
  RepositoryTool,
  Workbench,
} from "#lib/server/agent/types.ts";
import { resolveWithin } from "#lib/server/nodes/files/files.ts";
import { git } from "#lib/server/repositories/git.ts";
import type { CommandResult, Workspace } from "#lib/server/repositories/types.ts";
import { testWorkspace, updateDependencies } from "#lib/server/repositories/workspace-commands.ts";
import {
  mkdir,
  readFile,
  rm,
  stat,
  writeFile,
} from "node:fs/promises";
import path from "node:path";

/** A file's place in the worktree. Git's own files are off limits: its settings can name programs to run. */
async function fileIn(
  { folder }: Workspace,
  file: string,
): Promise<string> {
  const target = await resolveWithin(folder, file, "the repository");
  if (
    target === folder ||
    path
      .relative(folder, target)
      .split(path.sep)
      .some((part) => part.toLowerCase() === ".git")
  ) {
    throw new Error(`"${file}" isn't a file you can use.`);
  }

  return target;
}

async function textOf(
  workspace: Workspace,
  file: string,
): Promise<string> {
  const target = await fileIn(workspace, file);
  const info = await stat(target).catch(() => null);
  if (!info?.isFile()) {
    throw new Error(`There's no file ${file}.`);
  }

  if (info.size > MAX_FILE_BYTES) {
    throw new Error(`${file} is too large to read.`);
  }

  const text = await readFile(target, "utf8");
  if (text.includes("\0")) {
    throw new Error(`${file} isn't a text file.`);
  }

  return text;
}

async function write(
  workspace: Workspace,
  file: string,
  content: string,
): Promise<void> {
  const target = await fileIn(workspace, file);

  await mkdir(path.dirname(target), { recursive: true });
  await writeFile(target, content);
}

/** What commands wrote, each under its command line; the end of it when it's long. */
const outputOf = (commands: CommandResult[]) =>
  commands
    .map(({ command, passed, output }) => `$ ${command}${passed ? "" : " (failed)"}\n${output.trim()}`)
    .join("\n\n")
    .slice(-30_000);

const string = (description: string) => ({ type: "string", description });

const FILE_PATH = string("The file's path from the repository's top folder.");

const listFiles = ({
  workspace,
  clip,
}: Workbench): RepositoryTool => ({
  name: "list_files",
  description: "Lists the repository's files, or those under a folder. Files that git ignores are left out.",
  properties: { folder: string("A folder to list. Leave out for the whole repository.") },
  optional: ["folder"],
  run: async (
    { folder = "" },
    { signal },
  ) => {
    const list = await git({
      args: ["ls-files", "--cached", "--others", "--exclude-standard", "--", `:(literal)${folder || "."}`],
      cwd: workspace.folder,
      signal,
    });
    return clip([...new Set(list.split("\n"))].sort().join("\n").trim() || "No files.");
  },
});

const searchFiles = ({
  workspace,
  clip,
}: Workbench): RepositoryTool => ({
  name: "search_files",
  description: "Finds the lines that contain a text, as path:line:text. Case matters.",
  properties: {
    text: string("The text to find, exactly."),
    folder: string("A file or folder to search. Leave out for the whole repository."),
  },
  optional: ["folder"],
  run: async (
    {
      text,
      folder = "",
    },
    { signal },
  ) => {
    const found = await git({
      // "|| no match": grep's exit code 1 means it found nothing.
      args: ["grep", "-nI", "--untracked", "--fixed-strings", "-e", text, "--", `:(literal)${folder || "."}`],
      cwd: workspace.folder,
      signal,
    }).catch((error: Error) => {
      if (/failed: exit code 1$/.test(error.message)) {
        return "Nothing found.";
      }

      throw error;
    });
    return clip(found);
  },
});

const readLines = ({
  workspace,
  clip,
}: Workbench): RepositoryTool => ({
  name: "read_file",
  description: "Reads a text file, or some of its lines.",
  properties: {
    path: FILE_PATH,
    from: string("The first line to read, counted from 1."),
    to: string("The last line to read."),
  },
  optional: ["from", "to"],
  run: async ({
    path: file,
    from,
    to,
  }) => {
    const text = await textOf(workspace, file);
    if (!from && !to) {
      return clip(text);
    }

    return clip(
      text
        .split("\n")
        .slice(Math.max(Number(from ?? 1) - 1, 0), to ? Number(to) : undefined)
        .join("\n"),
    );
  },
});

const editFile = ({ workspace }: Workbench): RepositoryTool => ({
  name: "edit_file",
  description:
    "Replaces a piece of a file. The old text must be in the file exactly once, so include enough around it.",
  properties: {
    path: FILE_PATH,
    old_text: string("The text to replace, exactly as it is in the file."),
    new_text: string("What to put there. Empty removes the old text."),
  },
  run: async ({
    path: file,
    old_text: oldText,
    new_text: newText,
  }) => {
    const text = await textOf(workspace, file);
    const count = oldText ? text.split(oldText).length - 1 : 0;
    if (count !== 1) {
      throw new Error(`The old text is in ${file} ${count} times; it must be there exactly once.`);
    }

    await write(
      workspace,
      file,
      text.replace(oldText, () => newText),
    );

    return `Changed ${file}.`;
  },
});

const replaceFile = ({ workspace }: Workbench): RepositoryTool => ({
  name: "write_file",
  description: "Makes a new file, or replaces a whole one. Use edit_file for a small change.",
  properties: { path: FILE_PATH, content: string("The whole file.") },
  run: async ({
    path: file,
    content,
  }) => {
    await write(workspace, file, content);
    return `Wrote ${file}.`;
  },
});

const deleteFile = ({ workspace }: Workbench): RepositoryTool => ({
  name: "delete_file",
  description: "Deletes a file.",
  properties: { path: FILE_PATH },
  run: async ({ path: file }) => {
    await textOf(workspace, file);
    await rm(await fileIn(workspace, file));
    return `Deleted ${file}.`;
  },
});

const runTests = ({ workspace }: Workbench): RepositoryTool => ({
  name: "run_tests",
  description:
    "Runs the repository's tests on the files as they are now, and returns the end of their output. It can take minutes.",
  properties: {},
  run: async (
    _input,
    {
      signal,
      onProgress = () => {},
    },
  ) => {
    const { passed, commands } = await testWorkspace(workspace, signal, onProgress);
    return `${passed ? "All tests passed." : "The tests failed."}\n\n${outputOf(commands)}`;
  },
});

const refreshDependencies = ({ workspace }: Workbench): RepositoryTool => ({
  name: "update_dependencies",
  description:
    "Installs the dependencies named in the manifests as you changed them, and refreshes the lock files. Run it after changing a manifest, and never edit a lock file by hand.",
  properties: {},
  run: async (
    _input,
    {
      signal,
      onProgress = () => {},
    },
  ) => {
    const commands = await updateDependencies(workspace, signal, onProgress);
    if (!commands.length) {
      return "This repository has no update commands set up, so its lock files can't be refreshed.";
    }

    return outputOf(commands);
  },
});

/** Makes the Agent's tool out of a description of one. */
const agentTool = (
  {
    name,
    description,
    properties,
    optional = [],
    run,
  }: RepositoryTool,
  inTurn: <Result>(work: () => Promise<Result>) => Promise<Result>,
): AgentTool => ({
  definition: {
    name,
    description,
    eager_input_streaming: true,
    input_schema: {
      type: "object",
      properties,
      required: Object.keys(properties).filter((key) => !optional.includes(key)),
    },
  },
  check: (input) =>
    checkFields(
      input,
      Object.fromEntries(
        Object.keys(properties).map((key) => [key, { type: "string" as const, required: !optional.includes(key) }]),
      ),
    ),
  run: (
    input,
    context,
  ) => inTurn(() => run(input as Record<string, string>, context)),
});

/** The tools an Agent gets for one worktree: looking around, changing files, and the repository's own tests. */
export function repositoryTools(
  workspace: Workspace,
  {
    clip,
    canEdit,
    canTest,
  }: {
    clip: (text: string) => string;
    canEdit: boolean;
    canTest: boolean;
  },
): AgentTool[] {
  // Calls of one turn arrive together, but edits to the same file have to happen one after the other.
  let last: Promise<unknown> = Promise.resolve();
  const inTurn = <Result>(work: () => Promise<Result>) => {
    const turn = last.then(work);

    last = turn.catch(() => {});

    return turn;
  };

  const makers = [
    listFiles,
    searchFiles,
    readLines,
    ...(canEdit ? [editFile, replaceFile, deleteFile] : []),
    ...(canTest ? [runTests] : []),
    ...(canEdit && canTest ? [refreshDependencies] : []),
  ];

  return makers.map((make) =>
    agentTool(
      make({
        workspace,
        clip,
      }),
      inTurn,
    ),
  );
}
