import type { RequestBody, NetworkPolicy } from "#lib/server/security";
import type {
  AwsConfig,
  AzureConfig,
  GcpConfig,
} from "#lib/common/types";

/** One entry of a folder listing, the same shape as the File node's. */
export interface ListEntry {
  name: string;
  type: "file" | "folder";
  size: number | null;
  modified: string | null;
}

export interface ServiceAccountKey {
  client_email: string;
  private_key: string;
  private_key_id?: string;
  project_id?: string;
  token_uri: string;
}

/** One signed call to an AWS service. */
export interface AwsCall {
  service: "s3" | "lambda" | "sqs";
  method: "GET" | "PUT" | "POST";
  url: string;
  headers?: Record<string, string>;
  body?: RequestBody;
}

/** One AWS node's run: its settings, with `key` and `content` filled in. */
export interface AwsRun {
  config: AwsConfig;
  key: string;
  content: string;
  input: string;
  signal: AbortSignal;
  policy: NetworkPolicy;
}

export interface StorageAccount {
  name: string;
  /** The blob service's address, such as https://acct.blob.core.windows.net (or an emulator's). */
  blobEndpoint: string;
  /** Base64 account key, for SharedKey signing. */
  key?: string;
  /** A SAS token, used instead of a key. */
  sas?: string;
}

export interface BlobRequest {
  account: StorageAccount;
  method: "GET" | "PUT";
  path: string;
  query?: Record<string, string>;
  headers?: Record<string, string>;
  body?: string | Uint8Array<ArrayBuffer>;
  signal: AbortSignal;
  policy: NetworkPolicy;
}

/** One Azure node's run: its settings, with `blob`, `content` and `url` filled in. */
export interface AzureRun {
  config: AzureConfig;
  blob: string;
  content: string;
  url: string;
  input: string;
  signal: AbortSignal;
  policy: NetworkPolicy;
}

/** One Google Cloud node's run: its settings, with `object`, `content` and `url` filled in, and its key. */
export interface GcpRun {
  config: GcpConfig;
  key: ServiceAccountKey;
  object: string;
  content: string;
  url: string;
  input: string;
  signal: AbortSignal;
  policy: NetworkPolicy;
}

export interface GoogleTokenReply {
  access_token: string;
  id_token: string;
  expires_in: number;
}
