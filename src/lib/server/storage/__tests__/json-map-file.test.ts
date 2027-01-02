import {
  chmod,
  readdir,
  readFile,
  stat,
  writeFile,
} from "node:fs/promises";
import path from "node:path";
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import { JsonMapFile } from "#lib/server/storage/json-map-file.ts";
import { newFolder } from "#lib/testing/test-folder.ts";

let folder: string;
let file: string;
let store: JsonMapFile<{ n: number }>;

beforeEach(() => {
  folder = newFolder();
  file = path.join(folder, "things.json");
  store = new JsonMapFile(() => file, "things");
});
afterEach(() => vi.restoreAllMocks());

describe("JSON map files", () => {
  it("starts empty, keeps every change made at once, and is readable only by its owner", async () => {
    expect(await store.readAll()).toEqual({});
    await Promise.all([1, 2, 3].map((number) => store.update(`k${number}`, () => ({ n: number }))));
    expect(await store.readAll()).toEqual({
      k1: { n: 1 },
      k2: { n: 2 },
      k3: { n: 3 },
    });
    await store.update("k2", () => undefined);
    expect(await store.get("k2")).toBeUndefined();
    expect((await stat(file)).mode & 0o777).toBe(0o600);
  });

  it("moves a file that isn't JSON aside instead of writing over what was in it", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});

    await writeFile(file, '{"kept": {"n": 1}, broken');
    await store.update("new", () => ({ n: 2 }));
    expect(await store.readAll()).toEqual({ new: { n: 2 } });

    const aside = (await readdir(folder)).find((file) => file.startsWith("things.json.broken-"))!;

    expect(await readFile(path.join(folder, aside), "utf8")).toBe('{"kept": {"n": 1}, broken');
    expect(error).toHaveBeenCalledWith(expect.stringContaining("wasn't valid JSON"));
  });

  it("refuses a file it can't read, rather than take it for an empty one", async () => {
    await writeFile(file, JSON.stringify({ kept: { n: 1 } }));
    await chmod(file, 0o000);

    try {
      await expect(store.update("new", () => ({ n: 2 }))).rejects.toThrow("Couldn't read the things file");
    } finally {
      await chmod(file, 0o600);
    }

    expect(JSON.parse(await readFile(file, "utf8"))).toEqual({ kept: { n: 1 } });
  });
});

describe("with a keychain", () => {
  const reverse = (text: string) => [...text].reverse().join("");

  afterEach(() => vi.unstubAllGlobals());

  it("encrypts entries, also those from before, and keeps what it can't decrypt", async () => {
    const entries = new JsonMapFile<string>(() => file, "things");
    const stored = async () => JSON.parse(await readFile(file, "utf8")) as Record<string, string>;

    await entries.update("before", () => "one");
    vi.stubGlobal("__secretCipher", {
      encrypt: reverse,
      decrypt: reverse,
    });
    await entries.update("after", () => "two");

    const sealed = { before: 'keychain:v1:"eno"', after: 'keychain:v1:"owt"' };

    expect(await stored()).toEqual(sealed);
    expect(await entries.readAll()).toEqual({
      before: "one",
      after: "two",
    });

    vi.unstubAllGlobals();
    const log = vi.spyOn(console, "error").mockImplementation(() => {});

    expect(await entries.readAll()).toEqual({});
    expect(String(log.mock.calls[0])).toContain("Couldn't decrypt before");
    await entries.update("plain", () => "three");
    expect(await stored()).toEqual({
      ...sealed,
      plain: "three",
    });
  });
});
