import { test, expect, type Page, type TestInfo } from "@playwright/test";
import { jazzGroup, publishRecap, recordWeekend, routines, solo, weekend } from "./recap-fixture";

let pageErrors: string[] = [];

test.beforeEach(async ({ page }, testInfo) => {
  pageErrors = [];
  page.on("pageerror", error => pageErrors.push(error.message));
  await page.setExtraHTTPHeaders({ "X-Forwarded-For": `10.${testInfo.workerIndex}.7.1` });
});

test.afterEach(() => {
  expect(pageErrors, "the page threw while the test ran").toEqual([]);
});

async function shoot(page: Page, testInfo: TestInfo, name: string) {
  await page.evaluate(() => document.fonts.ready);
  const path = testInfo.outputPath(`${name}.png`);
  await page.screenshot({ path, fullPage: true });
  await testInfo.attach(name, { path, contentType: "image/png" });
}

/** Waits until every video's poster and every image has loaded, so screenshots are whole. */
async function settle(page: Page) {
  await expect(async () => {
    await page.reload();
    await expect(page.getByRole("button", { name: "Play video 1" }).first()).toBeEnabled({
      timeout: 2000,
    });
  }).toPass();
  await expect
    .poll(() =>
      page.evaluate(() =>
        Array.from(document.images).every(img => img.complete && img.naturalWidth > 0)
      )
    )
    .toBe(true);
}

test("a weekend recap reads as a program: day headers, a jump index, and routines without video or placement still look finished", async ({
  page,
  browser,
  request,
}, testInfo) => {
  test.setTimeout(240_000);
  const links = { short: "", long: "", plain: "" };

  await test.step("record a two-day weekend and publish a short, a long and a no-video recap", async () => {
    await recordWeekend(page, request, "recap-program");
    links.short = await publishRecap(page, [solo]);
    links.long = await publishRecap(
      page,
      routines.map(routine => routine.name)
    );
    links.plain = await publishRecap(page, [jazzGroup]);
  });

  const outsider = await browser.newContext({
    viewport: { width: 390, height: 844 },
    extraHTTPHeaders: { "X-Forwarded-For": "10.98.7.1" },
  });
  const phone = await outsider.newPage();

  await test.step("the short recap shows the solo's 2nd of 22, Elite, its awards and its video", async () => {
    await phone.goto(links.short);
    await settle(phone);
    await expect(phone.getByRole("heading", { name: weekend.event, level: 1 })).toBeVisible();
    await expect(phone.locator(".recap-day")).toHaveCount(0);
    await expect(phone.locator(".recap-index")).toHaveCount(0);
    const routine = phone.locator(".recap-routine");
    await expect(routine.locator(".recap-place-rank")).toHaveText("2nd");
    await expect(routine.locator(".recap-place-field")).toHaveText("of 22");
    await expect(routine.locator(".recap-place-detail")).toHaveText("Open");
    await expect(routine.locator(".recap-adjudication")).toHaveText("Elite");
    await expect(routine.getByText("Choreography Award")).toBeVisible();
    await expect(
      routine.locator(".recap-result-row", { hasText: "Category Winner" }).locator(".recap-detail")
    ).toHaveText("Ava Linwood");
    await shoot(phone, testInfo, "after-short-phone");
  });

  await test.step("the long recap groups routines by day and jumps to a routine from its index", async () => {
    await phone.goto(links.long);
    await settle(phone);
    await expect(phone.locator(".recap-day")).toHaveText(["Saturday, Nov 14", "Sunday, Nov 15"]);
    const index = phone.getByRole("navigation", { name: "Routines" });
    await expect(index.getByRole("link")).toHaveCount(routines.length);
    for (const link of await index.getByRole("link").all()) {
      const name = await link.locator(".recap-index-name").boundingBox();
      const crew = await link.locator(".recap-index-dancers").boundingBox();
      expect(crew!.x, "dancers sit beside the routine name").toBeGreaterThan(name!.x + name!.width);
      expect(crew!.height, "dancers stay on one line").toBeLessThan(24);
    }

    const thunder = phone.locator(".recap-routine", {
      has: phone.getByRole("heading", { name: "Thunder Road" }),
    });
    await expect(thunder.locator(".recap-performance")).toHaveCount(2);
    await expect(thunder.locator(".recap-performance h3")).toHaveText(["Sunday, Nov 15"]);
    const saturday = await phone.locator(".recap-day").nth(0).boundingBox();
    const sunday = await phone.locator(".recap-day").nth(1).boundingBox();
    const thunderBox = await thunder.boundingBox();
    expect(thunderBox!.y).toBeGreaterThan(saturday!.y);
    expect(thunderBox!.y).toBeLessThan(sunday!.y);

    await shoot(phone, testInfo, "after-long-phone");

    await index.getByRole("link", { name: /Saltwater/ }).click();
    await expect(phone.getByRole("heading", { name: "Saltwater" })).toBeInViewport();
    expect(new URL(phone.url()).pathname).toBe(links.long);
  });

  await test.step("a routine with no video and no placement still shows its adjudication and award", async () => {
    await phone.goto(links.plain);
    await expect(phone.getByRole("heading", { name: jazzGroup })).toBeVisible();
    const routine = phone.locator(".recap-routine");
    await expect(routine.locator(".recap-place")).toHaveCount(0);
    await expect(routine.locator(".recap-videos")).toHaveCount(0);
    await expect(routine.locator(".recap-adjudication")).toHaveText("High Gold");
    await expect(routine.getByText("Best Costume")).toBeVisible();
    await expect(routine.locator(".recap-byline")).toContainText("Small Group · Jazz");
    await shoot(phone, testInfo, "after-plain-phone");
  });

  await test.step("on a desktop the long recap stays one readable column", async () => {
    const desktop = await browser.newContext({
      viewport: { width: 1280, height: 800 },
      extraHTTPHeaders: { "X-Forwarded-For": "10.98.7.2" },
    });
    const wide = await desktop.newPage();
    await wide.goto(links.long);
    await settle(wide);
    const column = await wide.locator(".recap-routine").first().boundingBox();
    expect(column!.width).toBeLessThan(800);
    await shoot(wide, testInfo, "after-long-desktop");
    await desktop.close();
  });

  await outsider.close();
});
