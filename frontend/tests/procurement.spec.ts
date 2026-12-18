import { randomUUID } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";

async function signIn(page: Page, email: string, password: string) {
  await page.goto("/sign-in");
  await page.getByLabel("Business email").fill(email);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/workspace$/);
  await page.getByRole("link", { name: "Open procurement" }).click();
  await expect(
    page.getByRole("heading", { name: "Procurement and receiving" }),
  ).toBeVisible();
}

test("takes approved demand through an issued order, posted goods, and quarantined document upload", async ({
  browser,
}, testInfo) => {
  test.setTimeout(60000);
  const password = process.env.TEST_DEMO_PASSWORD;
  test.skip(
    testInfo.project.name !== "desktop" || !password,
    "Requires the desktop profile and fictional seed database.",
  );
  if (!password) return;
  const key = randomUUID().slice(0, 8).toUpperCase();
  const purpose = `Fixture procurement ${key}`;
  const po = `E2E-PO-${key}`;
  const receipt = `E2E-RX-${key}`;
  const stockroom = await browser.newContext();
  const approval = await browser.newContext();
  const purchasing = await browser.newContext();
  try {
    const inventory = await stockroom.newPage();
    const manager = await approval.newPage();
    const buyer = await purchasing.newPage();
    await signIn(inventory, "zayan.m@example.test", password);
    await inventory
      .getByRole("button", { name: "New purchase request" })
      .click();
    await inventory
      .getByRole("combobox", { name: "Department" })
      .selectOption({ label: "Lahore Pilot Office · Office Operations" });
    await inventory.getByLabel("Desired date").fill("2027-01-10");
    await inventory.getByLabel("Purpose").fill(purpose);
    await inventory
      .getByRole("combobox", { name: "Item", exact: true })
      .selectOption({ label: "DEMO-PAPER-A4 · A4 Copy Paper, 80 gsm" });
    await inventory.getByLabel("Requested quantity").fill("2");
    await inventory.getByRole("button", { name: "Save draft" }).click();
    await inventory
      .getByRole("button", { name: "Submit for approval" })
      .click();
    await expect(
      inventory.getByText("Request submitted for review."),
    ).toBeVisible();

    await signIn(manager, "mira.s@example.test", password);
    await manager.getByRole("button", { name: purpose }).click();
    await manager.getByLabel("Review reason").fill("Verified count and budget");
    await manager.getByRole("button", { name: "Approve request" }).click();
    await expect(manager.getByText("Request review recorded.")).toBeVisible();

    await signIn(buyer, "hamza.n@example.test", password);
    await buyer
      .getByRole("button", { name: "Purchase orders and receipts" })
      .click();
    await buyer.getByRole("button", { name: "New purchase order" }).click();
    await buyer
      .getByRole("combobox", { name: "Department" })
      .selectOption({ label: "Lahore Pilot Office · Office Operations" });
    await buyer
      .getByRole("combobox", { name: "Vendor", exact: true })
      .selectOption({ label: "Fictional Lahore Office Supply" });
    await buyer.getByLabel("PO number").fill(po);
    await buyer.getByLabel("Expected delivery").fill("2027-01-12");
    await buyer
      .getByRole("combobox", { name: "Approved demand" })
      .selectOption({ label: `DEMO-PAPER-A4 · ${purpose} (2 unallocated)` });
    await buyer
      .getByRole("combobox", { name: "Destination" })
      .selectOption({ label: "Ground Floor Equipment Store (DEMO-STOCK)" });
    await buyer.getByLabel("Ordered quantity").fill("2");
    await buyer.getByRole("button", { name: "Save order draft" }).click();
    await expect(buyer.getByRole("heading", { name: po })).toBeVisible();

    await manager
      .getByRole("button", { name: "Purchase orders and receipts" })
      .click();
    await manager.getByRole("button", { name: po, exact: true }).click();
    await manager
      .getByLabel("Order action reason")
      .fill("Approved order against demand");
    await manager.getByRole("button", { name: "Approve order" }).click();
    await expect(manager.getByText("Purchase order approved.")).toBeVisible();

    await buyer
      .getByRole("button", { name: "Back to purchase orders" })
      .click();
    await buyer.getByRole("button", { name: po, exact: true }).click();
    await buyer
      .getByLabel("Order action reason")
      .fill("Ready for internal release");
    await buyer.getByRole("button", { name: "Issue order" }).click();
    await expect(
      buyer.getByText("Purchase order issued internally."),
    ).toBeVisible();

    await inventory
      .getByRole("button", { name: "Purchase orders and receipts" })
      .click();
    await inventory.getByRole("button", { name: po, exact: true }).click();
    await inventory.getByRole("button", { name: "Receive goods" }).click();
    await inventory.getByLabel("Receipt reference").fill(receipt);
    await inventory.getByLabel("Receipt date").fill("2026-12-01");
    await inventory.getByLabel("Accepted quantity").fill("2");
    await inventory.getByRole("button", { name: "Post receipt" }).click();
    await expect(
      inventory.getByRole("heading", { name: receipt }),
    ).toBeVisible();
    await inventory.getByLabel("Document file").setInputFiles({
      buffer: Buffer.from("%PDF-1.4\nFictional delivery record\n%%EOF"),
      mimeType: "application/pdf",
      name: "fictional-delivery.pdf",
    });
    await inventory
      .getByRole("combobox", { name: "Document type" })
      .selectOption("DELIVERY_NOTE");
    await inventory.getByRole("button", { name: "Upload document" }).click();
    await expect(
      inventory.getByText("Document uploaded and held for a security scan."),
    ).toBeVisible();
    await expect(
      inventory.getByRole("link", { name: "Download fictional-delivery.pdf" }),
    ).toHaveCount(0);
    await inventory.screenshot({
      path: testInfo.outputPath("procurement-receipt.png"),
    });
  } finally {
    await Promise.all([
      stockroom.close(),
      approval.close(),
      purchasing.close(),
    ]);
  }
});
