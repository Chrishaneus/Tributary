import { repositoryProblems } from "#lib/common/repositories/checks.ts";
import { containerArguments } from "#lib/server/repositories/container.ts";
import { dockerEnvironment } from "#lib/server/repositories/environment.ts";
import { writeRepositories } from "#lib/server/repositories/store.ts";
import {
  commitWorkspace,
  diffOf,
  wasChanged,
} from "#lib/server/repositories/workspace-changes.ts";
import { prepareWorkspace } from "#lib/server/repositories/workspaces.ts";
import {
  gitIn,
  newRepository,
  repositorySettings,
} from "#lib/testing/repositories.ts";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import {
  beforeEach,
  describe,
  expect,
  it,
} from "vitest";

const signal = new AbortController().signal;

describe("containerArguments", () => {
  const args = (hasNetwork: boolean) =>
    containerArguments({
      name: "tributary-1",
      image: "node:24",
      folder: "/data/shop,1",
      user: "1000:1000",
      hasNetwork,
      command: ["npm", "test", "--", "--privileged"],
    });

  it("gives the worktree, its own home and nothing else, with git's pointer read-only", () => {
    const given = args(false);
    const mounts = given.filter((_arg, index) => given[index - 1] === "--mount");

    expect(mounts).toEqual([
      'type=bind,"source=/data/shop,1",target=/workspace',
      'type=bind,"source=/data/shop,1/.git",target=/workspace/.git,readonly',
      'type=bind,"source=/data/shop,1.home",target=/tributary-home',
    ]);
    expect(given).toEqual(expect.arrayContaining(["--user=1000:1000", "--cap-drop=ALL", "--network=none"]));
    // The command's own arguments come after the image, where Docker doesn't take them for its options.
    expect(given.slice(given.indexOf("node:24"))).toEqual(["node:24", "test", "--", "--privileged"]);
  });

  it("has the network only when it's allowed", () => {
    expect(args(true)).toContain("--network=bridge");
  });
});

it("Docker gets none of the app's secrets", () => {
  expect(
    dockerEnvironment({
      PATH: "/bin",
      DOCKER_HOST: "unix:///run/docker.sock",
      SECRET_TOKEN: "x",
      APP_PASSWORD: "y",
    }),
  ).toEqual({
    PATH: "/bin",
    DOCKER_HOST: "unix:///run/docker.sock",
  });
});

it("takes an image's name, and nothing that could be an option", () => {
  const problems = (image: string) =>
    repositoryProblems(
      repositorySettings({
        folder: "/code/shop",
        image,
      }),
      [],
    );

  for (const image of [
    "",
    "node:24",
    "ghcr.io/acme/ci-image:1.2",
    "localhost:5000/ci",
    `node@sha256:${"a".repeat(64)}`,
  ]) {
    expect(problems(image)).toEqual([]);
  }

  for (const image of ["--privileged", "node 24", "node;ls", "/node"]) {
    expect(problems(image)).toHaveLength(1);
  }
});

describe("another repository inside a worktree", () => {
  let mine: string;

  beforeEach(async () => {
    ({ folder: mine } = newRepository());
    await writeRepositories({ repositories: [repositorySettings({ folder: mine })] });
  });

  it("is refused before git goes into it, unless it's ignored", async () => {
    const workspace = await prepareWorkspace({
      repository: "shop",
      branch: "nested",
      base: "",
      signal,
      onProgress: () => {},
    });
    const nested = path.join(workspace.folder, "vendor");

    await mkdir(nested);
    gitIn(nested, "init", "--quiet");

    for (const work of [wasChanged, diffOf]) {
      await expect(work(workspace, signal)).rejects.toThrow("another git repository in the worktree, at vendor/");
    }

    await expect(commitWorkspace(workspace, "x", signal)).rejects.toThrow("another git repository");

    await writeFile(path.join(workspace.folder, ".gitignore"), "vendor\n");
    expect((await diffOf(workspace, signal)).files).toEqual([".gitignore"]);
  });
});
