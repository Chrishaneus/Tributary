// Connected social accounts, kept in accounts.json in the data folder (readable only by its owner). Tokens
// stay on the server: the browser only ever gets summaries.
import type { StoredAccount } from "#lib/server/accounts/types.ts";
import type { AccountProvider, AccountSummary } from "#lib/common/types";
import { dataPath } from "#lib/server/storage/data-path.ts";
import { JsonMapFile } from "#lib/server/storage/json-map-file.ts";

/** ACCOUNTS_FILE overrides where accounts are kept (the tests use a temporary file). */
export const accountsFile = () => dataPath("ACCOUNTS_FILE", "data/accounts.json");

export const accountKey = (
  provider: AccountProvider,
  id: string,
) => `${provider}:${id}`;

const accounts = new JsonMapFile<StoredAccount>(accountsFile, "connected accounts");
const readAll = () => accounts.readAll();

/** Changes one account (undefined removes it) and writes the file whole. */
export function updateAccount(
  key: string,
  change: (current: StoredAccount | undefined) => StoredAccount | undefined,
): Promise<void> {
  return accounts.update(key, change);
}

export async function getAccount(key: string): Promise<StoredAccount | undefined> {
  return (await readAll())[key];
}

/** Every connected account, without tokens, in the order they were connected. */
export async function listAccounts(): Promise<AccountSummary[]> {
  return Object.entries(await readAll())
    .sort(([, first], [, second]) => first.connectedAt.localeCompare(second.connectedAt))
    .map(([key, account]) => ({
      key,
      provider: account.provider,
      name: account.name,
      ...(account.tokens.expiresAt ? { expiresAt: account.tokens.expiresAt } : {}),
      refreshable: Boolean(account.tokens.refreshToken),
      ...(account.provider === "meta"
        ? {
            pages: (
              (account.extra?.pages as {
                id: string;
                name: string;
                instagram?: {
                  id: string;
                  username: string;
                };
              }[]) ?? []
            ).map(({ id, name, instagram }) => ({ id, name, ...(instagram ? { instagram } : {}) })),
          }
        : {}),
    }));
}
