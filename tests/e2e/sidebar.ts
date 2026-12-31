import type { Page } from "@playwright/test";

/** Opens a tab of the left sidebar unless it's already open. */
export async function showTab(
  page: Page,
  name: "Nodes" | "Workflows",
) {
  const tab = page.getByRole("tab", { name: new RegExp(`^${name}`) });
  if ((await tab.getAttribute("aria-selected")) !== "true") {
    await tab.click();
  }
}

/** Opens a preset from the Workflows tab. */
export async function openPreset(
  page: Page,
  name: string,
) {
  await showTab(page, "Workflows");
  await page.getByRole("button", { name: new RegExp(name) }).click();
}
