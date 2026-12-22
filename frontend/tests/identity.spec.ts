import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";

test("signs in through the web session boundary and protects directory access on logout", async ({
  page,
}, testInfo) => {
  const password = process.env.TEST_DEMO_PASSWORD;
  test.skip(
    testInfo.project.name !== "desktop" || !password,
    "Requires desktop and an opted-in fictional seed database.",
  );
  if (!password) return;

  await page.goto("/workspace");
  await expect(page).toHaveURL(/\/sign-in$/);
  await page.getByLabel("Work email").fill("samira.q@example.test");
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/workspace$/);
  await page.goto("/");
  await expect(page).toHaveURL(/\/workspace$/);
  await page
    .getByRole("navigation", { name: "Workspace modules", exact: true })
    .getByRole("link", { name: "Directory", exact: true })
    .click();
  await expect(
    page.getByRole("heading", { name: "Directory", exact: true }).first(),
  ).toBeVisible();
  await page.getByRole("searchbox").fill("FIC-1003");
  await page.getByRole("button", { name: "Apply filters" }).click();
  await expect(
    page.getByRole("cell", { name: "Noor Gill", exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("cell", { name: "Samira Qureshi", exact: true }),
  ).toHaveCount(0);
  await page.screenshot({ path: testInfo.outputPath("directory.png") });
  await page
    .getByRole("combobox", { name: "Directory", exact: true })
    .selectOption("sites");
  await page.getByRole("searchbox").fill("");
  await page.getByRole("button", { name: "Apply filters" }).click();
  await expect(
    page.getByRole("cell", { name: "Lahore Pilot Office", exact: true }),
  ).toBeVisible();
  await page.getByRole("button", { name: "New record" }).click();
  const code = `E2E-${randomUUID().slice(0, 8).toUpperCase()}`;
  await page.getByLabel("Code", { exact: true }).fill(code);
  await page.getByLabel("Name", { exact: true }).fill(`Fixture ${code}`);
  await page.getByRole("button", { name: "Save record" }).click();
  await expect(
    page.getByRole("cell", { name: `Fixture ${code}`, exact: true }),
  ).toBeVisible();
  await page.getByRole("button", { name: `Edit Fixture ${code}` }).click();
  await page.getByRole("button", { name: "Archive record" }).click();
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Go back" })
    .click();
  await expect(
    page.getByRole("button", { name: "Archive record" }),
  ).toBeFocused();
  await page.getByRole("button", { name: "Archive record" }).click();
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Confirm action" })
    .click();
  await expect(page.getByRole("button", { name: "Close editor" })).toHaveCount(
    0,
  );
  await expect(
    page.getByRole("cell", { name: `Fixture ${code}`, exact: true }),
  ).toHaveCount(0);

  await page.getByRole("link", { name: "User access", exact: true }).click();
  await page
    .getByLabel("Account email")
    .fill(`e2e-${randomUUID()}@example.test`);
  await page.getByRole("button", { name: "Create invitation" }).click();
  await expect(page.getByLabel("One-time access code")).toHaveValue(
    /^[A-Za-z0-9_-]{43}$/,
  );
  await page.getByRole("button", { name: "Hide code" }).click();
  await page.getByLabel("Account menu").click();
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page).toHaveURL(/\/sign-in$/);
  await page.goto("/workspace");
  await expect(page).toHaveURL(/\/sign-in$/);
});
