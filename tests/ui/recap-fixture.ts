import { expect, type APIRequestContext, type Page } from "@playwright/test";
import { enableVideoFor } from "./admin";
import { signupHeaders } from "./signup";

// A two-day dance weekend. Every name, place and event here is made up.
export const weekend = {
  event: "Starlight Dance Classic",
  host: "Starlight Dance Co.",
  location: "Harborview Civic Theatre, Maple Falls",
  saturday: "2026-11-14",
  sunday: "2026-11-15",
};

type Result = {
  kind: "placement" | "adjudication" | "award";
  label?: string;
  rank?: number;
  outOf?: number;
  category?: string;
  dancer?: string;
};
type Routine = {
  name: string;
  format: string;
  style: string;
  division?: string;
  dancers: string[];
  performances: { day: string; round?: string; results: Result[] }[];
};

export const dancers = ["Ava Linwood", "Mila Linwood", "Noor Castellan", "June Ashby"];

export const solo = "Paper Lanterns";
export const jazzGroup = "Neon Static";

export const routines: Routine[] = [
  {
    name: solo,
    format: "Solo",
    style: "Contemporary",
    division: "Teen",
    dancers: ["Ava Linwood"],
    performances: [
      {
        day: weekend.saturday,
        results: [
          { kind: "placement", rank: 2, outOf: 22, category: "Open" },
          { kind: "adjudication", label: "Elite" },
          { kind: "award", label: "Choreography Award" },
          { kind: "award", label: "Category Winner", dancer: "Ava Linwood" },
        ],
      },
    ],
  },
  {
    name: "Two Rivers",
    format: "Duet",
    style: "Lyrical",
    dancers: ["Ava Linwood", "Mila Linwood"],
    performances: [
      {
        day: weekend.saturday,
        results: [
          { kind: "placement", rank: 1, outOf: 9 },
          { kind: "adjudication", label: "Platinum" },
          { kind: "award", label: "Judges' Choice for Musicality" },
        ],
      },
    ],
  },
  {
    name: "Clockwork",
    format: "Trio",
    style: "Tap",
    dancers: ["Ava Linwood", "Mila Linwood", "Noor Castellan"],
    performances: [
      {
        day: weekend.saturday,
        results: [
          { kind: "placement", rank: 4, outOf: 11 },
          { kind: "adjudication", label: "High Gold" },
        ],
      },
    ],
  },
  {
    name: "Thunder Road",
    format: "Line",
    style: "Hip Hop",
    dancers,
    performances: [
      { day: weekend.saturday, results: [] },
      {
        day: weekend.sunday,
        results: [
          { kind: "placement", rank: 3, outOf: 14 },
          { kind: "adjudication", label: "Platinum" },
        ],
      },
    ],
  },
  {
    name: jazzGroup,
    format: "Small Group",
    style: "Jazz",
    dancers,
    performances: [
      {
        day: weekend.sunday,
        results: [
          { kind: "adjudication", label: "High Gold" },
          { kind: "award", label: "Best Costume" },
        ],
      },
    ],
  },
  {
    name: "Gilded Hour",
    format: "Small Group",
    style: "Musical Theatre",
    dancers,
    performances: [
      {
        day: weekend.sunday,
        results: [
          { kind: "placement", rank: 5 },
          { kind: "adjudication", label: "Gold" },
        ],
      },
    ],
  },
  {
    name: "Saltwater",
    format: "Solo",
    style: "Ballet",
    division: "Senior",
    dancers: ["Mila Linwood"],
    performances: [
      {
        day: weekend.sunday,
        results: [
          { kind: "placement", rank: 6, outOf: 18 },
          { kind: "adjudication", label: "High Gold" },
          { kind: "award", label: "Outstanding Technique in the Senior Classical Ballet Division" },
        ],
      },
    ],
  },
];

async function call<T>(request: APIRequestContext, proc: string, data: object): Promise<T> {
  const resp = await request.post(`/rpc/${proc}`, { data });
  expect(resp.ok(), `${proc}: ${await resp.text()}`).toBe(true);
  return (await resp.json()) as T;
}

/**
 * Signs a parent up in `page`'s browser context and records the whole weekend
 * through the API, then adds an event photo and the solo's photo and video
 * through the event page. Leaves `page` on the event page.
 */
