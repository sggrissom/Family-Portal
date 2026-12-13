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
    await editor.getByLabel("Clip end").fill("6.25");
    await expect(editor.getByLabel("Clip end")).toHaveValue("6.25");
    await editor.getByLabel("Clip end").fill("6");
    await editor.getByLabel("Clip start").fill("4");
    await expect(editor.getByText("Length 0:02")).toBeVisible();
    await expect(editor.getByText("Poster 0:05.0")).toBeVisible();
    await editor.getByLabel("Poster frame").fill("4.2");
    await expect(editor.getByText("Poster 0:04.2")).toBeVisible();
    await editor.getByLabel("Title").fill("The joke");
    await editor.getByRole("button", { name: "Save clip" }).click();

    await expect(editor).toHaveCount(0);
    const joke = clips.getByRole("button", { name: /^The joke/ });
    await expect(joke).toHaveAttribute("aria-pressed", "true");
    await expect(joke).toContainText("0:02");
    await expect(joke.locator(".video-clip-thumb img")).toHaveCount(1, { timeout: 30_000 });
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
    await clips.getByRole("button", { name: /^The joke/ }).click();
    await expect(page.locator(".video-clip-time")).toHaveText("0:02 / 0:02", { timeout: 15_000 });
    await expect(page.getByRole("button", { name: "Play", exact: true })).toBeVisible();
    expect(await videoTime(page)).toBeCloseTo(6, 1);

    await page.getByRole("button", { name: "Watch full video" }).click();
    await expect(page.locator(".video-player video")).toHaveAttribute("controls", "");
    expect(await videoTime(page)).toBeCloseTo(6, 1);
  });

  await test.step("the clips are still there after a reload", async () => {
    await expect(async () => {
      await page.reload();
      await expect(clips.locator(".video-clip-thumb img")).toHaveCount(2, { timeout: 2_000 });
    }).toPass({ timeout: 30_000 });
    await expect(clips.locator(".video-clip-item")).toHaveCount(2);
    for (const thumb of await clips.locator(".video-clip-thumb img").all()) {
      await expect
        .poll(() => thumb.evaluate(img => (img as HTMLImageElement).naturalWidth))
        .toBeGreaterThan(0);
    }
  });

  await test.step("edit the joke to run 0:03 to 0:06, rename it and tag who's in it", async () => {
    const joke = clips.getByRole("listitem").filter({ hasText: "The joke" });
    await joke.getByRole("button", { name: "Edit clip" }).click();
    const editor = page.getByRole("region", { name: "Edit clip" });
    await expect(editor.getByLabel("Clip start")).toHaveValue("4");
    await expect(editor.getByLabel("Title")).toHaveValue("The joke");
    await editor.getByLabel("Clip start").fill("3");
    await editor.getByLabel("Title").fill("The setup");
    const people = editor.getByRole("group", { name: "People in this clip" });
    await people.getByRole("checkbox", { name: "Clip Parent" }).check();
    await editor.getByRole("button", { name: "Save clip" }).click();
    await expect(editor).toHaveCount(0);
    await expect(clips.locator(".video-clip-item")).toHaveText([
      /The setup\s*0:03/,
      /0:05–0:08\s*0:03/,
    ]);
    await expect(clips.getByRole("listitem").first().locator(".video-clip-people")).toHaveText(
      "Clip Parent"
    );
    await expect(clips.getByRole("listitem").nth(1).locator(".video-clip-people")).toHaveCount(0);
  });

  await test.step("delete the other clip; the video is one gallery item with a 1 clip badge", async () => {
    const other = clips.getByRole("listitem").filter({ hasText: "0:05–0:08" });
    page.once("dialog", dialog => dialog.accept());
    await other.getByRole("button", { name: "Delete clip" }).click();
    await expect(clips.locator(".video-clip-item")).toHaveText([/The setup\s*0:03/]);
    let warning = "";
    page.once("dialog", dialog => {
      warning = dialog.message();
      return dialog.dismiss();
    });
    await page.getByRole("button", { name: "Delete", exact: true }).click();
    await expect.poll(() => warning).toContain("Its 1 clip will be deleted too.");

    await page.reload();
    await expect(clips.locator(".video-clip-item")).toHaveText([/The setup\s*0:03/]);
    await expect(page.locator(".video-player video")).toBeVisible({ timeout: 60_000 });
    await page.goto("/photos");
    await expect(page.locator(".photo-card")).toHaveCount(1);
    await expect(page.locator(".photo-card .clip-count-badge")).toHaveText("1 clip");
  });

  await test.step("deleting the video warns that its clip goes with it", async () => {
    await page.locator(".photo-card").first().click();
    await expect(clips.locator(".video-clip-item")).toHaveText([/The setup\s*0:03/]);
    let message = "";
    page.once("dialog", dialog => {
      message = dialog.message();
      return dialog.dismiss();
    });
    await page.getByRole("button", { name: "Delete", exact: true }).click();
    await expect.poll(() => message).toContain("Its 1 clip will be deleted too.");
    await expect(clips.locator(".video-clip-item")).toHaveCount(1);
  });
});

