import { randomUUID } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";

async function signIn(page: Page, account: string, password: string) {
  await page.goto("/sign-in");
  await page.getByLabel("Work email").fill(account);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/workspace$/);
  const mobileNavigation = page.getByRole("button", {
    name: "Open navigation",
  });
  if (await mobileNavigation.isVisible()) {
    await mobileNavigation.click();
    await expect(
      page.getByRole("button", { name: "Close navigation" }),
    ).toHaveAttribute("aria-expanded", "true");
  }
  await page.getByRole("link", { name: "Open inventory" }).click();
  await expect(
    page.getByRole("heading", { name: "Inventory", exact: true }),
  ).toBeVisible();
}

test("registers a serialized asset through independent opening approval and displays the scoped QR label", async ({
  page,
  browser,
}, testInfo) => {
  const password = process.env.TEST_DEMO_PASSWORD;
  test.skip(
    testInfo.project.name !== "desktop" || !password,
    "Requires desktop and a fictional seed database.",
  );
  if (!password) return;
  const ref = `OPEN-${randomUUID().slice(0, 8).toUpperCase()}`;
  const tag = `LHR-${randomUUID().slice(0, 8).toUpperCase()}`;

  await signIn(page, "zayan.m@example.test", password);
  await page
    .getByRole("button", { name: "Opening reconciliation", exact: true })
    .click();
  await page.getByRole("button", { name: "Register an asset" }).click();
  const location = page.getByRole("combobox", {
    name: "Location",
    exact: true,
  });
  await expect(
    location.getByRole("option", { name: /Equipment Store/ }),
  ).toBeAttached();
  await location.selectOption({
    label: "Lahore Pilot Office · Ground Floor Equipment Store (DEMO-STOCK)",
  });
  await page
    .getByLabel("Source", { exact: true })
    .fill("Fictional handover register");
  await page.getByLabel("Reconciliation reference").fill(ref);
  await page.getByLabel("Item SKU").fill("DEMO-LAP-14");
  await page.getByLabel("Permanent asset tag").fill(tag);
  await page.getByRole("combobox", { name: "Condition" }).selectOption("GOOD");
  await page.getByRole("button", { name: "Preview reconciliation" }).click();
  await expect(page.getByText("1 of 1 rows are ready.")).toBeVisible();
  await page.getByRole("button", { name: "Submit for approval" }).click();
  await expect(
    page.getByText(`Sent ${ref} for independent review.`),
  ).toBeVisible();

  const reviewer = await browser.newContext();
  try {
    const reviewPage = await reviewer.newPage();
    await signIn(reviewPage, "mira.s@example.test", password);
    await reviewPage
      .getByRole("button", { name: "Opening reconciliation", exact: true })
      .click();
    await reviewPage.locator("summary").filter({ hasText: ref }).click();
    await reviewPage
      .getByLabel("Review note")
      .fill("Counted and independently verified");
    await reviewPage.getByRole("button", { name: "Approve and post" }).click();
    await reviewPage
      .getByRole("dialog")
      .getByRole("button", { name: "Confirm action" })
      .click();
    await expect(reviewPage.getByText("Review recorded.")).toBeVisible();
  } finally {
    await reviewer.close();
  }

  await page.getByRole("button", { name: "Asset register" }).click();
  await page.getByRole("searchbox", { name: "Find an asset" }).fill(tag);
  await page.getByRole("button", { name: "Apply filters" }).click();
  await page.getByRole("button", { name: tag, exact: true }).click();
  await expect(page.getByRole("heading", { name: tag })).toBeVisible();
  await expect(
    page.getByText("Opening registered", { exact: true }),
  ).toBeVisible();
  await page.getByRole("button", { name: "View QR label" }).click();
  await expect(page.getByRole("button", { name: "Print label" })).toBeEnabled();
  await page.screenshot({ path: testInfo.outputPath("asset-register.png") });
});

test("keeps the scoped asset register usable on a mobile viewport", async ({
  page,
}, testInfo) => {
  const password = process.env.TEST_DEMO_PASSWORD;
  test.skip(
    testInfo.project.name !== "mobile" || !password,
    "Requires the mobile profile and fictional seed.",
  );
  if (!password) return;
  await signIn(page, "zayan.m@example.test", password);
  await page.getByRole("button", { name: "Asset register" }).click();
  await page
    .getByRole("searchbox", { name: "Find an asset" })
    .fill("DEMO-LHR-0002");
  await page.getByRole("button", { name: "Apply filters" }).click();
  const register = page.getByRole("table", {
    name: "Serialized assets",
    exact: true,
  });
  const cards = register
    .getByRole("row")
    .filter({ has: page.getByRole("rowheader") });
  await expect(cards).toHaveCount(1);
  const action = cards.getByRole("button", {
    name: "DEMO-LHR-0002",
    exact: true,
  });
  await expect(action).toBeVisible();
  await expect(
    cards.getByRole("cell").filter({ hasText: "DEMO-LAP-14" }),
  ).toBeVisible();
  await expect(cards).toHaveCSS("display", "block");
  // Each labelled field must stack within the card without horizontal scrolling.
  expect(
    await cards.evaluate((row) => {
      const fields = Array.from(row.querySelectorAll("th, td"));
      return fields.map((field, index) => {
        const rect = field.getBoundingClientRect();
        const previous = fields[index - 1];
        if (
          (previous && rect.top < previous.getBoundingClientRect().bottom) ||
          rect.left < 0 ||
          rect.right > window.innerWidth ||
          field.scrollWidth > field.clientWidth
        )
          return "overflow";
        return field.getAttribute("data-column");
      });
    }),
  ).toEqual(["Asset tag", "Item", "Location", "Condition", "State"]);
  await action.focus();
  await expect(action).toBeFocused();
  await action.press("Enter");
  await expect(
    page.getByRole("heading", { name: "DEMO-LHR-0002" }),
  ).toBeVisible();
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  await page.screenshot({
    path: testInfo.outputPath("asset-register-mobile.png"),
  });
});
