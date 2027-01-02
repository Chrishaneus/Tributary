// providers.json: the providers set up in Settings, and the app-wide default. It holds addresses and the
// names of secrets, never keys. PROVIDERS_CONFIG names the file; by default it sits next to the workflows
// folder (data/providers.json).
import { BUILTIN_PROVIDERS, PROVIDER_KINDS } from "#lib/common/constants";
import {
  providerProblems,
  isBuiltinProvider,
  type ProviderConfig,
  type ProvidersFile,
} from "#lib/common/providers";
import { dataPath } from "#lib/server/storage/data-path.ts";
import { writeFileWhole } from "#lib/server/storage/write-whole.ts";
import { readFileSync, statSync } from "node:fs";
import { mkdir } from "node:fs/promises";
import path from "node:path";

export class ProvidersConfigError extends Error {}

export function providersPath(): string {
  if (process.env.PROVIDERS_CONFIG) {
    return path.resolve(process.env.PROVIDERS_CONFIG);
  }

  return path.join(path.dirname(dataPath("WORKFLOWS_DIR", "data/workflows")), "providers.json");
}

const STRING_FIELDS = [
  "label",
  "region",
  "projectId",
  "resource",
  "baseUrl",
  "apiKeySecret",
  "awsAccessKeySecret",
  "awsSecretKeySecret",
  "keySecret",
  "defaultModel",
  "refusalFallback",
] as const;

/** A provider from the file or the settings page, with only the fields it may have, trimmed. */
export function cleanProvider(raw: unknown): ProviderConfig {
  const fields = (typeof raw === "object" && raw !== null ? raw : {}) as Record<string, unknown>;
  const provider: ProviderConfig = {
    id: String(fields.id ?? "").trim(),
    kind: String(fields.kind ?? "") as ProviderConfig["kind"],
    label: "",
  };
  for (const field of STRING_FIELDS) {
    const value = typeof fields[field] === "string" ? (fields[field] as string).trim() : "";
    if (value || field === "label") {
      (provider as unknown as Record<string, string>)[field] = value;
    }
  }

  if (Array.isArray(fields.extraModels)) {
    const models = fields.extraModels.map((model) => String(model).trim()).filter(Boolean);
    if (models.length) {
      provider.extraModels = [...new Set(models)];
    }
  }

  return provider;
}

/** Checks a whole file's contents; throws saying what's wrong. */
export function checkProvidersFile(raw: unknown): ProvidersFile {
  const fields = (typeof raw === "object" && raw !== null ? raw : {}) as Record<string, unknown>;
  const providers: ProviderConfig[] = [];
  for (const entry of Array.isArray(fields.providers) ? fields.providers : []) {
    const provider = cleanProvider(entry);
    const problems = providerProblems(provider, providers);
    if (problems.length) {
      throw new ProvidersConfigError(`Provider "${provider.id || "?"}": ${problems[0]}`);
    }

    providers.push(provider);
  }

  const fallback = typeof fields.default === "string" ? fields.default.trim() : "";
  if (
    fallback &&
    !isBuiltinProvider(fallback) &&
    !providers.some((provider) => provider.id === fallback)
  ) {
    throw new ProvidersConfigError(`The default provider "${fallback}" isn't set up.`);
  }

  return { default: fallback, providers };
}

/** When the file was last changed. Another process of the app may do so, such as the open app while this one serves MCP. */
const changedAt = (file: string) => statSync(file, { throwIfNoEntry: false })?.mtimeMs ?? 0;

let cached:
  | {
      file: string;
      changed: number;
      value: ProvidersFile;
    }
  | undefined;

/** The file's contents; no file is an empty one. Read again when it changes. */
export async function readProviders(): Promise<ProvidersFile> {
  const file = providersPath();
  const changed = changedAt(file);
  if (cached?.file === file && cached.changed === changed) {
    return cached.value;
  }

  let text: string;
  try {
    // Read at once (it's small): every Claude node looks it up before it runs.
    text = readFileSync(file, "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") {
      return { default: "", providers: [] };
    }

    throw new ProvidersConfigError(`Couldn't read ${path.basename(file)}: ${(error as Error).message}`);
  }

  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch (error) {
    throw new ProvidersConfigError(`${path.basename(file)} isn't valid JSON: ${(error as Error).message}`);
  }

  const value = checkProvidersFile(raw);

  cached = { file, changed, value };

  return value;
}

/** Replaces the file's contents, after checking them. */
export async function writeProviders(next: unknown): Promise<ProvidersFile> {
  const value = checkProvidersFile(next);
  const file = providersPath();

  await mkdir(path.dirname(file), { recursive: true });
  await writeFileWhole(file, JSON.stringify(value, null, 2) + "\n");
  cached = { file, changed: changedAt(file), value };

  return value;
}

/** Forgets the cached file (for tests that write it directly). */
export function forgetProviders() {
  cached = undefined;
}

/** The built-in providers, as entries like the others. */
export const builtinProviders = (): ProviderConfig[] =>
  BUILTIN_PROVIDERS.map((id) => ({ id, kind: id, label: PROVIDER_KINDS.find((kind) => kind.kind === id)!.name }));
