// Connected social accounts, kept in accounts.json in the data folder (readable only by its owner). Tokens
// stay on the server: the browser only ever gets summaries.
import { mkdir, readFile } from "node:fs/promises";
import path from "node:path";
import type { AccountProvider, AccountSummary } from "#lib/common/accounts.ts";
import type { Identity, TokenSet } from "#lib/server/accounts/providers.ts";
import { writeFileWhole } from "#lib/server/storage/write-whole.ts";

export interface StoredAccount extends Identity {
  provider: AccountProvider;
  tokens: TokenSet;
  connectedAt: string;
}

/** ACCOUNTS_FILE overrides where accounts are kept (the tests use a temporary file). */
export const accountsFile = () => path.resolve(process.env.ACCOUNTS_FILE || "data/accounts.json");

export const accountKey = (provider: AccountProvider, id: string) => `${provider}:${id}`;

async function readAll(): Promise<Record<string, StoredAccount>> {
  try {
    const raw: unknown = JSON.parse(await readFile(accountsFile(), "utf8"));
    return typeof raw === "object" && raw !== null && !Array.isArray(raw) ? (raw as Record<string, StoredAccount>) : {};
  } catch {
    return {};
  }
}

// One change at a time, so two token refreshes can't lose each other's writes.
let queue: Promise<unknown> = Promise.resolve();

/** Changes one account (undefined removes it) and writes the file whole. */
export function updateAccount(
  key: string,
  change: (current: StoredAccount | undefined) => StoredAccount | undefined,
): Promise<void> {
  const next = queue.then(async () => {
    const all = await readAll();
    const changed = change(all[key]);
    if (changed) all[key] = changed;
    else delete all[key];
    await mkdir(path.dirname(accountsFile()), { recursive: true });
    await writeFileWhole(accountsFile(), JSON.stringify(all, null, 2) + "\n", { mode: 0o600 });
  });
  queue = next.catch(() => {});
  return next;
}

export async function getAccount(key: string): Promise<StoredAccount | undefined> {
  return (await readAll())[key];
}

/** Every connected account, without tokens, in the order they were connected. */
export async function listAccounts(): Promise<AccountSummary[]> {
  return Object.entries(await readAll())
    .sort(([, a], [, b]) => a.connectedAt.localeCompare(b.connectedAt))
    .map(([key, a]) => ({
      key,
      provider: a.provider,
      name: a.name,
      ...(a.tokens.expiresAt ? { expiresAt: a.tokens.expiresAt } : {}),
      refreshable: Boolean(a.tokens.refreshToken),
      ...(a.provider === "meta"
        ? {
            pages: (
              (a.extra?.pages as { id: string; name: string; instagram?: { id: string; username: string } }[]) ?? []
            ).map(({ id, name, instagram }) => ({ id, name, ...(instagram ? { instagram } : {}) })),
          }
        : {}),
    }));
}
