/**
 * Goes up when the settings page changes the MCP servers file, so node settings that list servers or
 * tools read them again.
 */
export const mcpServersFile = $state({ version: 0 });

export function mcpServersChanged(): void {
  mcpServersFile.version++;
}
