import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";

test("posts a transfer and independently approves a physical variance", async ({
  browser,
}, testInfo) => {
  test.setTimeout(60000);
  const password = process.env.TEST_DEMO_PASSWORD;
  test.skip(
    testInfo.project.name !== "desktop" || !password,
    "Requires fictional desktop fixtures.",
  );
  if (!password) return;
  const inventory = await browser.newContext();
  const manager = await browser.newContext();
  try {
    const officer = await inventory.newPage();
    const reviewer = await manager.newPage();
    for (const [page, email] of [
      [officer, "zayan.m@example.test"],
      [reviewer, "mira.s@example.test"],
    ] as const) {
      await page.goto("/sign-in");
      await page.getByLabel("Work email").fill(email);
      await page.getByLabel("Password", { exact: true }).fill(password);
      await page.getByRole("button", { name: "Sign in" }).click();
      await page
        .getByRole("navigation", { name: "Workspace modules", exact: true })
        .getByRole("link", { name: "Stock control", exact: true })
        .click();
    }
    const memo = `Relocate office paper ${randomUUID().slice(0, 8)}`;
    await officer.getByText("New transfer", { exact: true }).click();
    await officer
      .getByRole("combobox", { name: "From", exact: true })
      .selectOption({ label: "Ground Floor Equipment Store (DEMO-STOCK)" });
    await officer
      .getByRole("combobox", { name: "To", exact: true })
      .selectOption({ label: "Cabinet A (DEMO-CAB-A)" });
    await officer
      .getByRole("combobox", { name: "Item", exact: true })
      .selectOption({ label: "DEMO-PAPER-A4 · A4 Copy Paper, 80 gsm" });
    await officer.getByLabel("Quantity", { exact: true }).fill("2");
    await officer.getByLabel("Reason", { exact: true }).fill(memo);
    await officer.getByRole("button", { name: "Post transfer" }).click();
    await expect(officer.getByText(memo, { exact: true })).toBeVisible();
    await officer.getByRole("button", { name: "Physical counts" }).click();
    await officer.getByText("Start physical count", { exact: true }).click();
    await officer
      .getByRole("combobox", { name: "Location", exact: true })
      .selectOption({ label: "Cabinet A (DEMO-CAB-A)" });
    await officer
      .getByRole("combobox", { name: "Item", exact: true })
      .selectOption({ label: "DEMO-PAPER-A4 · A4 Copy Paper, 80 gsm" });
    await officer.getByRole("button", { name: "Create snapshot" }).click();
    const detail = officer.getByRole("region", { name: "Count detail" });
    await detail.getByLabel("Counted quantity").fill("3");
    await detail
      .getByLabel("Reason", { exact: true })
      .fill("Found a pack behind the cabinet shelf");
    await detail.getByRole("button", { name: "Save observation" }).click();
    await detail.getByRole("button", { name: "Submit count" }).click();
    await expect(detail.getByText("Submitted", { exact: true })).toBeVisible();

    await reviewer.getByRole("button", { name: "Physical counts" }).click();
    await reviewer
      .getByRole("article")
      .filter({ hasText: "Cabinet A" })
      .getByRole("button", { name: "Open count" })
      .first()
      .click();
    const approval = reviewer.locator("details").filter({
      has: reviewer.locator("summary").filter({ hasText: "Approve count" }),
    });
    await approval.locator("summary").click();
    await approval
      .getByLabel("Reason", { exact: true })
      .fill("Confirmed against physical count");
    await approval.getByRole("button", { name: "Approve count" }).click();
    await expect(reviewer.getByText("Count approved.")).toBeVisible();
    await reviewer.getByRole("button", { name: "Reconciliation" }).click();
    const balance = reviewer
      .getByRole("article")
      .filter({ hasText: "DEMO-CAB-A" });
    await expect(balance).toContainText("Balance 3 · Ledger 3 · Difference 0");
    const csv = await reviewer.request.get(
      "/api/v1/stock-control/ledger.csv?kind=TRANSFER",
    );
    expect(csv.ok()).toBeTruthy();
    expect(csv.headers()["content-type"]).toContain("text/csv");
    expect(await csv.text()).toContain(memo);
  } finally {
    await inventory.close();
    await manager.close();
  }
});
