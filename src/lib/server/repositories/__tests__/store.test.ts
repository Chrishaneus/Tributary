import {
  describe,
  expect,
  it,
} from "vitest";
import { commandProblem, splitCommand } from "#lib/common/repositories/commands.ts";
import { repositoryProblems } from "#lib/common/repositories/checks.ts";
import {
  findRepository,
  readRepositories,
  writeRepositories,
} from "#lib/server/repositories/store.ts";
import { repositorySettings } from "#lib/testing/repositories.ts";

describe("repositories.json", () => {
  it("is empty until something is saved, and refuses settings with problems", async () => {
    expect(await readRepositories()).toEqual([]);
    await expect(writeRepositories({ repositories: [{ name: "shop" }] })).rejects.toThrow(
      'Repository "shop": Enter the repository\'s address, a folder, or both.',
    );
    expect(await readRepositories()).toEqual([]);
  });

  it("finds a repository by its name, or by any form of its address", async () => {
    await writeRepositories({
      repositories: [
        repositorySettings({
          name: "shop",
          remote: "git@github.com:acme/shop.git",
        }),
        repositorySettings({
          name: "api",
          remote: "https://gitlab.com/acme/tools/api",
        }),
        repositorySettings({
          name: "fork",
          remote: "https://github.com/me/api.git",
        }),
        repositorySettings({
          name: "local",
          remote: "",
          folder: "/home/me/local",
        }),
      ],
    });

    for (const wanted of ["Shop", "acme/shop", "https://github.com/acme/shop", "ssh://git@github.com/acme/shop.git"]) {
      expect((await findRepository(wanted)).name, wanted).toBe("shop");
    }

    expect((await findRepository("tools/api")).name).toBe("api");
    expect((await findRepository("/home/me/local/")).name).toBe("local");
    for (const wanted of ["", "other/shop", "hop", "me/other", "https://evil.example/acme/shop"]) {
      await expect(findRepository(wanted), wanted).rejects.toThrow("isn't set up");
    }
  });
});

describe("repositoryProblems", () => {
  it.each([
    [{ name: "../x" }, "The name may only"],
    [{ remote: "https://me:token@github.com/a/b" }, "Leave the sign-in out"],
    [{ remote: "ext::sh -c touch" }, "The address must be like"],
    [{ remote: "--upload-pack=x" }, "The address must be like"],
    [{ remote: "git@github.com:a/b.git", tokenSecret: "T" }, "A token only works with"],
    [{ folder: "code/shop" }, "whole path"],
    [{ testCommands: ["npm test && rm x"] }, "uses shell syntax"],
    [{ timeoutMinutes: 0 }, "Commands may take"],
  ])("explains %o", (settings, message) => {
    const repository = repositorySettings({
      remote: "https://github.com/a/b",
      ...settings,
    });

    expect(repositoryProblems(repository, []).join(" ")).toContain(message);
  });
});

describe("commands", () => {
  it("are split into a program and its arguments", () => {
    expect(splitCommand(`node -e "a b" 'c d' --name="x y" z`)).toEqual(["node", "-e", "a b", "c d", "--name=x y", "z"]);
  });

  it("can have shell characters only inside quotes", () => {
    expect(commandProblem('node -e "a; b > c"')).toBeUndefined();
    expect(commandProblem('npm test "x')).toContain("isn't closed");
    expect(commandProblem("CI=1 npm test")).toContain("must start with a program");
    for (const command of ["a | b", "a; b", "a > b", "a $(b)", "a `b`", "a & b"]) {
      expect(commandProblem(command), command).toContain("shell syntax");
    }
  });
});
