import { expect, test } from "@playwright/test";

test.describe("core user flows", () => {
  test("homepage shows live statistics, highlights and navigation", async ({ page }) => {
    await page.goto("/");
    await expect(page.getByRole("heading", { level: 1, name: "The world in flight." })).toBeVisible();
    await expect(
      page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Live Map" }),
    ).toBeVisible();
    // Demo mode serves 600 simulated aircraft and the statistics say where data comes from.
    await expect(page.getByText("Aircraft tracked").first()).toBeVisible();
    await expect(page.getByText(/demonstration data/)).toBeVisible();
    await expect(page.getByRole("heading", { name: "Busiest airports right now" })).toBeVisible();
    await expect(page.getByText("© 2026 AeroTrack. Created by Alchin Daryabarijavad.")).toBeVisible();
  });

  test("global search links to an airport page", async ({ page }) => {
    await page.goto("/");
    await page.getByRole("combobox", { name: /Search flights/ }).fill("heathrow");
    const option = page.getByRole("option", { name: /LHR · London Heathrow/ });
    await expect(option).toBeVisible();
    await option.click();
    await expect(page).toHaveURL(/\/airports\/LHR$/);
    await expect(page.getByRole("heading", { level: 1, name: "London Heathrow Airport" })).toBeVisible();
  });

  test("live map labels demo data, searches and opens an aircraft panel", async ({ page }) => {
    await page.goto("/map");
    await expect(page.getByText("Demonstration mode: aircraft shown are simulated")).toBeVisible();
    await expect(page.getByRole("status").filter({ hasText: "Demo data" })).toBeVisible();

    await page.getByRole("combobox", { name: /Search aircraft/ }).fill("DEMO001");
    await page.getByRole("option", { name: /DEMO001/ }).click();
    const panel = page.getByRole("complementary", { name: /Details for DEMO001/ });
    await expect(panel).toBeVisible();
    await expect(panel.getByText("Flight data")).toBeVisible();
    await expect(page).toHaveURL(/ac=de0000/);

    await page.keyboard.press("Escape");
    await expect(panel).toBeHidden();
  });

  test("map filters narrow the visible aircraft", async ({ page }) => {
    await page.goto("/map");
    await page.getByRole("button", { name: "Filters" }).click();
    const summary = page.getByText(/Showing .* of .* aircraft/);
    await expect(summary).toContainText("of 600 aircraft");
    await page.getByLabel("Airline (ICAO designator)").fill("ZZZ");
    await expect(summary).toContainText("Showing 0 of 600");
    await page.getByRole("button", { name: "Reset filters" }).click();
    await expect(summary).toContainText("Showing 600 of 600");
  });

  test("airport directory filters and paginates", async ({ page }) => {
    await page.goto("/airports");
    await page.getByPlaceholder("Name, city, IATA or ICAO code").fill("zurich");
    await expect(page).toHaveURL(/q=zurich/);
    const link = page.getByRole("link", { name: "Zürich Airport" });
    await expect(link).toBeVisible();
    await link.click();
    await expect(page.getByRole("heading", { level: 1, name: "Zürich Airport" })).toBeVisible();
    await expect(page.getByRole("heading", { name: /Runways/ })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Live arrivals and departures" })).toBeVisible();
    await expect(
      page.getByText("Full schedules are not configured on this deployment.", { exact: false }),
    ).toBeVisible();
  });

  test("analytics dashboard renders charts with table alternatives", async ({ page }) => {
    await page.goto("/analytics");
    await expect(page.getByRole("heading", { name: "Altitude distribution" })).toBeVisible();
    const card = page.locator("section", {
      has: page.getByRole("heading", { name: "Altitude distribution" }),
    });
    await card.getByRole("button", { name: "View table" }).click();
    await expect(card.getByRole("columnheader", { name: "Altitude" })).toBeVisible();
  });

  test("contact form validates and never claims unsent messages were delivered", async ({ page }) => {
    await page.goto("/contact");
    await page.getByRole("button", { name: "Send message" }).click();
    await expect(page.getByText("Enter your name.")).toBeVisible();
    await page.getByLabel("Name").fill("Test Pilot");
    await page.getByLabel("Email").fill("pilot@example.com");
    await page.getByLabel("Subject").fill("Feedback");
    await page.getByLabel("Message").fill("The live map is very helpful.");
    await page.getByRole("button", { name: "Send message" }).click();
    await expect(page.getByText(/Your message was not sent/)).toBeVisible();
    await expect(page.getByLabel("Name")).toHaveValue("Test Pilot");
  });

  test("account pages explain when accounts are not configured", async ({ page }) => {
    await page.goto("/login");
    await expect(page.getByRole("heading", { name: "Accounts are not available" })).toBeVisible();
    await page.goto("/my-flights");
    await expect(page.getByText(/User accounts are not configured/)).toBeVisible();
    await page.goto("/auth/confirm?token_hash=0123456789abcdef0123&type=email");
    await expect(page.getByRole("heading", { name: "Accounts are not available" })).toBeVisible();
  });

  test("unknown pages show a helpful 404", async ({ page }) => {
    const response = await page.goto("/this-does-not-exist");
    expect(response?.status()).toBe(404);
    await expect(page.getByRole("heading", { name: "This page has left the radar" })).toBeVisible();
  });

  test("theme toggle switches between dark and light", async ({ page }) => {
    await page.goto("/about");
    const html = page.locator("html");
    await expect(html).toHaveAttribute("data-theme", "dark");
    await page.getByRole("button", { name: /Theme: dark/ }).click();
    await expect(html).toHaveAttribute("data-theme", "light");
    await page.reload();
    await expect(html).toHaveAttribute("data-theme", "light");
  });
});