test("a copied clip link opens the video with that clip ready, and plays only its stretch", async ({
  page,
  context,
  request,
}) => {
  test.setTimeout(120_000);
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  const clips = page.getByRole("list", { name: "Clips" });
  let link = "";

  await test.step("sign up, upload a video and save a clip from 0:03 to 0:05", async () => {
    const email = `ui-clip-link-${Date.now()}@family-portal.invalid`;
    await page.goto("/create-account");
    await page.getByLabel("Full Name").fill("Clip Linker");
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
    await expect(page.locator(".upload-tile.upload-done")).toHaveCount(1, { timeout: 30_000 });
    await page.getByRole("button", { name: "Done" }).click();
    await expect(page).toHaveURL(/\/dashboard$/);

    await page.goto("/photos");
    await expect(page.locator(".photo-card .clip-count-badge")).toHaveCount(0);
    await page.locator(".photo-card").first().click();
    await expect(page.locator(".video-player video")).toBeVisible({ timeout: 60_000 });

    await page.getByRole("button", { name: "Create clip" }).click();
    const editor = page.getByRole("region", { name: "New clip" });
    await editor.getByLabel("Clip end").fill("5");
    await editor.getByLabel("Clip start").fill("3");
    await editor.getByLabel("Title").fill("The wave");
    await editor.getByRole("button", { name: "Save clip" }).click();
    await expect(editor).toHaveCount(0);
  });

  await test.step("copy the clip's link", async () => {
    await clips.getByRole("button", { name: "Copy link to The wave" }).click();
    await expect(clips.getByText("Link copied")).toBeVisible();
    link = await page.evaluate(() => navigator.clipboard.readText());
    expect(link).toMatch(/^https?:\/\/[^/]+\/view-photo\/\d+\?clip=\d+$/);
  });

  await test.step("the link opens the video with the clip selected, and it plays within its bounds", async () => {
    await page.goto("/dashboard");
    await page.goto(link);
    const wave = clips.getByRole("button", { name: /^The wave/ });
    await expect(wave).toHaveAttribute("aria-pressed", "true");
    await expect(page.locator(".video-clip-time")).toHaveText("0:00 / 0:02", { timeout: 15_000 });
    expect(await videoTime(page)).toBeCloseTo(3, 1);

    await page.getByRole("button", { name: "Play", exact: true }).click();
    await expect(page.locator(".video-clip-time")).toHaveText("0:02 / 0:02", { timeout: 15_000 });
    await expect(page.getByRole("button", { name: "Play", exact: true })).toBeVisible();
    expect(await videoTime(page)).toBeCloseTo(5, 1);
  });

  await test.step("a link to a clip that doesn't exist shows not-found", async () => {
    await page.goto(link.replace(/clip=\d+$/, "clip=999999"));
    await expect(page.getByText("Photo not found or access denied")).toBeVisible();
  });

  await test.step("if the clips can't be loaded, the link still opens the video", async () => {
    await page.route("**/rpc/ListVideoClips", route =>
      route.fulfill({ status: 500, body: "Internal error" })
    );
    await page.goto(link);
    await expect(page.locator(".video-player video")).toBeVisible({ timeout: 15_000 });
    await expect(page.locator(".video-player video")).toHaveAttribute("controls", "");
    await expect(page.getByText("Photo not found or access denied")).toHaveCount(0);
    await page.unroute("**/rpc/ListVideoClips");
  });
});

