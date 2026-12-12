import { test, expect, type Page } from "@playwright/test";
import { enableVideoFor } from "./admin";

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

const videoTime = (page: Page) =>
  page.locator(".video-player video").evaluate(v => (v as HTMLVideoElement).currentTime);

test("two overlapping clips are saved from a video, and one plays only its stretch", async ({
  page,
  request,
}) => {
  test.setTimeout(120_000);
  const clips = page.getByRole("list", { name: "Clips" });

  await test.step("sign up and upload a twelve-second video", async () => {
    const email = `ui-clips-${Date.now()}@family-portal.invalid`;
    await page.goto("/create-account");
    await page.getByLabel("Full Name").fill("Clip Parent");
    await page.getByLabel("Email Address").fill(email);
    await page.getByLabel("Password", { exact: true }).fill("ui-portal-password");
    await page.getByLabel("Confirm Password").fill("ui-portal-password");
    await page.getByLabel("Birthday").fill("1988-02-01");
    await page.getByRole("button", { name: "Create Account" }).click();
    await expect(page).toHaveURL(/\/dashboard$/);
    await enableVideoFor(request, email);
    await page.reload();

    await page.getByRole("button", { name: "Add", exact: true }).click();
    await page.locator("#addSheetPhotoInput").setInputFiles("tests/ui/clips-video.mp4");
    await expect(page).toHaveURL(/\/add-photo$/);
    await expect(page.locator(".upload-tile.upload-done")).toHaveCount(1, { timeout: 30_000 });
    await page.getByRole("button", { name: "Done" }).click();
    await expect(page).toHaveURL(/\/dashboard$/);

    await page.goto("/photos");
    await page.locator(".photo-card").first().click();
    await expect(page).toHaveURL(/\/view-photo\/\d+/);
    await expect(page.locator(".video-player video")).toBeVisible({ timeout: 60_000 });
  });

  await test.step("save a titled clip from 0:04 to 0:06", async () => {
    await page.getByRole("button", { name: "Create clip" }).click();
    const editor = page.getByRole("region", { name: "New clip" });
    await editor.getByLabel("Clip end").fill("6");
    await editor.getByLabel("Clip start").fill("4");
    await expect(editor.getByText("Length 0:02")).toBeVisible();
    await editor.getByLabel("Title").fill("The joke");
    await editor.getByRole("button", { name: "Save clip" }).click();

    await expect(editor).toHaveCount(0);
    const joke = clips.getByRole("button", { name: /The joke/ });
    await expect(joke).toHaveAttribute("aria-pressed", "true");
    await expect(joke).toContainText("0:02");
  });

  await test.step("save an untitled clip from 0:05 to 0:08, seeded from the playhead", async () => {
    await page.getByRole("button", { name: "Watch full video" }).click();
    await page.locator(".video-player video").evaluate(v => {
      const video = v as HTMLVideoElement;
      video.currentTime = 5;
      video.dispatchEvent(new Event("timeupdate"));
    });
    await page.getByRole("button", { name: "Create clip" }).click();
    const editor = page.getByRole("region", { name: "New clip" });
    await expect(editor.getByLabel("Clip start")).toHaveValue("5");
    await editor.getByLabel("Clip end").fill("8");
    await editor.getByRole("button", { name: "Save clip" }).click();
    await expect(editor).toHaveCount(0);

    await expect(clips.locator(".video-clip-item")).toHaveText([
      /The joke\s*0:02/,
      /0:05–0:08\s*0:03/,
    ]);
    await expect(clips.getByRole("listitem").first()).toContainText("Added by Clip Parent");
  });

  await test.step("play the first clip and watch it stop at its end", async () => {
    await clips.getByRole("button", { name: /The joke/ }).click();
    await expect(page.locator(".video-clip-time")).toHaveText("0:02 / 0:02", { timeout: 15_000 });
    await expect(page.getByRole("button", { name: "Play", exact: true })).toBeVisible();
    expect(await videoTime(page)).toBeCloseTo(6, 1);

    await page.getByRole("button", { name: "Watch full video" }).click();
    await expect(page.locator(".video-player video")).toHaveAttribute("controls", "");
    expect(await videoTime(page)).toBeCloseTo(6, 1);
  });

  await test.step("the clips are still there after a reload, and the video is one gallery item", async () => {
    await page.reload();
    await expect(clips.locator(".video-clip-item")).toHaveCount(2);
  });

  await test.step("edit the joke to run 0:03 to 0:06 and rename it", async () => {
    const joke = clips.getByRole("listitem").filter({ hasText: "The joke" });
    await joke.getByRole("button", { name: "Edit clip" }).click();
    const editor = page.getByRole("region", { name: "Edit clip" });
    await expect(editor.getByLabel("Clip start")).toHaveValue("4");
    await expect(editor.getByLabel("Title")).toHaveValue("The joke");
    await editor.getByLabel("Clip start").fill("3");
    await editor.getByLabel("Title").fill("The setup");
    await editor.getByRole("button", { name: "Save clip" }).click();
    await expect(editor).toHaveCount(0);
    await expect(clips.locator(".video-clip-item")).toHaveText([
      /The setup\s*0:03/,
      /0:05–0:08\s*0:03/,
    ]);
  });

  await test.step("delete the other clip and keep the edited one and the video", async () => {
    const other = clips.getByRole("listitem").filter({ hasText: "0:05–0:08" });
    page.once("dialog", dialog => dialog.accept());
    await other.getByRole("button", { name: "Delete clip" }).click();
    await expect(clips.locator(".video-clip-item")).toHaveText([/The setup\s*0:03/]);

    await page.reload();
    await expect(clips.locator(".video-clip-item")).toHaveText([/The setup\s*0:03/]);
    await expect(page.locator(".video-player video")).toBeVisible({ timeout: 60_000 });
    await page.goto("/photos");
    await expect(page.locator(".photo-card")).toHaveCount(1);
  });
});
