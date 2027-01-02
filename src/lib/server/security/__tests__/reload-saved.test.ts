import { saveSecret, secretsFile } from "#lib/server/security/saved-secrets.ts";
import { settingsFile } from "#lib/server/security/saved-settings.ts";
import { reloadSavedValues } from "#lib/server/security/secrets.ts";
import { writeFileWhole } from "#lib/server/storage/write-whole.ts";
import {
  rm,
  utimes,
  writeFile,
} from "node:fs/promises";
import {
  afterEach,
  expect,
  it,
  vi,
} from "vitest";

const value = (name: string) => process.env[name];

afterEach(async () => {
  await rm(secretsFile(), { force: true });
  await rm(settingsFile(), { force: true });
  reloadSavedValues();
  vi.restoreAllMocks();
});

it("takes over what another process of the app saved, changed and deleted", async () => {
  await saveSecret("SECRET_RELOAD_A", "mine");
  reloadSavedValues();

  await writeFile(
    secretsFile(),
    JSON.stringify({
      SECRET_RELOAD_A: "changed",
      SECRET_RELOAD_B: "added",
    }),
  );
  await writeFile(settingsFile(), JSON.stringify({ HTTP_ALLOWED_HOSTS: "example.com" }));
  reloadSavedValues();
  expect(value("SECRET_RELOAD_A")).toBe("changed");
  expect(value("SECRET_RELOAD_B")).toBe("added");
  expect(value("HTTP_ALLOWED_HOSTS")).toBe("example.com");

  await writeFile(secretsFile(), JSON.stringify({ SECRET_RELOAD_B: "added" }));
  await rm(settingsFile());
  reloadSavedValues();
  expect(value("SECRET_RELOAD_A")).toBeUndefined();
  expect(value("SECRET_RELOAD_B")).toBe("added");
  expect(value("HTTP_ALLOWED_HOSTS")).toBeUndefined();
});

it("notices a value of the same length that was saved within the same moment", async () => {
  const moment = new Date();

  for (const saved of ["one", "two"]) {
    await writeFileWhole(secretsFile(), JSON.stringify({ SECRET_RELOAD_A: saved }));
    await utimes(secretsFile(), moment, moment);
    reloadSavedValues();
    expect(value("SECRET_RELOAD_A")).toBe(saved);
  }
});

it("keeps the values it has when the file can't be read, and never touches the environment's own", async () => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.stubEnv("SECRET_RELOAD_OWN", "environment");

  await writeFile(
    secretsFile(),
    JSON.stringify({
      SECRET_RELOAD_OWN: "saved",
      SECRET_RELOAD_C: "kept",
    }),
  );
  reloadSavedValues();
  await writeFile(secretsFile(), "{ broken");
  reloadSavedValues();
  expect(value("SECRET_RELOAD_C")).toBe("kept");

  await rm(secretsFile());
  reloadSavedValues();
  expect(value("SECRET_RELOAD_C")).toBeUndefined();
  expect(value("SECRET_RELOAD_OWN")).toBe("environment");
  vi.unstubAllEnvs();
});