test("a clip can be made and saved from the keyboard alone", async ({ page, request }) => {
  test.setTimeout(120_000);
  const email = `ui-clips-keys-${Date.now()}@family-portal.invalid`;
  await page.goto("/create-account");
  await page.getByLabel("Full Name").fill("Keyboard Parent");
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
  await expect(page.locator(".upload-tile.upload-done")).toHaveCount(1, { timeout: 30_000 });
  await page.getByRole("button", { name: "Done" }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
  await page.goto("/photos");
  await page.locator(".photo-card").first().click();
  await expect(page.locator(".video-player video")).toBeVisible({ timeout: 60_000 });

  const lastTen = page.getByRole("button", { name: "Clip last 10 seconds" });
  await expect(lastTen).toBeDisabled();
  await page.locator(".video-player video").evaluate(async v => {
    const video = v as HTMLVideoElement;
    if (video.readyState < 1) {
      await new Promise(resolve => video.addEventListener("loadedmetadata", resolve));
    }
    video.currentTime = 7;
    video.dispatchEvent(new Event("timeupdate"));
  });
  await expect(lastTen).toBeEnabled();

  const editor = page.getByRole("region", { name: "New clip" });
  const readouts = editor.locator(".clip-readouts");
  await lastTen.focus();
  await page.keyboard.press("Enter");
  await expect(editor.getByLabel("Clip start")).toBeFocused();
  await expect(readouts).toHaveText(/Start 0:00\.0\s*End 0:07\.0\s*Length 0:07\.0/);

  for (let i = 0; i < 5; i++) await page.keyboard.press("ArrowRight");
  await expect(readouts).toContainText("Start 0:00.5");
  await page.keyboard.press("Tab");
  await expect(editor.getByLabel("Clip end")).toBeFocused();
  for (let i = 0; i < 10; i++) await page.keyboard.press("ArrowLeft");
  await expect(readouts).toHaveText(/Start 0:00\.5\s*End 0:06\.0\s*Length 0:05\.5/);

  await page.keyboard.press("Shift+Tab");
  await page.keyboard.press("End");
  await expect(readouts).toHaveText(/Start 0:05\.5\s*End 0:06\.0\s*Length 0:00\.5/);
  await page.keyboard.press("Home");
  await expect(readouts).toContainText("Start 0:00.0");

  await page.keyboard.press("Tab");
  await page.keyboard.press("Tab");
  await expect(editor.getByRole("button", { name: "Start 0.1 seconds later" })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(readouts).toHaveText(/Start 0:00\.1\s*End 0:06\.0\s*Length 0:05\.9/);

  for (let i = 0; i < 5; i++) await page.keyboard.press("Tab");
  const preview = editor.getByRole("button", { name: "Loop preview" });
  await expect(preview).toBeFocused();
  await page.keyboard.press("Space");
  await expect(preview).toHaveAttribute("aria-pressed", "true");
  await expect.poll(() => videoTime(page), { timeout: 15_000 }).toBeGreaterThan(5);
  await expect.poll(() => videoTime(page), { timeout: 5_000 }).toBeLessThan(2);

  await page.keyboard.press("Tab");
  await expect(editor.getByLabel("Poster frame")).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(editor.getByRole("button", { name: "Set poster at playhead" })).toBeFocused();
  await page.keyboard.press("Tab");
  const focus = editor.getByRole("slider", { name: /^Poster focus/ });
  await expect(focus).toBeFocused();
  await page.keyboard.press("ArrowUp");
  await page.keyboard.press("Tab");
  const person = editor.getByRole("checkbox", { name: "Keyboard Parent" });
  await expect(person).toBeFocused();
  await page.keyboard.press("Space");
  await expect(person).toBeChecked();
  await page.keyboard.press("Tab");
  await expect(editor.getByLabel("Title")).toBeFocused();
  await page.keyboard.type("From the keys");
  await page.keyboard.press("Tab");
  await expect(editor.getByRole("button", { name: "Save clip" })).toBeFocused();
  await page.keyboard.press("Enter");

  await expect(editor).toHaveCount(0);
  const saved = page
    .getByRole("list", { name: "Clips" })
    .getByRole("button", { name: /^From the keys/ });
  await expect(saved).toBeFocused();
  await expect(saved).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator(".video-clip-people")).toHaveText("Keyboard Parent");
});
