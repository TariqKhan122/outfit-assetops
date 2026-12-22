import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

const workspaces = [
  ["/workspace", "Workspace"],
  ["/workspace/inventory", "Inventory"],
  ["/workspace/procurement", "Procurement and receiving"],
  ["/workspace/custody", "Employee requests and custody"],
  ["/workspace/stock-control", "Stock control"],
  ["/workspace/maintenance", "Maintenance and asset lifecycle"],
  ["/workspace/insights", "Insights"],
  ["/workspace/directory", "Directory"],
  ["/workspace/access", "User access"],
  ["/workspace/account", "Account settings"],
] as const;

test("keeps every workspace usable across browser profiles with keyboard navigation and accessible markup", async ({
  page,
}, info) => {
  test.setTimeout(90000);
  const password = process.env.TEST_DEMO_PASSWORD;
  test.skip(!password, "Requires a fictional browser database.");
  if (!password) return;
  const signIn = await page.goto("/sign-in");
  expect(signIn?.headers()["x-frame-options"]).toBe("DENY");
  expect(signIn?.headers()["content-security-policy"]).toContain(
    "frame-ancestors 'none'",
  );
  const skip = page.getByRole("link", { name: "Skip to main content" });
  // Mobile WebKit's default Tab order omits ordinary links.
  if (info.project.name === "mobile-webkit") await skip.focus();
  else await page.keyboard.press("Tab");
  await expect(skip).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("main")).toBeFocused();
  await page.getByLabel("Business email").fill("samira.q@example.test");
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/workspace$/);
  const runAxe =
    info.project.name === "desktop" || info.project.name === "mobile";
  for (const [path, title] of workspaces) {
    await page.goto(path);
    await expect(
      page.getByRole("heading", { name: title, exact: true, level: 1 }),
    ).toBeVisible();
    await expect(page).toHaveTitle(new RegExp(title, "i"));
    const widths = await page.evaluate(() => ({
      viewport: innerWidth,
      page: document.documentElement.scrollWidth,
    }));
    expect(
      widths.page,
      `Page-level horizontal overflow at ${path}`,
    ).toBeLessThanOrEqual(widths.viewport + 1);
    if (runAxe) {
      const scan = await new AxeBuilder({ page })
        .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
        .analyze();
      expect
        .soft(
          scan.violations.map((issue) => ({
            id: issue.id,
            targets: issue.nodes.map((node) => node.target),
          })),
          path,
        )
        .toEqual([]);
    }
    if (info.project.name === "desktop") {
      const viewport = page.viewportSize()!;
      await page.setViewportSize({ width: 320, height: viewport.height });
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth),
        `320 CSS pixel reflow at ${path}`,
      ).toBeLessThanOrEqual(321);
      await page.keyboard.press("Tab");
      await expect(skip).toBeFocused();
      const unobscured = await skip.evaluate((link) => {
        const { x, y, width, height } = link.getBoundingClientRect();
        return link.contains(
          document.elementFromPoint(x + width / 2, y + height / 2),
        );
      });
      expect(unobscured, `Keyboard focus unobscured at ${path}`).toBe(true);
      await page.keyboard.press("Enter");
      await expect(page.getByRole("main")).toBeFocused();
      await page.setViewportSize(viewport);
    }
  }
});
