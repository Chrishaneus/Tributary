import {
  mkdir,
  truncate,
  writeFile,
} from "node:fs/promises";
import path from "node:path";
import {
  beforeAll,
  describe,
  expect,
  it,
} from "vitest";
import { MAX_ATTACHMENT_BYTES } from "#lib/common/constants";
import { checkAttachmentSize, loadAttachment } from "#lib/server/nodes/files/attachment.ts";
import {
  fakeNetwork,
  open,
  signal,
} from "#lib/testing/social.ts";
import { testFolder } from "#lib/testing/test-folder.ts";

const net = fakeNetwork();
const inFolder = (name: string) => path.join(testFolder, "files", name);
const load = (reference: string) => loadAttachment(reference, signal(), open);

beforeAll(async () => {
  await mkdir(inFolder("photos"), { recursive: true });
  await writeFile(inFolder("photos/Cat 1.JPG"), "a photo");
  await writeFile(inFolder("empty.png"), "");
  await writeFile(inFolder("huge.mp4"), "x");
  await truncate(inFolder("huge.mp4"), MAX_ATTACHMENT_BYTES + 1);
});

describe("the file a node sends", () => {
  it("comes from the files folder, with its type from its name", async () => {
    expect(await load(" photos/Cat 1.JPG ")).toEqual({
      name: "Cat 1.JPG",
      type: "image/jpeg",
      kind: "image",
      bytes: Buffer.from("a photo"),
    });
  });

  it("stays inside the files folder", async () => {
    await expect(load("../outside.txt")).rejects.toThrow('Paths may not contain "..".');
    await expect(load("/etc/passwd")).rejects.toThrow("not an absolute path");
    await expect(load("file:///etc/passwd")).rejects.toThrow("There's no file");
  });

  it("comes from an address, with its type from the reply, or from the name when that says little", async () => {
    net.routes["https://cdn.test/a"] = () => new Response("gif", { headers: { "content-type": "image/gif" } });
    net.routes["https://cdn.test/b"] = () =>
      new Response("pdf", { headers: { "content-type": "application/octet-stream" } });

    expect(await load("https://cdn.test/a/latest?size=2")).toMatchObject({
      name: "latest.gif",
      type: "image/gif",
      kind: "image",
    });
    expect(await load("https://cdn.test/b/My%20report%22.pdf")).toMatchObject({
      name: "My report_.pdf",
      type: "application/pdf",
      kind: "file",
    });
  });

  it("follows the network rules", async () => {
    await expect(
      loadAttachment("http://127.0.0.1/a.png", signal(), {
        blockPrivate: true,
        allowedHosts: [],
      }),
    ).rejects.toThrow();
    expect(net.calls).toEqual([]);
  });

  it("explains what's wrong with it", async () => {
    net.routes["https://cdn.test/gone"] = () => new Response("", { status: 404 });
    await expect(load("https://cdn.test/gone.png")).rejects.toThrow("The file's address answered 404.");
    await expect(load("nope.png")).rejects.toThrow(`There's no file "nope.png" in the files folder.`);
    await expect(load("empty.png")).rejects.toThrow('"empty.png" is empty.');
    await expect(load("huge.mp4")).rejects.toThrow('"huge.mp4" is larger than 50 MB.');
    const photo = { name: "a.png", type: "image/png", kind: "image" as const, bytes: Buffer.alloc(6 * 1024 * 1024) };

    expect(() => checkAttachmentSize(photo, "WhatsApp", 5)).toThrow(
      'WhatsApp takes image files up to 5 MB; "a.png" is 6.0 MB.',
    );
  });
});
