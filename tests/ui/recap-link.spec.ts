import { test, expect } from "@playwright/test";
import { enableVideoFor } from "./admin";

let pageErrors: string[] = [];
let clients = 0;

test.beforeEach(async ({ page }, testInfo) => {
  pageErrors = [];
  page.on("pageerror", error => pageErrors.push(error.message));
  clients++;
  await page.setExtraHTTPHeaders({
    "X-Forwarded-For": `10.${testInfo.workerIndex}.4.${clients}`,
  });
});

test.afterEach(() => {
  expect(pageErrors, "the page threw while the test ran").toEqual([]);
});

test("a recap link opens signed out with its preview card, event and performance photos and video, keeps its snapshot, and stops once turned off", async ({
  page,
  browser,
  request,
}) => {
  const routines = page.locator("section").filter({
    has: page.getByRole("heading", { name: "Routines", exact: true }),
  });

  await test.step("sign up and record a result with two photos and a video at a competition", async () => {
    const email = `ui-recap-${Date.now()}@family-portal.invalid`;
    await page.goto("/create-account");
    await page.getByLabel("Full Name").fill("Recap Parent");
    await page.getByLabel("Email Address").fill(email);
    await page.getByLabel("Password", { exact: true }).fill("ui-portal-password");
    await page.getByLabel("Confirm Password").fill("ui-portal-password");
    await page.getByLabel("Birthday").fill("1988-02-01");
    await page.getByRole("button", { name: "Create Account" }).click();
    await expect(page).toHaveURL(/\/dashboard$/);
    await enableVideoFor(request, email);

    await page.goto("/activities");
    await page.getByRole("button", { name: "New program" }).click();
    await page.locator("#newActivityName").fill("Dance");
    await page.getByRole("button", { name: "Add program" }).click();
    await page.getByLabel("Season name").fill("2026");
    await page.getByRole("button", { name: "Add season" }).click();
    await page.getByRole("link", { name: "2026" }).click();
    await expect(page).toHaveURL(/\/season\/\d+$/);

    await page.getByRole("button", { name: "Add event", exact: true }).click();
    await page.getByLabel("Event type", { exact: true }).selectOption({ label: "Competition" });
    await page.locator("#eventName").fill("Recap Classic");
    await page.locator("#eventStart").fill("2026-10-17");
    await page.getByRole("button", { name: "Add event", exact: true }).click();
    await expect(page.getByRole("link", { name: "Recap Classic" })).toBeVisible();

    await page.getByRole("button", { name: "Add routine" }).click();
    await page.locator("#entryName").fill("Crew Battle");
    await page.getByRole("button", { name: "Add routine" }).click();
    await expect(routines.getByRole("link", { name: "Crew Battle", exact: true })).toBeVisible();

    await page.locator(".schedule").getByRole("link", { name: "Recap Classic" }).click();
    await expect(page.getByRole("heading", { name: "Recap Classic", level: 1 })).toBeVisible();

    await page.getByRole("button", { name: "Record results" }).click();
    await page.getByRole("button", { name: "+ Head-to-head" }).click();
    await page.getByLabel("Round").fill("Final");
    await page.getByLabel("Against").fill("Crew Z");
    await page.getByLabel("Outcome").selectOption({ label: "Won" });
    await page
      .locator(".perf-media-actions input[type=file]")
      .setInputFiles([
        "backend/seedphotos/bubbles-park.jpg",
        "backend/seedphotos/soccer-match.jpg",
      ]);
    await expect(page.locator(".draft-media-item")).toHaveCount(2);
    await page
      .locator(".perf-media-actions input[type=file]")
      .setInputFiles("tests/ui/recap-clip.mp4");
    await expect(page.locator(".draft-media-item")).toHaveCount(3);
    await page.getByRole("button", { name: "Save", exact: true }).click();
    await expect(
      page.locator(".matchup-line", { hasText: "Final · vs Crew Z · Won" })
    ).toBeVisible();
  });

  await test.step("add a team photo to the event itself", async () => {
    await page.getByRole("button", { name: "Add photos" }).click();
    await page
      .locator(".perf-media-actions input[type=file]")
      .setInputFiles(["backend/seedphotos/ballet-studio.jpg"]);
    await expect(page.locator(".draft-media-item")).toHaveCount(1);
    await page.getByRole("button", { name: "Save", exact: true }).click();
    await expect(page.getByRole("button", { name: "Edit photos" })).toBeVisible();
  });

  let recapPath = "";
  await test.step("publish a recap link with the event photo, the video and one of the two performance photos", async () => {
    await page.getByRole("button", { name: "Share" }).click();
    const dialog = page.getByRole("dialog");
    await expect(dialog.getByRole("heading", { name: "Recap link" })).toBeVisible();
    await expect(
      dialog.getByRole("heading", { name: "Photos and videos in the link" })
    ).toBeVisible();
    const photos = dialog.getByRole("checkbox", { name: /^Photo \d, Crew Battle/ });
    await expect(photos).toHaveCount(2);
    await expect(photos.nth(0)).toBeChecked();
    await expect(photos.nth(1)).toBeChecked();
    await expect(dialog.getByRole("checkbox", { name: /^Video 1, Crew Battle/ })).toBeChecked();
    await photos.nth(0).uncheck();
    await expect(photos.nth(0)).not.toBeChecked();
    await photos.nth(0).check();
    await expect(photos.nth(0)).toBeChecked();
    await photos.nth(1).uncheck();
    const eventPhoto = dialog.getByRole("checkbox", { name: "Photo 1, Recap Classic" });
    await expect(eventPhoto).toBeChecked();
    await expect(dialog.getByRole("radio", { name: "Photo 1, Recap Classic" })).toBeChecked();
    await expect(dialog.getByRole("radio", { name: "No image" })).not.toBeChecked();
    await dialog.getByRole("radio", { name: /^Photo 1, Crew Battle/ }).check();
    await expect(
      dialog.getByLabel("Group by").getByRole("option", { name: "Dancers" })
    ).toHaveCount(0);
    await dialog.getByLabel("Group by").selectOption("none");
    await dialog.getByLabel("Sort by placement").check();
    await dialog.getByLabel("Link works for").selectOption({ label: "7 days" });
    const downloads = dialog.getByRole("checkbox", { name: /^Allow media downloads/ });
    await expect(downloads).not.toBeChecked();
    await downloads.check();
    await dialog.getByRole("button", { name: "Create recap link" }).click();
    await expect(
      dialog.getByText("Publish 1 routine, 1 video and 2 photos without names, working for 7 days?")
    ).toBeVisible();
    await expect(dialog.getByRole("img", { name: "Cover image" })).toBeVisible();
    await dialog.getByRole("button", { name: "Publish link" }).click();

    const url = await dialog.getByRole("textbox", { name: "Recap link" }).inputValue();
    recapPath = new URL(url).pathname;
    expect(recapPath).toMatch(/^\/recap\/[0-9a-f]{32}$/);
    await expect(dialog.locator(".recap-link-item")).toHaveCount(1);
    await expect(dialog.locator(".recap-link-item")).toContainText("Created");
    await expect(dialog.locator(".recap-link-item")).toContainText("Expires");
  });

  const outsider = await browser.newContext({
    viewport: { width: 390, height: 844 },
    extraHTTPHeaders: { "X-Forwarded-For": `10.99.4.${clients}` },
  });
  const phone = await outsider.newPage();
  let photoUrl = "";
  let posterUrl = "";
  let eventPhotoUrl = "";

  await test.step("someone without an account opens it on a phone", async () => {
    const response = await phone.goto(recapPath);
    expect(response?.status()).toBe(200);
    expect(response?.headers()["referrer-policy"]).toBe("no-referrer");
    await expect(phone.getByRole("heading", { name: "Recap Classic", level: 1 })).toBeVisible();
    await expect(phone.getByRole("heading", { name: "Crew Battle" })).toBeVisible();
    await expect(phone.getByText("Final · vs Crew Z · Won")).toBeVisible();
    await expect(phone).toHaveTitle("Recap Classic");
  });

  let previewUrl = "";
  await test.step("a link preview shows the event name and the selected cover", async () => {
    await expect(async () => {
      const shell = await phone.request.get(recapPath);
      expect(shell.headers()["cache-control"]).toBe("no-store");
      expect(shell.headers()["x-robots-tag"]).toContain("noindex");
      const html = await shell.text();
      expect(html).toContain('<meta property="og:title" content="Recap Classic" />');
      previewUrl = html.match(/<meta property="og:image" content="([^"]+)"/)?.[1] ?? "";
      expect(previewUrl).toMatch(new RegExp(`^https?://[^/]+${recapPath}/preview$`));
    }).toPass();
    const preview = await phone.request.get(new URL(previewUrl).pathname);
    expect(preview.status()).toBe(200);
    expect(preview.headers()["content-type"]).toMatch(/^image\//);
    expect(preview.headers()["cache-control"]).toBe("no-store");
    const picked = await phone.request.get(`${recapPath}/media/1`);
    expect(await preview.body()).toEqual(await picked.body());
  });

  await test.step("they see the results, then the video, then the picked photo", async () => {
    const videos = phone.locator(".recap-performance > h3 + .recap-videos");
    const row = phone.locator(".recap-performance > h3 + .recap-videos + .recap-photos");
    await expect(async () => {
      await phone.reload();
      await expect(videos.locator("video")).toHaveCount(1, { timeout: 2000 });
      await expect(row.getByRole("button", { name: /^Open photo/ })).toHaveCount(1, {
        timeout: 2000,
      });
    }).toPass();

    const video = videos.locator("video");
    posterUrl = (await video.getAttribute("poster")) ?? "";
    expect(posterUrl).toBe(`${recapPath}/media/2`);
    expect(await video.evaluate(v => (v as HTMLVideoElement).autoplay)).toBe(false);
    expect(await video.evaluate(v => (v as HTMLVideoElement).paused)).toBe(true);
    const poster = await phone.request.get(posterUrl);
    expect(poster.status()).toBe(200);
    expect(poster.headers()["content-type"]).toMatch(/^image\//);

    const token = recapPath.split("/").pop();
    const playback = await phone.request.post("/rpc/GetRecapVideoPlayback", {
      data: { token, index: 2 },
    });
    expect(playback.ok()).toBe(true);
    const body = await playback.json();
    expect(body.status).toBe("ready");
    expect(JSON.stringify(body)).not.toContain("download");
    expect(new Date(body.expiresAt).getTime()).toBeLessThanOrEqual(Date.now() + 900_000 + 5_000);
    expect(await video.getAttribute("src")).toContain(body.playbackUrl.split("?")[0]);
    const stream = await phone.request.get(body.playbackUrl, { headers: { Range: "bytes=0-99" } });
    expect(stream.status()).toBe(206);
    expect(stream.headers()["content-type"]).toBe("video/mp4");
    const download = phone.waitForEvent("download", { timeout: 10_000 });
    await videos.getByRole("link", { name: "Download video 1" }).click();
    expect((await download).suggestedFilename()).toBe("recap-video-3.mp4");
  });

  await test.step("one tap on the poster's play button starts the video on native controls", async () => {
    const videos = phone.locator(".recap-performance .recap-videos");
    const play = videos.getByRole("button", { name: "Play video 1" });
    const video = videos.locator("video");
    await expect(play).toBeEnabled();
    expect(await video.getAttribute("controls")).toBeNull();

    await play.click();
    await expect(play).toHaveCount(0);
    await expect(video).toHaveAttribute("controls", "");
    await expect.poll(() => video.evaluate(v => (v as HTMLVideoElement).paused)).toBe(false);
    await video.evaluate(v => (v as HTMLVideoElement).pause());
  });

  await test.step("they can open the picked photo full-screen", async () => {
    const row = phone.locator(".recap-videos + .recap-photos");
    const thumb = row.locator("img");
    photoUrl = `${recapPath}/media/1`;
    await expect(thumb).toHaveAttribute("src", `${photoUrl}?size=medium`);
    await expect
      .poll(() => thumb.evaluate(img => (img as HTMLImageElement).naturalWidth))
      .toBeGreaterThan(0);

    await row.getByRole("button", { name: "Open photo 1" }).click();
    const viewer = phone.getByRole("dialog", { name: "Photo" });
    await expect(viewer.locator("img")).toHaveAttribute("src", photoUrl);
    const download = phone.waitForEvent("download", { timeout: 10_000 });
    await viewer.getByRole("link", { name: "Download photo" }).click();
    expect((await download).suggestedFilename()).toMatch(/^recap-photo-2\./);
    await viewer.getByRole("button", { name: "Close" }).click();
    await expect(viewer).toHaveCount(0);

    const asset = await phone.request.get(photoUrl);
    expect(asset.status()).toBe(200);
    expect(asset.headers()["content-type"]).toMatch(/^image\//);
    expect(asset.headers()["cache-control"]).toBe("no-store");
    expect(asset.headers()["x-robots-tag"]).toContain("noindex");
    expect((await phone.request.get(`${recapPath}/media/3`)).status()).toBe(404);
  });

  await test.step("the selected performance photo is the cover and the event photo stays in the gallery", async () => {
    const cover = phone.locator(".recap-cover");
    const eventPhoto = phone.locator(".recap-event-photos img");
    eventPhotoUrl = `${recapPath}/media/0`;
    // The two photos finish processing independently. Refresh to pick up both.
    await expect(async () => {
      await phone.reload();
      await expect(cover.locator("img")).toHaveAttribute("src", photoUrl, { timeout: 2000 });
      await expect(eventPhoto).toHaveAttribute("src", `${eventPhotoUrl}?size=medium`, {
        timeout: 2000,
      });
    }).toPass({ timeout: 15_000 });
    await expect(cover.getByRole("heading", { name: "Recap Classic", level: 1 })).toBeVisible();
    await expect(phone.locator(".site-header")).toHaveCount(0);
    await expect(phone.getByText("Shared from Family Record")).toHaveCount(1);
    const routineBox = await phone.getByRole("heading", { name: "Crew Battle" }).boundingBox();
    expect(routineBox!.y + routineBox!.height).toBeLessThan(844);

    await cover.getByRole("button", { name: "Open cover image" }).click();
    const viewer = phone.getByRole("dialog", { name: "Photo" });
    await expect(viewer.locator("img")).toHaveAttribute("src", photoUrl);
    await viewer.getByRole("button", { name: "Close" }).click();
    await expect(viewer).toHaveCount(0);
    expect((await phone.request.get(eventPhotoUrl)).status()).toBe(200);
  });

  await test.step("a path below a live token cannot show the recap", async () => {
    const asset = await phone.request.get(`${recapPath}/recap.css`);
    expect(asset.status()).toBe(404);
    await phone.goto(`${recapPath}/extra`);
    await expect(phone.getByRole("heading", { name: "This link isn't available" })).toBeVisible();
    await expect(phone.getByRole("heading", { name: "Crew Battle" })).toHaveCount(0);
    await phone.goto(recapPath);
  });

  await test.step("an edit to the event leaves the published recap as it was", async () => {
    const final = page.locator(".perf", { hasText: "vs Crew Z" });
    await page.getByRole("dialog").getByRole("button", { name: "Close" }).click();
    await final.getByRole("button", { name: "Edit", exact: true }).click();
    await page.getByLabel("Against").fill("Crew Q");
    await page.getByRole("button", { name: "Save", exact: true }).click();
    await expect(page.locator(".matchup-line", { hasText: "vs Crew Q" })).toBeVisible();

    await phone.reload();
    await expect(phone.getByText("Final · vs Crew Z · Won")).toBeVisible();
    await expect(phone.getByText("Crew Q")).toHaveCount(0);
  });

  await test.step("turning it off ends access to the recap, its photos and its video", async () => {
    await page.getByRole("button", { name: "Share" }).click();
    const dialog = page.getByRole("dialog");
    await dialog.locator(".recap-link-item").getByRole("button", { name: "Turn off" }).click();
    await expect(dialog.locator(".recap-link-item")).toHaveCount(0);

    await phone.goto(recapPath);
    await expect(phone.getByRole("heading", { name: "This link isn't available" })).toBeVisible();
    await expect(phone.getByRole("heading", { name: "Crew Battle" })).toHaveCount(0);
    expect((await phone.request.get(photoUrl)).status()).toBe(404);
    expect((await phone.request.get(posterUrl)).status()).toBe(404);
    expect((await phone.request.get(`${posterUrl}?download=1`)).status()).toBe(404);
    expect((await phone.request.get(`${photoUrl}?download=1`)).status()).toBe(404);
    const playback = await phone.request.post("/rpc/GetRecapVideoPlayback", {
      data: { token: recapPath.split("/").pop(), index: 2 },
    });
    expect(playback.ok()).toBe(false);
    expect(await playback.text()).toContain("This link isn't available");
    expect((await phone.request.get(eventPhotoUrl)).status()).toBe(404);
    expect((await phone.request.get(new URL(previewUrl).pathname)).status()).toBe(404);
    const shell = await (await phone.request.get(recapPath)).text();
    expect(shell).not.toContain("Recap Classic");
    expect(shell).not.toContain("/preview");
  });

  await outsider.close();
});

test("highlights shared in a recap link play from their clips' own short files, one person's on their chip", async ({
  page,
  browser,
  request,
}) => {
  test.setTimeout(180_000);
  let videoId = 0;
  let eventId = 0;
  const clipIds: number[] = [];
  const people = new Map<string, number>();

  await test.step("sign up and attach a twelve-second video to a performance", async () => {
    const email = `ui-recap-clips-${Date.now()}@family-portal.invalid`;
    await page.goto("/create-account");
    await page.getByLabel("Full Name").fill("Highlights Parent");
    await page.getByLabel("Email Address").fill(email);
    await page.getByLabel("Password", { exact: true }).fill("ui-portal-password");
    await page.getByLabel("Confirm Password").fill("ui-portal-password");
    await page.getByLabel("Birthday").fill("1988-02-01");
    await page.getByRole("button", { name: "Create Account" }).click();
    await expect(page).toHaveURL(/\/dashboard$/);
    await enableVideoFor(request, email);
    for (const [i, name] of ["Ava Quill", "Bo Quill"].entries()) {
      const added = await page.request.post("/rpc/AddPerson", {
        data: {
          name,
          gender: 1,
          birthdate: `201${i + 2}-04-0${i + 1}`,
          isPregnancy: false,
          familyId: 0,
          birthTime: null,
          birthPlace: null,
          birthWeight: null,
          birthLength: null,
          stated: 0,
          anchorId: 0,
          additionalAnchorIds: [],
          childIds: [],
        },
      });
      expect(added.ok(), await added.text()).toBe(true);
      people.set(name, (await added.json()).person.id);
    }

    await page.goto("/activities");
    await page.getByRole("button", { name: "New program" }).click();
    await page.locator("#newActivityName").fill("Dance");
    await page.getByRole("button", { name: "Add program" }).click();
    await page.getByLabel("Season name").fill("2026");
    await page.getByRole("button", { name: "Add season" }).click();
    await page.getByRole("link", { name: "2026" }).click();
    await expect(page).toHaveURL(/\/season\/\d+$/);

    await page.getByRole("button", { name: "Add event", exact: true }).click();
    await page.getByLabel("Event type", { exact: true }).selectOption({ label: "Competition" });
    await page.locator("#eventName").fill("Clip Classic");
    await page.locator("#eventStart").fill("2026-10-17");
    await page.getByRole("button", { name: "Add event", exact: true }).click();
    await page.getByRole("button", { name: "Add routine" }).click();
    await page.locator("#entryName").fill("Crew Battle");
    await page.getByRole("checkbox", { name: "Ava Quill" }).check();
    await page.getByRole("checkbox", { name: "Bo Quill" }).check();
    await page.getByRole("button", { name: "Add routine" }).click();
    await page.locator(".schedule").getByRole("link", { name: "Clip Classic" }).click();
    await expect(page.getByRole("heading", { name: "Clip Classic", level: 1 })).toBeVisible();
    eventId = Number(new URL(page.url()).pathname.split("/").pop());
    expect(eventId).toBeGreaterThan(0);

    await page.getByRole("button", { name: "Record results" }).click();
    await page.getByRole("button", { name: "+ Head-to-head" }).click();
    await page.getByLabel("Round").fill("Final");
    await page
      .locator(".perf-media-actions input[type=file]")
      .setInputFiles("tests/ui/clips-video.mp4");
    await expect(page.locator(".draft-media-item")).toHaveCount(1);
    await page.getByRole("button", { name: "Save", exact: true }).click();
    const href = await page.locator(".perf a.media-grid-item").first().getAttribute("href");
    videoId = Number(href?.split("/").pop());
    expect(videoId).toBeGreaterThan(0);
  });

  await test.step("save two two-second clips, one of each dancer, and make each its dancer's highlights", async () => {
    await expect(async () => {
      const made = await page.request.post("/rpc/CreateVideoClip", {
        data: {
          videoId,
          startMs: 4000,
          endMs: 6000,
          posterMs: 4200,
          title: "The joke",
          personIds: [people.get("Ava Quill")],
        },
      });
      expect(made.ok()).toBe(true);
      clipIds.push((await made.json()).clip.id);
    }).toPass({ timeout: 60_000 });
    const second = await page.request.post("/rpc/CreateVideoClip", {
      data: {
        videoId,
        startMs: 8000,
        endMs: 10000,
        posterMs: 8200,
        title: "",
        personIds: [people.get("Bo Quill")],
      },
    });
    expect(second.ok(), await second.text()).toBe(true);
    clipIds.push((await second.json()).clip.id);
    const sets: [number, number[]][] = [
      [0, clipIds],
      [people.get("Ava Quill")!, [clipIds[0]]],
      [people.get("Bo Quill")!, [clipIds[1]]],
    ];
    for (const [personId, ids] of sets) {
      const set = await page.request.post("/rpc/SetHighlights", {
        data: { eventId, personId, revision: 0, clipIds: ids },
      });
      expect(set.ok(), await set.text()).toBe(true);
    }
  });

  let recapPath = "";
  await test.step("with names shown, the share dialog ticks every set of highlights", async () => {
    await page.reload();
    await page.getByRole("button", { name: "Share" }).click();
    const dialog = page.getByRole("dialog");
    const sets = dialog.getByRole("group", { name: "Highlights" });
    await expect(sets.getByRole("checkbox")).toHaveCount(1);
    await dialog.getByRole("checkbox", { name: "Show names", exact: true }).setChecked(true);
    await expect(sets.getByRole("checkbox")).toHaveCount(3);
    for (const name of [
      "The competition's highlights",
      "Ava Quill's highlights",
      "Bo Quill's highlights",
    ]) {
      await expect(sets.getByRole("checkbox", { name })).toBeChecked();
    }
    await expect(sets.getByRole("listitem").first()).toContainText("2 clips");
    await dialog.getByRole("checkbox", { name: /^Video 1, Crew Battle/ }).uncheck();
    await dialog.getByRole("button", { name: "Create recap link" }).click();
    await expect(dialog.getByText(/^Publish 1 routine and 2 clips with names/)).toBeVisible();
    await dialog.getByRole("button", { name: "Publish link" }).click();
    recapPath = new URL(await dialog.getByRole("textbox", { name: "Recap link" }).inputValue())
      .pathname;
  });

  const outsider = await browser.newContext({
    viewport: { width: 390, height: 844 },
    extraHTTPHeaders: { "X-Forwarded-For": `10.98.4.${clients}` },
  });
  const phone = await outsider.newPage();

  await test.step("a recipient sees two compact tiles, and a tile plays its clip's own two-second file in the player", async () => {
    const gallery = phone.locator("#recap-highlights");
    await phone.goto(recapPath);
    await expect(gallery.getByRole("heading", { name: "Highlights" })).toBeVisible();
    await expect(gallery.getByText("The joke")).toBeVisible();
    await expect(phone.locator(".recap-performance video")).toHaveCount(0);
    await expect(async () => {
      await phone.reload();
      await expect(gallery.locator(".highlights-tile:not(.is-preparing)")).toHaveCount(2, {
        timeout: 2000,
      });
    }).toPass({ timeout: 60_000 });
    expect(await gallery.locator(".highlights-tile img").first().getAttribute("src")).toBe(
      `${recapPath}/media/highlights/0?size=medium`
    );
    await expect(
      phone.getByRole("button", { name: /^Watch the highlights, 2 clips · 4 sec$/ })
    ).toBeVisible();
    await phone.waitForTimeout(700);
    await phone.screenshot({ path: "build/showcase-screenshots/small-recap.png", fullPage: true });

    await gallery.getByRole("button", { name: /^Play clip 1, The joke/ }).click();
    const player = phone.locator("#recap-player");
    await expect(player).toHaveClass(/is-open/);
    await expect(player.getByText("1 of 2")).toBeVisible();
    const video = player.locator("video");
    await expect
      .poll(() => video.evaluate(v => (v as HTMLVideoElement).duration), { timeout: 15_000 })
      .toBeGreaterThan(1.5);
    expect(await video.evaluate(v => (v as HTMLVideoElement).duration)).toBeLessThan(2.5);
  });

  await test.step("the player moves on by itself and ends on a way back to the recap", async () => {
    const player = phone.locator("#recap-player");
    await expect(player.getByText("2 of 2")).toBeVisible({ timeout: 15_000 });
    await expect(player.getByText("That's all 2 clips.")).toBeVisible({ timeout: 15_000 });
    await player.getByRole("button", { name: "Back to the recap" }).click();
    await expect(player).not.toHaveClass(/is-open/);
    await expect(phone.locator(".highlights-tile.is-watched")).toHaveCount(2);
  });

  await test.step("choosing one dancer shows their highlights, and the player plays only their clip's short file", async () => {
    const gallery = phone.locator("#recap-highlights");
    const chips = gallery.getByRole("group", { name: "Whose highlights to show" });
    await expect(chips.getByRole("button")).toHaveText([
      "The competition",
      "Ava Quill",
      "Bo Quill",
    ]);
    await expect(gallery.locator(".highlights-tile-title")).toHaveText(["The joke", "Bo Quill"]);

    await chips.getByRole("button", { name: "Bo Quill" }).click();
    await expect(chips.getByRole("button", { name: "Bo Quill" })).toHaveAttribute(
      "aria-pressed",
      "true"
    );
    await expect(gallery.locator(".highlights-tile")).toHaveCount(1);
    await expect(gallery.locator(".highlights-tile-title")).toHaveText(["Bo Quill"]);

    await phone.getByRole("button", { name: /^Watch Bo Quill's highlights, 1 clip/ }).click();
    const player = phone.locator("#recap-player");
    await expect(player.getByText("1 of 1")).toBeVisible();
    const video = player.locator("video");
    await expect
      .poll(() => video.evaluate(v => (v as HTMLVideoElement).currentTime), { timeout: 15_000 })
      .toBeGreaterThan(0);
    const played = await video.evaluate(v => (v as HTMLVideoElement).currentSrc);
    const token = recapPath.split("/").pop();
    const ownFile = await phone.request.post("/rpc/GetRecapHighlightPlayback", {
      data: { token, index: 1 },
    });
    expect(ownFile.ok()).toBe(true);
    expect(played).toContain((await ownFile.json()).playbackUrl.split("?")[0]);
    await phone.keyboard.press("Escape");
    await expect(player).not.toHaveClass(/is-open/);

    const whole = await phone.request.post("/rpc/GetRecapVideoPlayback", {
      data: { token, index: 0 },
    });
    expect(whole.ok()).toBe(false);
  });

  await outsider.close();
});
