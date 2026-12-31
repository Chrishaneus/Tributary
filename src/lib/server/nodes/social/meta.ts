// Facebook Pages and Instagram accounts, through Meta's Graph API with the Page's own token (kept when the
// account was connected; Page tokens made from a long-lived sign-in don't expire).
import { GRAPH_VERSION } from "#lib/server/accounts/providers.ts";
import { getAccount } from "#lib/server/accounts/store.ts";

export const GRAPH = `https://graph.facebook.com/${GRAPH_VERSION}`;

export interface MetaPage {
  id: string;
  name: string;
  accessToken: string;
  instagram?: {
    id: string;
    username: string;
  };
}

/** The connected Meta account's Page, with its token. Throws saying what to fix. */
export async function metaPage(
  accountKey: string,
  pageId: string,
): Promise<MetaPage> {
  if (!accountKey.startsWith("meta:")) {
    throw new Error("Choose a Facebook account in the node's settings.");
  }

  const account = await getAccount(accountKey);
  if (!account) {
    throw new Error("That account isn't connected any more. Connect it under Settings, then choose it in the node.");
  }

  const pages = (account.extra?.pages as MetaPage[] | undefined) ?? [];
  if (!pageId) {
    throw new Error("Choose the Page in the node's settings.");
  }

  const page = pages.find((page) => page.id === pageId);
  if (!page) {
    throw new Error(
      `${account.name} doesn't manage that Page any more, or it was added after connecting. Reconnect the account under Settings.`,
    );
  }

  return page;
}
