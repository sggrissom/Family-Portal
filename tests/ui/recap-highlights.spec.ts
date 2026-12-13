import { test, expect, type Locator, type Page } from "@playwright/test";
import { cast, recordProduction } from "./showcase-fixture";

let pageErrors: string[] = [];
let clients = 0;

test.beforeEach(async ({ page }, testInfo) => {
  pageErrors = [];
  page.on("pageerror", error => pageErrors.push(error.message));
  clients++;
  await page.setExtraHTTPHeaders({
    "X-Forwarded-For": `10.${testInfo.workerIndex}.9.${clients}`,
  });
});

test.afterEach(() => {
  expect(pageErrors, "the page threw while the test ran").toEqual([]);
});

const [daughter, sister, son] = cast.map(member => member.name);
const song = "Wren's song";
const solo = "Ava's solo";

async function curate(page: Page, set: string, clip: string) {
  const section = page.getByRole("region", { name: "Highlights" });
  await section.getByRole("button", { name: `Edit ${set}` }).click();
  await section.getByRole("button", { name: `Add ${clip}` }).click();
  const ordered = section.getByRole("list", { name: `Clips in ${set}, in play order` });
  await expect(ordered).toHaveText(new RegExp(clip));
  const title = await ordered.locator(".event-highlight-clip-label").boundingBox();
  const remove = await ordered.getByRole("button", { name: `Remove ${clip}` }).boundingBox();
  expect(title?.width).toBeGreaterThan(120);
  expect(remove?.width).toBeGreaterThanOrEqual(44);
  expect(remove?.height).toBeGreaterThanOrEqual(44);
  await section.getByRole("button", { name: "Save", exact: true }).click();
  await expect(section.getByRole("button", { name: `Edit ${set}` })).toBeEnabled();
}

async function playsOnly(video: Locator, fromSec: number, toSec: number) {
  await expect
    .poll(() => video.evaluate(v => (v as HTMLVideoElement).currentTime), { timeout: 20_000 })
    .toBeGreaterThan(fromSec + 0.2);
  const at = await video.evaluate(v => (v as HTMLVideoElement).currentTime);
  expect(at).toBeGreaterThanOrEqual(fromSec);
  expect(at).toBeLessThanOrEqual(toSec + 0.5);
}

