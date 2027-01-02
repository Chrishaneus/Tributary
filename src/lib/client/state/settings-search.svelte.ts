/** The search on the settings page, and which of its sections have something to show for it. */
export const settingsSearch = $state<{
  query: string;
  /** By section id. */
  found: Record<string, boolean>;
}>({
  query: "",
  found: {},
});
