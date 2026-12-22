import { expect, test } from "@playwright/test";
import { readFile } from "node:fs/promises";

test("drills from a scoped metric to a report and downloads the selected filter", async ({
  page,
}, info) => {
  const password = process.env.TEST_DEMO_PASSWORD;
  test.skip(
    info.project.name !== "desktop" || !password,
    "Requires the fictional desktop fixture.",
  );
  if (!password) return;
  await page.goto("/sign-in");
  await page.getByLabel("Business email").fill("mira.s@example.test");
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await page
    .getByRole("region", { name: "Key metrics" })
    .getByRole("link", { name: /Pending approvals/ })
    .click();
  await expect(
    page.getByRole("combobox", { name: "Report", exact: true }),
  ).toHaveValue("approvals");
  await page.getByRole("link", { name: "Insights and reports" }).click();
  await page
    .getByRole("button", { name: /Low-stock SKU locations.*View records/ })
    .click();
  await expect(
    page.getByText("No records match the current filters."),
  ).toBeVisible();
  await page
    .getByRole("combobox", { name: "Report", exact: true })
    .selectOption("inventory");
  await expect(
    page.getByRole("row").filter({ hasText: "DEMO-LHR-0001" }),
  ).toBeVisible();
  await page
    .getByRole("combobox", { name: "Category", exact: true })
    .selectOption({ label: "Computer Equipment" });
  await page.getByRole("button", { name: "Apply filters" }).click();
  await expect(
    page.getByRole("row").filter({ hasText: "DEMO-PAPER-A4" }),
  ).toHaveCount(0);
  const pending = page.waitForEvent("download");
  await page.getByRole("button", { name: "Export filtered CSV" }).click();
  const download = await pending;
  expect(download.suggestedFilename()).toBe("inventory.csv");
  const path = await download.path();
  expect(path).not.toBeNull();
  const csv = await readFile(path!, "utf8");
  expect(csv).toContain("DEMO-LHR-0001");
  expect(csv).not.toContain("DEMO-PAPER-A4");
  await page.getByRole("button", { name: "Inbox" }).click();
  await expect(
    page.getByRole("heading", { name: "Notification inbox" }),
  ).toBeVisible();
});
