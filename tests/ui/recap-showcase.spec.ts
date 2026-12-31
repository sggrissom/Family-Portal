import { test, expect, devices, type Page } from "@playwright/test";
import { cast, clipTitles, production, recordProduction, sceneCast } from "./showcase-fixture";

let pageErrors: string[] = [];
let clients = 0;

test.beforeEach(async ({ page }, testInfo) => {
  pageErrors = [];
  page.on("pageerror", error => pageErrors.push(error.message));
  clients++;
  await page.setExtraHTTPHeaders({
    "X-Forwarded-For": `10.${testInfo.workerIndex}.7.${clients}`,
  });
});

test.afterEach(() => {
  expect(pageErrors, "the page threw while the test ran").toEqual([]);
});

const shotDir = "build/showcase-screenshots";

async function shoot(page: Page, name: string) {
  await page.evaluate(() =>
    Promise.all(
      document
        .getAnimations()
        .filter(a => a.effect?.getTiming().iterations !== Infinity)
        .map(a => a.finished)
    )
  );
  await page.screenshot({ path: `${shotDir}/${name}.png` });
}

test("a grandparent can watch 28 theater clips with one tap, or find one child's highlights", async ({
  page,
  browser,
  request,
}) => {
  test.setTimeout(420_000);
  const { eventId } = await recordProduction(page, request);
  const coverClipTitle = clipTitles[3];
  await expect(async () => {
    const resp = await page.request.post("/rpc/GetEventHighlights", {
      data: { eventId },
      timeout: 5_000,
    });
    expect(resp.ok(), `GetEventHighlights returned ${resp.status()}`).toBe(true);
    const { clips }: { clips: { title: string; thumbUrl: string }[] } = await resp.json();
    expect(clips.find(clip => clip.title === coverClipTitle)?.thumbUrl).toBeTruthy();
  }).toPass({ timeout: 120_000 });
  await page.reload();
  await expect(page.getByRole("region", { name: "Highlights" })).toBeVisible();

  let path = "";
  await test.step("publish with portraits after previewing the page", async () => {
    await page.getByRole("button", { name: "Share" }).click();
    const dialog = page.getByRole("dialog").first();
    await expect(dialog.getByRole("heading", { name: "Recap link" })).toBeVisible();
    await dialog.getByRole("checkbox", { name: "Show names", exact: true }).setChecked(true);
    await expect(
      dialog.getByRole("checkbox", { name: "The performance's highlights" })
    ).toBeChecked();
    await dialog.getByRole("radio", { name: `Clip, ${coverClipTitle}` }).check();
    await dialog.getByRole("checkbox", { name: /Show cast profile photos/ }).check();

    await dialog.getByRole("button", { name: "Preview page" }).click();
    const preview = page.getByRole("dialog", { name: "Preview page" });
    await expect(preview.getByRole("heading", { name: production.event, level: 1 })).toBeVisible();
    await expect(preview.getByText("Clips play once the link is created.")).toBeVisible();
    await expect(preview.locator(".highlights-tile")).toHaveCount(28);
    await preview.getByRole("button", { name: "Close preview" }).click();
    await expect(preview).toHaveCount(0);

    await dialog.getByRole("button", { name: "Create recap link" }).click();
    await dialog.getByRole("button", { name: "Publish link" }).click();
    path = new URL(await dialog.getByRole("textbox", { name: "Recap link" }).inputValue()).pathname;
  });

  const phone = await browser.newContext({
    ...devices["iPhone 13"],
    ignoreHTTPSErrors: true,
    extraHTTPHeaders: { "X-Forwarded-For": `10.0.7.${200 + clients}` },
  });
  const guest = await phone.newPage();
  guest.on("pageerror", error => pageErrors.push(error.message));

  await test.step("the page opens signed out with its cover, one big way in and a compact gallery", async () => {
    await expect(async () => {
      await guest.goto(path);
      await expect(guest.locator(".highlights-tile:not(.is-preparing)")).toHaveCount(28, {
        timeout: 2000,
      });
    }).toPass({ timeout: 180_000 });
    await expect(guest.getByRole("heading", { name: production.event, level: 1 })).toBeVisible();
    const watch = guest.getByRole("button", {
      name: /^Watch the highlights, 28 clips · \d+ (sec|min)$/,
    });
    await expect(watch).toBeVisible();
    await expect(guest.locator(".recap-cast li")).toHaveCount(3);
    await expect(guest.locator(".recap-cast .recap-portrait")).toHaveCount(3);
    await expect(guest.locator(".highlights-grid")).toHaveClass(/is-portrait/);
    const tiles = await guest
      .locator(".highlights-tile")
      .evaluateAll(els => els.slice(0, 2).map(el => el.getBoundingClientRect().width));
    expect(tiles[0]).toBeLessThan(200);
    expect(await guest.locator(".highlights-tile-title").first().textContent()).toBe(clipTitles[0]);
    await shoot(guest, "theater-top");
    await guest.locator("#recap-highlights").scrollIntoViewIfNeeded();
    await shoot(guest, "theater-gallery");
  });

  await test.step("one tap plays every clip in a full-screen player that advances and closes back in place", async () => {
    await guest.evaluate(() => window.scrollTo(0, 220));
    const watch = guest.getByRole("button", { name: /^Watch the highlights/ });
    await watch.tap();
    const player = guest.getByRole("dialog", { name: "Highlights player" });
    await expect(player).toHaveClass(/is-open/);
    const before = await guest.evaluate(() => -parseInt(document.body.style.top || "0", 10));
    expect(before).toBeGreaterThan(0);
    await expect(player.getByText("1 of 28")).toBeVisible();
    await expect(player.locator(".highlights-caption-title")).toHaveText(clipTitles[0]);
    await expect
      .poll(() => player.locator("video").evaluate(v => (v as HTMLVideoElement).currentTime), {
        timeout: 20_000,
      })
      .toBeGreaterThan(0.2);
    await expect(player.getByText("2 of 28")).toBeVisible({ timeout: 20_000 });
    await shoot(guest, "theater-player");

    await player.getByRole("button", { name: "Next clip" }).click();
    await expect(player.getByText("3 of 28")).toBeVisible();
    await player.getByRole("button", { name: "All clips" }).click();
    await player.getByRole("button", { name: clipTitles[20] }).click();
    await expect(player.getByText(/^\d+ of 28$/)).toHaveText(`${21} of 28`);
    await shoot(guest, "theater-player-picked");

    const close = player.getByRole("button", { name: "Close player" });
    await close.focus();
    await guest.keyboard.press("Shift+Tab");
    await expect(player.getByRole("button", { name: "Next clip" })).toBeFocused();
    await guest.keyboard.press("Tab");
    await expect(close).toBeFocused();
    await guest.keyboard.press("Escape");
    await expect(guest.locator("#recap-player")).not.toHaveClass(/is-open/);
    await expect(watch).toBeFocused();
    expect(await guest.evaluate(() => window.scrollY)).toBe(before);
    await expect(guest.locator(".highlights-tile.is-watched").first()).toBeVisible();
  });

  await test.step("tapping a cast member switches the gallery and the player to their highlights", async () => {
    const mila = cast[1].name;
    const count = clipTitles.filter((_, i) => i > 0 && sceneCast(i).includes(1)).length;
    await guest.getByRole("button", { name: `Show ${mila}'s ${count} clips` }).tap();
    await expect(guest.locator(".highlights-tile")).toHaveCount(count);
    await expect(guest.locator(".highlights-chip", { hasText: mila })).toHaveAttribute(
      "aria-pressed",
      "true"
    );
    await expect(
      guest.getByRole("button", { name: new RegExp(`^Watch ${mila}'s highlights, ${count} clips`) })
    ).toBeVisible();
    await shoot(guest, "theater-filtered");

    await guest.locator(".highlights-tile").nth(1).tap();
    const player = guest.getByRole("dialog", { name: "Highlights player" });
    await expect(player.getByText(`2 of ${count}`)).toBeVisible();
    await player.getByRole("button", { name: "Close player" }).click();
    await guest.getByRole("button", { name: "The performance", exact: true }).tap();
    await expect(guest.locator(".highlights-tile")).toHaveCount(28);
  });

  await test.step("the group photos open in a viewer that pages between them", async () => {
    const photo = guest.getByRole("button", { name: /^Open photo/ }).first();
    await photo.tap();
    const viewer = guest.getByRole("dialog", { name: /^Photo/ });
    await expect(viewer.locator("img")).toBeVisible();
    await shoot(guest, "theater-photo");
    const close = viewer.getByRole("button", { name: "Close" });
    await expect(close).toBeFocused();
    await guest.keyboard.press("ArrowRight");
    await expect(viewer).toHaveAccessibleName("Photo 2 of 2");
    await guest.keyboard.press("Shift+Tab");
    await expect(close).toBeFocused();
    await guest.keyboard.press("Tab");
    await expect(close).toBeFocused();
    await guest.keyboard.press("Escape");
    await expect(viewer).toHaveCount(0);
    await expect(photo).toBeFocused();
  });

  await phone.close();
});
