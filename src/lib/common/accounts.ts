/**
 * The services accounts can be connected for. Meta covers Facebook Pages, Instagram and Messenger;
 * Microsoft covers Teams.
 */
export type AccountProvider = "meta" | "x" | "reddit" | "linkedin" | "tiktok" | "microsoft";

export const ACCOUNT_PROVIDERS: AccountProvider[] = ["meta", "x", "reddit", "linkedin", "tiktok", "microsoft"];

/** A connected account as the browser sees it: never its tokens. */
export interface AccountSummary {
  /** "<provider>:<id on the network>", which nodes store. */
  key: string;
  provider: AccountProvider;
  name: string;
  /** When its token stops working without a refresh, if it does. */
  expiresAt?: number;
  /** Whether the app can renew the token by itself. */
  refreshable: boolean;
  /** Meta: the Pages it manages, and their linked Instagram accounts. */
  pages?: {
    id: string;
    name: string;
    instagram?: {
      id: string;
      username: string;
    };
  }[];
}

/** What the settings show for a network. */
export interface ProviderStatus {
  id: AccountProvider;
  name: string;
  /** Whether SECRET_<ID>_CLIENT_ID and SECRET_<ID>_CLIENT_SECRET are set. */
  configured: boolean;
  /** The secrets to set, such as SECRET_X_CLIENT_ID. */
  secrets: [string, string];
  note: string;
  /** A second way to connect that asks for permissions only approved apps get, such as LinkedIn's company pages. */
  optional?: {
    id: string;
    label: string;
  };
}
