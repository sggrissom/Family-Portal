import { test, expect, type Page } from "@playwright/test";

let pageErrors: string[] = [];
let clients = 0;

test.beforeEach(({ page }) => {
  pageErrors = [];
  page.on("pageerror", error => pageErrors.push(error.message));
});

test.afterEach(() => {
  expect(pageErrors, "the page threw while the test ran").toEqual([]);
});

async function call(page: Page, proc: string, data: object) {
  const response = await page.request.post(`/rpc/${proc}`, { data });
  expect(response.ok(), await response.text()).toBe(true);
  return response.json();
}

// Signup is limited per address, and the limit is shared with the other specs.
async function signUp(page: Page) {
  clients++;
  const signup = await page.request.post("/api/signup", {
    headers: { "X-Forwarded-For": `10.${test.info().workerIndex}.11.${clients}` },
    data: {
      name: "Picker Parent",
      email: `ui-picker-${Date.now()}@family-portal.invalid`,
      password: "ui-portal-password",
      confirmPassword: "ui-portal-password",
      familyCode: "",
      initialPersonName: "Picker Parent",
      initialPersonGender: 1,
      initialPersonBirthdate: "1986-03-09",
    },
  });
  expect(await signup.json()).toMatchObject({ success: true });
  await page.goto("/dashboard");
  await expect(page.getByRole("heading", { name: /Welcome/ })).toBeVisible();
}

async function addPerson(page: Page, name: string): Promise<number> {
  await call(page, "AddPerson", { name, gender: 2, birthdate: "1975-05-05", isPregnancy: false });
  const { people } = await call(page, "ListPeople", {});
  return people.find((p: { name: string }) => p.name === name).id;
}

async function makeExtended(page: Page, personIds: number[]) {
  const { households } = await call(page, "ListHouseholdPeople", {});
  await call(page, "SetPeopleExtended", {
    familyId: households[0].familyId,
    personIds,
    extended: true,
  });
}

test("a moment is recorded for an extended relative with the keyboard", async ({ page }) => {
  await signUp(page);
  const ray = await addPerson(page, "Ray Lindqvist");
  const june = await addPerson(page, "June Lindqvist");

  const who = page.getByRole("group", { name: "Who is this about?" });
  const more = page.getByRole("button", { name: "More family" });
  const results = page.getByRole("group", { name: "More family" });

  await page.goto("/add-milestone");
  await expect(who.getByRole("button")).toHaveCount(3);
  await expect(more).toHaveCount(0);

  await makeExtended(page, [ray, june]);
  await page.goto("/add-milestone");
  await expect(who.getByRole("button")).toHaveText([/Picker/]);
  await who.getByRole("button", { name: "Picker" }).click();

  await more.focus();
  await page.keyboard.press("Enter");
  await expect(more).toHaveAttribute("aria-expanded", "true");
  await expect(results.getByRole("button")).toHaveCount(2);

  await page.keyboard.press("Tab");
  await page.keyboard.type("june");
  await expect(results.getByRole("button")).toHaveText([/June Lindqvist/]);
  await page.keyboard.press("Enter");
  await expect(page, "Enter in the search box must not save").toHaveURL(/\/add-milestone$/);
  await expect(page.getByRole("alert")).toHaveCount(0);
  await page.keyboard.press("Tab");
  await page.keyboard.press("Space");
  const juneResult = results.getByRole("button", { name: "June Lindqvist" });
  await expect(juneResult).toHaveAttribute("aria-pressed", "true");
  await expect(juneResult).toBeFocused();

  await page.getByRole("searchbox", { name: "Search by name" }).fill("parent");
  await expect(results.getByRole("button")).toHaveText([/Picker Parent/]);

  await more.click();
  await expect(results).toHaveCount(0);
  await expect(who.getByRole("button", { name: "June" })).toHaveAttribute("aria-pressed", "true");

  await page.locator("textarea").first().fill("Won the village chess cup");
  await page.getByRole("button", { name: "Save", exact: false }).last().click();
  await expect(page).toHaveURL(new RegExp(`/profile/${june}$`));

  await page.goto("/add-milestone");
  await expect(who.getByRole("button")).toHaveText([/Picker/]);
  await expect(who.locator("[aria-pressed=true]")).toHaveCount(0);
});

test("adding from an extended relative's profile preselects them", async ({ page }) => {
  await signUp(page);
  const ray = await addPerson(page, "Ray Lindqvist");
  await makeExtended(page, [ray]);

  await page.goto(`/profile/${ray}`);
  await page.getByRole("button", { name: "Add", exact: true }).first().click();
  const sheet = page.getByRole("dialog", { name: "Add" });
  await expect(sheet.getByRole("button", { name: "Ray" })).toHaveAttribute("aria-pressed", "true");
  await sheet.getByRole("link", { name: "Measurement" }).click();
  await expect(page).toHaveURL(new RegExp(`/add-growth/${ray}$`));
  await expect(
    page.getByRole("group", { name: "Who was measured?" }).getByRole("button", { name: "Ray" })
  ).toHaveAttribute("aria-pressed", "true");
});

