import { repositoryFolder } from "#lib/server/repositories/remotes.ts";
import { gitIn, repositorySettings } from "#lib/testing/repositories.ts";
import { expect, it } from "vitest";

it("makes the app's clone once, however many runs ask for it at the same moment", async () => {
  const settings = repositorySettings({
    name: "shared-clone",
    remote: "https://github.com/acme/shop.git",
  });
  const { signal } = new AbortController();
  const ask = () => Promise.all(Array.from({ length: 12 }, () => repositoryFolder(settings, signal)));
  const [clone] = await ask();

  // Kept as it is from then on: making it again would lock its settings, and another run would fail on that.
  gitIn(clone, "config", "core.bare", "true");
  gitIn(clone, "config", "--file", "config.lock", "held.by", "another-run");
  expect(new Set(await ask())).toEqual(new Set([clone]));
  expect(gitIn(clone, "rev-parse", "--is-bare-repository")).toBe("true");
});
