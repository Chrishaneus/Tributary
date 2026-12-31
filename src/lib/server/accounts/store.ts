// Connected social accounts, kept in accounts.json in the data folder (readable only by its owner). Tokens
// stay on the server: the browser only ever gets summaries.
import path from "node:path";
import type { AccountProvider, AccountSummary } from "#lib/common/types.ts";
import type { Identity, TokenSet } from "#lib/server/accounts/types.ts";
import { JsonMapFile } from "#lib/server/storage/json-map-file.ts";

export interface StoredAccount extends Identity {
  provider: AccountProvider;
  tokens: TokenSet;
  connectedAt: string;
}

/** ACCOUNTS_FILE overrides where accounts are kept (the tests use a temporary file). */
export const accountsFile = () => path.resolve(process.env.ACCOUNTS_FILE || "data/accounts.json");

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
