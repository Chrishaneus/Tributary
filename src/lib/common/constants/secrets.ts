/** What a secret may be named: letters, digits and _, since it's read from the variable SECRET_<name>. */
export const SECRET_NAME = /^[A-Za-z0-9_]+$/;

/** Variables holding secrets start with this prefix: {{secret.GITHUB_TOKEN}} reads SECRET_GITHUB_TOKEN. */
export const SECRET_PREFIX = "SECRET_";

/** The variable with the Claude API's key, the one secret without the prefix that can be saved in the app. */
export const CLAUDE_KEY_VARIABLE = "ANTHROPIC_API_KEY";

/** The longest value that can be saved: a service account's key is about 2,500 characters. */
export const MAX_SECRET_CHARACTERS = 50_000;

/** The variable with the token MCP clients send to run workflows. It can be saved in the app too. */
export const MCP_TOKEN_VARIABLE = "MCP_TOKEN";
export const MIN_MCP_TOKEN_CHARACTERS = 16;

/** The app's own settings that can be changed in it, by the variables that .env sets them with. */
export const APP_SETTINGS = ["HTTP_ALLOWED_HOSTS", "HTTP_BLOCK_PRIVATE", "GIT_SERVERS"] as const;
