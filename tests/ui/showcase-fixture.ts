import { expect, type APIRequestContext, type Page } from "@playwright/test";
import { enableVideoFor } from "./admin";
import { signupHeaders } from "./signup";

// A spring musical with three children. Every name, place and title here is made up.
export const production = {
  activity: "Theater",
  season: "Spring 2026",
  event: "The Lantern Thief",
  show: "The Lantern Thief",
  host: "Maple Falls Youth Stage",
  location: "Harborview Civic Theatre",
  day: "2026-04-18",
};

export const cast = [
  { name: "Ava Linwood", role: "Wren, the thief" },
  { name: "Mila Linwood", role: "Captain Ostrander" },
  { name: "Theo Linwood", role: "Lamplighter" },
];

const scenes = [
  "Overture",
  "Market at dusk",
  "The lantern goes missing",
  "Wren's song",
  "Chase over the rooftops",
  "The captain's oath",
  "Lamplighter's lament",
  "Night watch",
  "A narrow escape",
  "Hide and seek",
  "The bargain",
  "Curtain, act one",
  "Entr'acte",
  "Morning in the square",
  "The trial",
  "Captain's reprise",
  "Where the light goes",
  "Rooftop duet",
  "The confession",
  "Lanterns everywhere",
  "Theo's tap break",
  "The return",
  "Wedding of the lamps",
  "Finale",
  "Bows",
  "Ava's bow",
  "Mila's bow",
  "Theo's bow",
];

/** Who is tagged on each scene, by cast position, so each child has a different number of clips. */
export function sceneCast(i: number): number[] {
  if (i >= 25) return [i - 25];
  if (i % 7 === 0) return [0, 1, 2];
  if (i % 3 === 0) return [1];
  if (i % 4 === 0) return [2];
  return [0];
}

export const clipTitles = scenes;

async function call<T>(request: APIRequestContext, proc: string, data: object): Promise<T> {
  const resp = await request.post(`/rpc/${proc}`, { data });
  expect(resp.ok(), `${proc}: ${await resp.text()}`).toBe(true);
  return (await resp.json()) as T;
}

/**
 * Signs a parent up and records one showing of the musical: two acts of
 * portrait video, two group photos, three cast members with roles and
 * profile photos, and unless `scenes` is false, 28 tagged clips curated in
 * scene order into the show's highlights and each child's. Leaves `page` on
 * the event page.
 */
