import { expect, test } from "@playwright/test";

test("reports an employee fault and releases repaired equipment to existing custody", async ({
  browser,
}, info) => {
  const password = process.env.TEST_DEMO_PASSWORD;
  test.skip(
    info.project.name !== "desktop" || !password,
    "Requires fictional desktop fixtures.",
  );
  if (!password) return;
  const employeeContext = await browser.newContext();
  const technicianContext = await browser.newContext();
  try {
    const employee = await employeeContext.newPage();
    const technician = await technicianContext.newPage();
    for (const [page, email] of [
      [employee, "noor.g@example.test"],
      [technician, "asad.s@example.test"],
    ] as const) {
      await page.goto("/sign-in");
      await page.getByLabel("Business email").fill(email);
      await page.getByLabel("Password", { exact: true }).fill(password);
      await page.getByRole("button", { name: "Sign in" }).click();
      await page
        .getByRole("link", { name: "Maintenance and lifecycle" })
        .click();
    }
    await employee
      .locator("summary")
      .filter({ hasText: "Report a fault" })
      .click();
    await employee
      .getByRole("combobox", { name: "Asset", exact: true })
      .selectOption({ label: "DEMO-LHR-0001 · 14-inch Business Laptop" });
    await employee
      .getByRole("combobox", { name: "Fault category" })
      .selectOption("HARDWARE");
    await employee
      .getByRole("combobox", { name: "Priority" })
      .selectOption("HIGH");
    await employee.getByLabel("Description").fill("Fictional charging fault");
    await employee.getByRole("button", { name: "Submit fault report" }).click();
    await expect(employee.getByText("Fault report recorded.")).toBeVisible();

    await technician.reload();
    await technician
      .getByRole("article")
      .filter({ hasText: "DEMO-LHR-0001" })
      .getByRole("button", { name: "Open ticket" })
      .click();
    const ticket = technician.getByRole("region", { name: "Ticket detail" });
    await ticket.getByRole("button", { name: "Triage", exact: true }).click();
    await ticket
      .getByLabel("Work or transition notes")
      .fill("Inspect the power supply");
    await ticket.getByLabel("Make equipment unavailable now").check();
    await ticket
      .getByRole("combobox", { name: "Technician" })
      .selectOption({ label: "Asad Saleem" });
    await ticket.getByLabel("Scheduled date").fill("2026-12-20");
    await ticket.getByRole("button", { name: "Record triage" }).click();
    await expect(
      ticket.getByText("Triaged · Equipment In maintenance"),
    ).toBeVisible();
    await expect(ticket.getByText("Technician Asad Saleem")).toBeVisible();
    await ticket.getByRole("button", { name: "Start", exact: true }).click();
    await ticket
      .getByLabel("Work or transition notes")
      .fill("Replace the fictional charger");
    await ticket.getByRole("button", { name: "Record start" }).click();
    await ticket.getByRole("button", { name: "Resolve", exact: true }).click();
    await ticket
      .getByLabel("Work or transition notes")
      .fill("Passed charging and safety checks");
    await ticket
      .getByRole("combobox", { name: "Inspected condition" })
      .selectOption("GOOD");
    await ticket.getByLabel("Service completion date").fill("2026-12-20");
    await ticket.getByRole("button", { name: "Record resolve" }).click();
    await ticket.getByRole("button", { name: "Close", exact: true }).click();
    await ticket
      .getByLabel("Work or transition notes")
      .fill("Released to original employee custody");
    await ticket.getByLabel("Condition and release checked").check();
    await ticket.getByRole("button", { name: "Record close" }).click();
    await expect(ticket.getByText("Closed · Equipment Assigned")).toBeVisible();
  } finally {
    await Promise.all([employeeContext.close(), technicianContext.close()]);
  }
});
