/**
 * Stands in for a header or env value the settings page isn't shown (it may be a password or a key).
 * Sending it back keeps the value in the file.
 */
export const HIDDEN_VALUE = "••••••••";

/** Server names: also the first part of their tools' names in an Agent node. */
export const MCP_SERVER_NAME = /^[A-Za-z0-9_-]{1,32}$/;
