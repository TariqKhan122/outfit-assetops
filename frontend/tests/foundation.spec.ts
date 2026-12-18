import { expect, test } from "@playwright/test";

test("renders the workspace and live API status without viewport overflow", async ({
  page,
}, testInfo) => {
  await page.goto("/");
  await expect(
    page.getByRole("heading", { name: "Outfit AssetOps" }),
  ).toBeVisible();
  await expect(page.getByText("Reachable", { exact: true })).toBeVisible();
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  await page.screenshot({ path: testInfo.outputPath("foundation.png") });
});

test("serves a minimal, non-cacheable liveness response", async ({
  request,
}, testInfo) => {
  test.skip(
    testInfo.project.name !== "desktop",
    "API behavior is independent of viewport.",
  );
  const response = await request.get(
    "http://127.0.0.1:3201/api/v1/health/live",
  );
  expect(response.status()).toBe(200);
  expect(response.headers()["cache-control"]).toBe("no-store");
  expect(await response.json()).toEqual({ status: "ok" });
});