export async function recordWeekend(page: Page, request: APIRequestContext, tag: string) {
  const email = `ui-${tag}-${Date.now()}@family-portal.invalid`;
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
  expect((await signup.json()).success, "signup").toBe(true);
  await enableVideoFor(request, email);
  const rpc = page.request;

  const people = new Map<string, number>();
  for (const [i, name] of dancers.entries()) {
    const added = await call<{ person: { id: number } }>(rpc, "AddPerson", {
      name,
      gender: 1,
      birthdate: `201${i + 1}-0${i + 2}-1${i}`,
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
    people.set(name, added.person.id);
  }

  const activity = await call<{ activity: { id: number } }>(rpc, "CreateActivity", {
    familyId: 0,
    name: "Dance",
    kind: "dance",
  });
  const season = await call<{ season: { id: number } }>(rpc, "CreateSeason", {
    activityId: activity.activity.id,
    name: "Competition 2026",
    startDate: null,
    endDate: null,
    notes: "",
  });
  const event = await call<{ event: { id: number } }>(rpc, "CreateEvent", {
    seasonId: season.season.id,
    name: weekend.event,
    host: weekend.host,
    location: weekend.location,
    startDate: weekend.saturday,
    endDate: weekend.sunday,
    notes: "",
  });

  for (const routine of routines) {
    const entry = await call<{ entry: { entry: { id: number } } }>(rpc, "CreateEntry", {
      seasonId: season.season.id,
      name: routine.name,
      format: routine.format,
      style: routine.style,
      division: routine.division ?? "",
      level: "",
      notes: "",
      personIds: routine.dancers.map(name => people.get(name)),
    });
    for (const performance of routine.performances) {
      await call(rpc, "SaveAppearance", {
        id: 0,
        eventId: event.event.id,
        entryId: entry.entry.entry.id,
        occurredAt: performance.day,
        notes: "",
        matchup: null,
        photoIds: [],
        results: performance.results.map(result => ({
          kind: result.kind,
          label: result.label ?? "",
          rank: result.rank ?? null,
          outOf: result.outOf ?? null,
          category: result.category ?? "",
          score: null,
          personId: result.dancer ? people.get(result.dancer) : null,
          notes: "",
        })),
      });
    }
  }

  await page.goto("/activities");
  await page.getByRole("link", { name: "Competition 2026" }).first().click();
  await page.locator(".schedule").getByRole("link", { name: weekend.event }).click();
  await expect(page.getByRole("heading", { name: weekend.event, level: 1 })).toBeVisible();

  await page.getByRole("button", { name: "Add photos" }).click();
  await page
    .locator(".perf-media-actions input[type=file]")
    .setInputFiles("backend/seedphotos/ballet-studio.jpg");
  await expect(page.locator(".draft-media-item")).toHaveCount(1);
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByRole("button", { name: "Edit photos" })).toBeVisible();

  const soloCard = page.locator(".perf-card", {
    has: page.getByRole("link", { name: solo, exact: true }),
  });
  await soloCard.getByRole("button", { name: "Edit", exact: true }).click();
  const files = page.locator(".perf-media-actions input[type=file]");
  await files.setInputFiles("backend/seedphotos/bubbles-park.jpg");
  await expect(page.locator(".draft-media-item")).toHaveCount(1);
  await files.setInputFiles("tests/ui/recap-clip.mp4");
  await expect(page.locator(".draft-media-item")).toHaveCount(2);
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(soloCard.getByRole("button", { name: "Edit", exact: true })).toBeVisible();
}

/** Publishes a recap link of just these routines, with names, through the share dialog. */
export async function publishRecap(page: Page, include: string[]): Promise<string> {
  await page.getByRole("button", { name: "Share" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByRole("heading", { name: "Recap link" })).toBeVisible();
  for (const routine of routines) {
    await dialog
      .getByRole("checkbox", { name: routine.name, exact: true })
      .setChecked(include.includes(routine.name));
  }
  await dialog.getByRole("checkbox", { name: "Show names", exact: true }).setChecked(true);
  await dialog.getByRole("checkbox", { name: "Results so far", exact: true }).setChecked(false);
  await dialog.getByLabel("Group by").selectOption("day");
  await dialog.getByRole("button", { name: "Create recap link" }).click();
  await dialog.getByRole("button", { name: "Publish link" }).click();
  const url = await dialog.getByRole("textbox", { name: "Recap link" }).inputValue();
  await dialog.getByRole("button", { name: "Close" }).click();
  await expect(dialog).toHaveCount(0);
  return new URL(url).pathname;
}
