import { expect, test } from "@playwright/test";

test("mobile navigation menu opens and navigates", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Open menu" }).click();
  const nav = page.getByRole("navigation", { name: "Mobile" });
  await expect(nav).toBeVisible();
  await nav.getByRole("link", { name: "Airports" }).click();
  await expect(page).toHaveURL(/\/airports$/);
  await expect(nav).toBeHidden();
});

test("mobile pages do not scroll horizontally", async ({ page }) => {
  for (const path of ["/", "/airports", "/analytics", "/about", "/airports/LHR"]) {
    await page.goto(path);
    await page.waitForLoadState("networkidle");
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(overflow, `horizontal overflow on ${path}`).toBeLessThanOrEqual(1);
  }
});
