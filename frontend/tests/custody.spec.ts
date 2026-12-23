import { randomUUID } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";

async function signIn(page: Page, email: string, password: string) {
  await page.goto("/sign-in");
  await page.getByLabel("Work email").fill(email);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/workspace$/);
  await page
    .getByRole("navigation", { name: "Workspace modules", exact: true })
    .getByRole("link", { name: "Requests & custody", exact: true })
    .click();
  await expect(
    page.getByRole("heading", { name: "Employee requests and custody" }),
  ).toBeVisible();
}

test("routes an employee equipment request through approval, handover, acknowledgment, and inspected return", async ({
  browser,
}, testInfo) => {
  test.setTimeout(60000);
  const password = process.env.TEST_DEMO_PASSWORD;
  test.skip(
    testInfo.project.name !== "desktop" || !password,
    "Requires a fictional seeded database and the desktop profile.",
  );
  if (!password) return;
  const purpose = `Equipment for workspace ${randomUUID().slice(0, 8)}`;
  const employeeContext = await browser.newContext();
  const managerContext = await browser.newContext();
  const inventoryContext = await browser.newContext();
  try {
    const employee = await employeeContext.newPage();
    const manager = await managerContext.newPage();
    const inventory = await inventoryContext.newPage();

    await signIn(employee, "noor.g@example.test", password);
    await employee
      .getByRole("button", { name: "New employee request" })
      .click();
    await employee.getByLabel("Request purpose").fill(purpose);
    await employee.getByLabel("Desired date").fill("2027-01-17");
    await employee
      .getByRole("combobox", { name: "Item", exact: true })
      .selectOption({ label: "DEMO-LAP-14 · 14-inch Business Laptop" });
    await employee.getByRole("button", { name: "Save request draft" }).click();
    await employee
      .getByRole("button", { name: "Submit employee request" })
      .click();
    await expect(
      employee.getByText("Employee request submitted."),
    ).toBeVisible();

    await signIn(manager, "mira.s@example.test", password);
    await manager.getByRole("button", { name: purpose }).click();
    await manager
      .getByLabel("HR decision reason")
      .fill("Approved for the employee's desk");
    await manager
      .getByRole("button", { name: "Approve employee request" })
      .click();
    await expect(manager.getByText("Request review recorded.")).toBeVisible();

    await signIn(inventory, "zayan.m@example.test", password);
    await inventory.getByRole("button", { name: purpose }).click();
    await inventory
      .getByRole("button", { name: "Fulfill DEMO-LAP-14" })
      .click();
    await inventory
      .getByRole("combobox", { name: "Source location" })
      .selectOption({ label: "Ground Floor Equipment Store (DEMO-STOCK)" });
    await inventory
      .getByRole("combobox", { name: "Asset tag" })
      .selectOption({ label: "DEMO-LHR-0002" });
    await inventory
      .getByLabel("Handover reason")
      .fill("Unit collected in person");
    await inventory.getByRole("button", { name: "Post handover" }).click();
    await expect(inventory.getByText("Handover posted.")).toBeVisible();

    await employee
      .getByRole("button", { name: "Asset custody", exact: true })
      .click();
    const asset = employee.locator("details").filter({
      has: employee.locator("summary").filter({ hasText: "DEMO-LHR-0002" }),
    });
    await asset.locator("summary").click();
    await asset.getByRole("button", { name: "Acknowledge custody" }).click();
    await expect(employee.getByText("Custody acknowledged.")).toBeVisible();
    await asset.locator("summary").click();
    await asset.getByRole("button", { name: "Return or report issue" }).click();
    await asset.getByLabel("Case reason").fill("Loaner collection complete");
    await asset.getByRole("button", { name: "Submit custody case" }).click();
    await expect(employee.getByText("Custody case submitted.")).toBeVisible();

    await inventory
      .getByRole("button", { name: "Returns and exceptions" })
      .click();
    await inventory
      .locator("summary")
      .filter({ hasText: "DEMO-LHR-0002" })
      .click();
    await inventory
      .getByRole("button", { name: "Review custody case" })
      .click();
    await inventory
      .getByRole("combobox", { name: "Intake location" })
      .selectOption({ label: "Ground Floor Equipment Store (DEMO-STOCK)" });
    await inventory
      .getByRole("combobox", { name: "Inspected condition" })
      .selectOption("GOOD");
    await inventory
      .getByLabel("Resolution note")
      .fill("Physical intake inspected and accepted");
    await inventory
      .getByRole("button", { name: "Complete custody case" })
      .click();
    await expect(inventory.getByText("Custody case completed.")).toBeVisible();

    await employee
      .getByRole("button", { name: "History", exact: true })
      .click();
    await asset.locator("summary").click();
    await expect(asset.getByText("Returned", { exact: true })).toBeVisible();
    await expect(
      asset.getByText(/Intake at Ground Floor Equipment Store/),
    ).toBeVisible();
    await employee.screenshot({
      path: testInfo.outputPath("custody-return.png"),
    });
  } finally {
    await Promise.all([
      employeeContext.close(),
      managerContext.close(),
      inventoryContext.close(),
    ]);
  }
});
