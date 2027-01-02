import { NODE_DEFAULTS } from "#lib/common/constants";
import { toolsFor } from "#lib/server/agent/tools.ts";
import type { AgentTool, ToolContext } from "#lib/server/agent/types.ts";
import { writeRepositories } from "#lib/server/repositories/store.ts";
import type { Workspace } from "#lib/server/repositories/types.ts";
import { prepareWorkspace } from "#lib/server/repositories/workspaces.ts";
import { newRepository, repositorySettings } from "#lib/testing/repositories.ts";
import { existsSync } from "node:fs";
import {
  readFile,
  symlink,
  writeFile,
} from "node:fs/promises";
import path from "node:path";
import {
  beforeEach,
  describe,
  expect,
  it,
} from "vitest";

const signal = new AbortController().signal;
const policy = { blockPrivate: false, allowedHosts: [] };

let workspace: Workspace;
let tools: AgentTool[];
let context: ToolContext;

beforeEach(async () => {
  const { folder } = newRepository();

  await writeRepositories({ repositories: [repositorySettings({ folder })] });
  workspace = await prepareWorkspace({
    repository: "shop",
    branch: "agent",
    base: "",
    signal,
    onProgress: () => {},
  });

  const config = { ...NODE_DEFAULTS.agent.config, httpTool: false, workspace: workspace.id };

  tools = await toolsFor(config, policy);
  context = { signal, policy, config };
});

const call = (
  name: string,
  input: Record<string, string> = {},
) => tools.find((tool) => tool.definition.name === name)!.run(input, context);

const inWorktree = (file: string) => path.join(workspace.folder, file);

describe("an Agent's repository tools", () => {
  it("look around, change files and run the tests", async () => {
    await call("write_file", {
      path: "src/new.js",
      content: "const total = 41;\n",
    });

    expect(await call("list_files")).toBe("answer.txt\nsrc/new.js\ntest.cjs");
    expect(await call("list_files", { folder: "src" })).toBe("src/new.js");
    expect(await call("search_files", { text: "41" })).toBe("answer.txt:1:41\nsrc/new.js:1:const total = 41;\n");
    expect(await call("search_files", { text: "nowhere" })).toBe("Nothing found.");
    expect(
      await call("read_file", {
        path: "test.cjs",
        from: "2",
        to: "2",
      }),
    ).toContain("report.txt");

    expect(await call("run_tests")).toMatch(/^The tests failed\.[^]*the answer is 41/);
    await call("edit_file", {
      path: "answer.txt",
      old_text: "41",
      new_text: "42",
    });
    expect(await call("run_tests")).toMatch(/^All tests passed\./);

    await call("delete_file", { path: "src/new.js" });
    expect(existsSync(inWorktree("src/new.js"))).toBe(false);
  });

  it("refresh the lock files with the repository's own commands, and keep what those change", async () => {
    expect(await call("update_dependencies")).toContain("no update commands");

    const updateCommands = [`node -e "require('fs').writeFileSync('lock.txt', 'new'); console.log('locked')"`];

    await writeRepositories({
      repositories: [
        repositorySettings({
          folder: workspace.repositoryFolder,
          updateCommands,
        }),
      ],
    });

    expect(await call("update_dependencies")).toMatch(/^\$ node -e [^]*\nlocked$/);
    expect(await readFile(inWorktree("lock.txt"), "utf8")).toBe("new");
  });

  it("make edits that arrive together one after the other", async () => {
    await call("write_file", {
      path: "a.txt",
      content: "one two three",
    });
    await Promise.all([
      call("edit_file", {
        path: "a.txt",
        old_text: "one",
        new_text: "1",
      }),
      call("edit_file", {
        path: "a.txt",
        old_text: "two",
        new_text: "$&",
      }),
      call("edit_file", {
        path: "a.txt",
        old_text: "three",
        new_text: "3",
      }),
    ]);

    expect(await readFile(inWorktree("a.txt"), "utf8")).toBe("1 $& 3");
  });

  it("refuse an edit that could mean several places", async () => {
    await call("write_file", {
      path: "a.txt",
      content: "x x",
    });

    await expect(
      call("edit_file", {
        path: "a.txt",
        old_text: "x",
        new_text: "y",
      }),
    ).rejects.toThrow("2 times");
    await expect(
      call("edit_file", {
        path: "a.txt",
        old_text: "",
        new_text: "y",
      }),
    ).rejects.toThrow("0 times");
  });

  it("stay in the worktree, and out of git's own files", async () => {
    const outside = path.join(path.dirname(workspace.folder), "outside.txt");

    await writeFile(outside, "private");
    await symlink(outside, inWorktree("link.txt"));

    for (const file of [
      "../outside.txt",
      outside,
      "link.txt",
      ".git",
      ".GIT/config",
      "src/../../x",
      "sub/.git/hooks/x",
      "",
    ]) {
      await expect(call("read_file", { path: file }), file).rejects.toThrow();
      await expect(
        call("write_file", {
          path: file,
          content: "changed",
        }),
        file,
      ).rejects.toThrow();
      await expect(call("delete_file", { path: file }), file).rejects.toThrow();
    }

    expect(await readFile(outside, "utf8")).toBe("private");
  });

  it("only read, and run no tests, when those are switched off, and are none without a repository", async () => {
    const names = async (patch: object) =>
      (
        await toolsFor(
          {
            ...context.config,
            ...patch,
          },
          policy,
        )
      ).map((tool) => tool.definition.name);

    expect(await names({ runTests: false })).not.toContain("run_tests");
    expect(
      await names({
        editFiles: false,
        runTests: false,
      }),
    ).toEqual(["list_files", "search_files", "read_file"]);
    expect(await names({ workspace: "" })).toEqual([]);
  });
});