test("the Add sheet keeps what was picked while it refreshes", async ({ page }) => {
  await signUp(page);
  const ray = await addPerson(page, "Ray Lindqvist");
  const june = await addPerson(page, "June Lindqvist");
  await makeExtended(page, [ray, june]);
  await page.goto("/dashboard");

  let holding = false;
  let release = () => {};
  await page.route("**/rpc/ListPeople", async route => {
    if (holding) await new Promise<void>(resolve => (release = resolve));
    await route.continue();
  });
  const add = page.getByRole("button", { name: "Add", exact: true }).first();
  const sheet = page.getByRole("dialog", { name: "Add" });
  const more = sheet.getByRole("button", { name: "More family" });
  const results = sheet.getByRole("group", { name: "More family" });
  const search = sheet.getByRole("searchbox", { name: "Search by name" });
  const refreshed = async () => {
    const response = page.waitForResponse("**/rpc/ListPeople");
    release();
    await (await response).finished();
    await page.evaluate(
      () => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done)))
    );
  };

  await add.click();
  await expect(more).toBeVisible();
  await sheet.getByRole("button", { name: "Close" }).click();

  holding = true;
  await add.click();
  await more.click();
  await search.fill("june");
  await results.getByRole("button", { name: "June Lindqvist" }).click();
  await refreshed();
  await expect(search).toHaveValue("june");
  await expect(results.getByRole("button", { name: "June Lindqvist" })).toHaveAttribute(
    "aria-pressed",
    "true"
  );

  await sheet.getByRole("button", { name: "Close" }).click();
  await add.click();
  await expect(search).toHaveCount(0);
  await expect(sheet.locator("[aria-pressed=true]")).toHaveCount(0);
  await refreshed();

  await sheet.getByRole("button", { name: "Close" }).click();
  await page.goto(`/profile/${ray}`);
  holding = false;
  await add.click();
  const rayChip = sheet.getByRole("button", { name: "Ray" });
  await expect(rayChip).toHaveAttribute("aria-pressed", "true");
  await sheet.getByRole("button", { name: "Close" }).click();

  holding = true;
  await add.click();
  await rayChip.click();
  await refreshed();
  await expect(rayChip).toHaveAttribute("aria-pressed", "false");
});

test("editing a routine keeps an extended dancer in view", async ({ page }) => {
  await signUp(page);
  const ray = await addPerson(page, "Ray Lindqvist");
  const june = await addPerson(page, "June Lindqvist");
  await makeExtended(page, [ray, june]);
  const { activity } = await call(page, "CreateActivity", { name: "Dance", kind: "dance" });
  const { season } = await call(page, "CreateSeason", {
    activityId: activity.id,
    name: "2026",
    startDate: "2026-09-01",
  });
  await call(page, "CreateEntry", { seasonId: season.id, name: "Duet", personIds: [june] });

  await page.goto(`/season/${season.id}`);
  await page.getByRole("button", { name: /Edit.*Duet/ }).click();
  await expect(page.getByRole("checkbox", { name: "June Lindqvist" })).toBeChecked();
  await expect(page.getByRole("checkbox", { name: "Ray Lindqvist" })).toHaveCount(0);
  await page.getByRole("button", { name: "More family" }).click();
  await page.getByRole("checkbox", { name: "Ray Lindqvist" }).check();
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByRole("checkbox")).toHaveCount(0);

  const { entries } = await call(page, "GetSeasonOverview", { seasonId: season.id });
  expect([...entries[0].personIds].sort()).toEqual([ray, june].sort());
});

test("interviews list extended relatives behind More family", async ({ page }) => {
  await signUp(page);
  const ray = await addPerson(page, "Ray Lindqvist");
  await makeExtended(page, [ray]);
  await page.goto("/interviews");
  await expect(page.getByText("Ray Lindqvist")).toHaveCount(0);
  await page.getByRole("button", { name: "More family" }).click();
  await page.getByRole("searchbox", { name: "Search by name" }).fill("lind");
  await expect(page.getByRole("link", { name: /Ray Lindqvist/ })).toBeVisible();

  await page.goto("/interview/import");
  const whose = page.getByRole("group", { name: "Whose interviews?" });
  await expect(whose.getByRole("button", { name: "Picker" })).toHaveAttribute(
    "aria-pressed",
    "true"
  );
});

test("a face is named as an extended relative", async ({ page }) => {
  await signUp(page);
  const ray = await addPerson(page, "Ray Lindqvist");
  await makeExtended(page, [ray]);

  const review = await call(page, "GetFaceReview", {});
  const face = {
    id: 1,
    photoId: 1,
    familyId: review.families[0].familyId,
    personId: 0,
    status: 0,
    distance: 0,
    box: { left: 0.1, top: 0.1, right: 0.4, bottom: 0.4 },
    rejectedPersonIds: [],
  };
  const group = { familyId: face.familyId, faces: [face], suggestedPersonId: 0 };
  await page.route("**/rpc/GetFaceReview", route =>
    route.fulfill({ json: { ...review, enabled: true, groups: [group], unknownCount: 1 } })
  );
  const assigned: unknown[] = [];
  await page.route("**/rpc/AssignFaces", route => {
    assigned.push(route.request().postDataJSON());
    return route.fulfill({ json: { assigned: 1, skipped: 0, autoTagged: 0 } });
  });

  await page.goto("/faces");
  const who = page.getByRole("button", { name: /^Who is this\?/ });
  await who.click();
  await page.getByRole("button", { name: "More family" }).click();
  await page.getByRole("searchbox", { name: "Search by name" }).fill("ray");
  await page.getByRole("button", { name: "Ray Lindqvist" }).click();
  await expect(who).toBeFocused();
  await expect(who).toHaveText("Ray Lindqvist");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect.poll(() => assigned).toEqual([{ faceIds: [1], personId: ray }]);
});