test("a solo inside a song never plays twice: the show plays the song, the daughter her solo", async ({
  page,
  browser,
  request,
}) => {
  test.setTimeout(300_000);
  const { people, videos } = await recordProduction(page, request, { scenes: false });

  await test.step("save a song naming all three children, and a solo inside it naming the daughter", async () => {
    await expect(async () => {
      const made = await page.request.post("/rpc/CreateVideoClip", {
        data: {
          videoId: videos[0],
          startMs: 6000,
          endMs: 14000,
          posterMs: 7000,
          title: song,
          personIds: people,
        },
      });
      expect(made.ok()).toBe(true);
    }).toPass({ timeout: 90_000 });
    const made = await page.request.post("/rpc/CreateVideoClip", {
      data: {
        videoId: videos[0],
        startMs: 9000,
        endMs: 11000,
        posterMs: 9500,
        title: solo,
        personIds: [people[0]],
      },
    });
    expect(made.ok(), await made.text()).toBe(true);
  });

  await test.step("curate the solo for the daughter, and the song for a son and the show", async () => {
    const originalViewport = page.viewportSize()!;
    await page.setViewportSize({ width: 390, height: 844 });
    await page.reload();
    await expect(page.getByRole("region", { name: "Highlights" })).toBeVisible();
    await curate(page, `${daughter}'s highlights`, solo);
    await curate(page, `${son}'s highlights`, song);
    await curate(page, "the performance's highlights", song);
    await page.setViewportSize(originalViewport);
  });

  await test.step("the event page plays the same sets inside the family", async () => {
    const section = page.getByRole("region", { name: "Highlights" });
    const plays = [
      { set: "the performance's highlights", clip: song, from: 6, to: 14 },
      { set: `${daughter}'s highlights`, clip: solo, from: 9, to: 11 },
      { set: `${son}'s highlights`, clip: song, from: 6, to: 14 },
    ];
    for (const { set, clip, from, to } of plays) {
      await section.getByRole("button", { name: `Watch ${set}` }).click();
      const player = section.locator(".event-highlights-player");
      await expect(player.locator("h3")).toHaveText(set.charAt(0).toUpperCase() + set.slice(1));
      await expect(player.getByText("1 of 1")).toBeVisible();
      await expect(player.locator(".event-highlights-clip")).toHaveText(clip);
      await playsOnly(player.locator("video"), from, to);
      await player.getByRole("button", { name: "Close player" }).click();
      await expect(player).toHaveCount(0);
    }
  });

  let path = "";
  await test.step("share the show's highlights and every child's that has clips", async () => {
    await page.getByRole("button", { name: "Share" }).click();
    const dialog = page.getByRole("dialog").first();
    await expect(dialog.getByRole("heading", { name: "Recap link" })).toBeVisible();
    await dialog.getByRole("checkbox", { name: "Show names", exact: true }).setChecked(true);
    const sets = dialog.getByRole("group", { name: "Highlights" });
    await expect(
      sets.getByRole("checkbox", { name: "The performance's highlights" })
    ).toBeChecked();
    await expect(sets.getByRole("checkbox", { name: `${daughter}'s highlights` })).toBeChecked();
    await expect(sets.getByRole("checkbox", { name: `${son}'s highlights` })).toBeChecked();
    await expect(sets.getByRole("checkbox", { name: `${sister}'s highlights` })).toBeDisabled();
    await dialog.getByRole("button", { name: "Create recap link" }).click();
    await dialog.getByRole("button", { name: "Publish link" }).click();
    path = new URL(await dialog.getByRole("textbox", { name: "Recap link" }).inputValue()).pathname;
  });

  const outsider = await browser.newContext({
    viewport: { width: 390, height: 844 },
    extraHTTPHeaders: { "X-Forwarded-For": `10.97.9.${clients}` },
  });
  const phone = await outsider.newPage();
  phone.on("pageerror", error => pageErrors.push(error.message));
  const gallery = phone.locator("#recap-highlights");
  const chips = gallery.getByRole("group", { name: "Whose highlights to show" });
  const player = phone.getByRole("dialog", { name: "Highlights player" });
  const clipLength = () => player.locator("video").evaluate(v => (v as HTMLVideoElement).duration);

  async function watchOne(watch: RegExp, clip: string, seconds: number) {
    const watchButton = gallery.getByRole("button", { name: watch });
    await expect(watchButton).toBeInViewport();
    await watchButton.click();
    await expect(player).toHaveClass(/is-open/);
    await expect(player.getByText("1 of 1")).toBeVisible();
    await expect(player.locator(".highlights-caption-title")).toHaveText(clip);
    await expect.poll(clipLength, { timeout: 15_000 }).toBeGreaterThan(seconds - 0.5);
    expect(await clipLength()).toBeLessThan(seconds + 0.5);
    await expect(player.locator(".highlights-video-poster")).toHaveCount(0);
    await phone.keyboard.press("Escape");
    await expect(phone.locator("#recap-player")).not.toHaveClass(/is-open/);
  }

  await test.step("a recipient's main play has the song and not the solo", async () => {
    await expect(async () => {
      await phone.goto(path);
      await expect(gallery.locator(".highlights-tile:not(.is-preparing)")).toHaveCount(1, {
        timeout: 2000,
      });
    }).toPass({ timeout: 90_000 });
    await expect(chips.getByRole("button")).toHaveText(["The performance", daughter, son]);
    await expect(gallery.locator(".highlights-tile-title")).toHaveText([song]);
    await chips.scrollIntoViewIfNeeded();
    await watchOne(/^Watch the highlights, 1 clip · 8 sec$/, song, 8);
  });

  await test.step("the daughter's chip plays the solo and not the song", async () => {
    await chips.getByRole("button", { name: daughter }).click();
    await expect(chips.getByRole("button", { name: daughter })).toHaveAttribute(
      "aria-pressed",
      "true"
    );
    await expect(gallery.locator(".highlights-tile:not(.is-preparing)")).toHaveCount(1, {
      timeout: 60_000,
    });
    await expect(gallery.locator(".highlights-tile-title")).toHaveText([solo]);
    await watchOne(new RegExp(`^Watch ${daughter}'s highlights, 1 clip · 2 sec$`), solo, 2);
  });

  await test.step("the son's chip plays the song", async () => {
    await chips.getByRole("button", { name: son }).click();
    await expect(gallery.locator(".highlights-tile-title")).toHaveText([song]);
    await watchOne(new RegExp(`^Watch ${son}'s highlights, 1 clip · 8 sec$`), song, 8);
  });

  await outsider.close();
});
