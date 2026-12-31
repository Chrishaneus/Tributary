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