export async function recordProduction(
  page: Page,
  request: APIRequestContext,
  { scenes: withScenes = true } = {}
) {
  const email = `ui-showcase-${Date.now()}@family-portal.invalid`;
  const signup = await page.request.post("/api/signup", {
    headers: signupHeaders(),
    data: {
      name: "Dana Linwood",
      email,
      password: "ui-portal-password",
      confirmPassword: "ui-portal-password",
      familyCode: "",
      initialPersonName: "Dana Linwood",
      initialPersonGender: 1,
      initialPersonBirthdate: "1986-03-09",
    },
  });
  expect(signup.ok(), await signup.text()).toBe(true);
  await enableVideoFor(request, email);
  const rpc = page.request;

  const ids: number[] = [];
  for (const [i, member] of cast.entries()) {
    const added = await call<{ person: { id: number } }>(rpc, "AddPerson", {
      name: member.name,
      gender: 1,
      birthdate: `201${i + 2}-0${i + 3}-1${i}`,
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
    });
    ids.push(added.person.id);
  }

  const activity = await call<{ activity: { id: number } }>(rpc, "CreateActivity", {
    familyId: 0,
    name: production.activity,
    kind: "theater",
  });
  const season = await call<{ season: { id: number } }>(rpc, "CreateSeason", {
    activityId: activity.activity.id,
    name: production.season,
    startDate: null,
    endDate: null,
    notes: "",
  });
  const event = await call<{ event: { id: number } }>(rpc, "CreateEvent", {
    seasonId: season.season.id,
    noncompetitive: true,
    name: production.event,
    host: production.host,
    location: production.location,
    startDate: production.day,
    endDate: null,
    notes: "",
  });
  const entry = await call<{ entry: { entry: { id: number } } }>(rpc, "CreateEntry", {
    seasonId: season.season.id,
    name: production.show,
    format: "",
    style: "",
    division: "",
    level: "",
    notes: "",
    personIds: ids,
    roles: Object.fromEntries(ids.map((id, i) => [id, cast[i].role])),
  });
  const appearance = await call<{ appearance: { appearance: { id: number } } }>(
    rpc,
    "SaveAppearance",
    {
      id: 0,
      eventId: event.event.id,
      entryId: entry.entry.entry.id,
      occurredAt: production.day,
      notes: "",
      matchup: null,
      photoIds: [],
      results: [],
    }
  );

  await page.goto("/activities");
  await page.getByRole("link", { name: production.season }).first().click();
  await page.locator(".schedule").getByRole("link", { name: production.event }).click();
  await expect(page.getByRole("heading", { name: production.event, level: 1 })).toBeVisible();

  const card = page.locator(".perf-card").first();
  await card.getByRole("button", { name: "Edit", exact: true }).click();
  const files = page.locator(".perf-media-actions input[type=file]");
  const uploads = [
    "backend/seedphotos/ballet-studio.jpg",
    "backend/seedphotos/parachute-games.jpg",
    "tests/ui/showcase-act1.mp4",
    "tests/ui/showcase-act2.mp4",
  ];
  for (const [n, file] of uploads.entries()) {
    await files.setInputFiles(file);
    await expect(page.locator(".draft-media-item")).toHaveCount(n + 1);
  }
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(card.getByRole("button", { name: "Edit", exact: true })).toBeVisible();

  const href = await card
    .locator("a.media-grid-item")
    .evaluateAll(links => links.map(link => Number(link.getAttribute("href")?.split("/").pop())));
  expect(href.length).toBe(4);
  const videos: number[] = [];
  const photos: number[] = [];
  for (const id of href) {
    const probe = await rpc.post("/rpc/ListVideoClips", { data: { videoId: id } });
    (probe.ok() ? videos : photos).push(id);
  }
  expect([photos.length, videos.length]).toEqual([2, 2]);
  const [photoA] = photos;
  const [videoA, videoB] = videos.sort((a, b) => a - b);

  for (const [i, id] of ids.entries()) {
    await call(rpc, "SetProfilePhoto", {
      personId: id,
      photoId: photoA,
      cropX: 25 + i * 25,
      cropY: 40,
      cropScale: 2.5,
    });
  }
  const recorded = { eventId: event.event.id, people: ids, videos: [videoA, videoB] };
  if (!withScenes) return recorded;

  await expect(async () => {
    const made = await rpc.post("/rpc/CreateVideoClip", {
      data: {
        videoId: videoA,
        startMs: 0,
        endMs: 1400,
        posterMs: 700,
        title: scenes[0],
        personIds: [],
      },
    });
    expect(made.ok()).toBe(true);
  }).toPass({ timeout: 90_000 });
  await expect(async () => {
    const made = await rpc.post("/rpc/CreateVideoClip", {
      data: {
        videoId: videoB,
        startMs: 0,
        endMs: 1400,
        posterMs: 700,
        title: scenes[14],
        personIds: sceneCast(14).map(c => ids[c]),
      },
    });
    expect(made.ok()).toBe(true);
  }).toPass({ timeout: 90_000 });

  for (let i = 1; i < scenes.length; i++) {
    if (i === 14) continue;
    const onB = i >= 14;
    const at = ((onB ? i - 14 : i) * 3000) % 40000;
    await call(rpc, "CreateVideoClip", {
      videoId: onB ? videoB : videoA,
      startMs: at,
      endMs: at + 1200 + (i % 4) * 300,
      posterMs: at + 400,
      title: scenes[i],
      personIds: sceneCast(i).map(c => ids[c]),
    });
  }

  type Clip = { id: number; title: string; personIds: number[] | null };
  const stage = await call<{ clips: Clip[] }>(rpc, "GetEventHighlights", {
    eventId: event.event.id,
  });
  const byScene = scenes.map(title => stage.clips.find(clip => clip.title === title)!);
  for (const personId of [0, ...ids]) {
    const mine = byScene.filter(clip => personId === 0 || clip.personIds?.includes(personId));
    await call(rpc, "SetHighlights", {
      eventId: event.event.id,
      personId,
      revision: 0,
      clipIds: mine.map(clip => clip.id),
    });
  }
  return recorded;
}
