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

const onDay = (from: string) => ({
  version: 1,
  meaning: "occurrence",
  basis: "calendar",
  precision: "day",
  from,
});

// A cousin, Cleo, who is extended, and a daughter, Ada, who is not. Cleo is
// added first, so only the choice can put Ada ahead of her.
async function familyWithACousin(page: Page) {
  clients++;
  const signup = await page.request.post("/api/signup", {
    headers: { "X-Forwarded-For": `10.${test.info().workerIndex}.14.${clients}` },
    data: {
      name: "Compare Parent",
      email: `ui-compare-${Date.now()}@family-portal.invalid`,
      password: "ui-portal-password",
      confirmPassword: "ui-portal-password",
      familyCode: "",
      initialPersonName: "Compare Parent",
      initialPersonGender: 1,
      initialPersonBirthdate: "1986-03-09",
    },
  });
  expect(await signup.json()).toMatchObject({ success: true });
  for (const [name, birthdate] of [
    ["Cleo", "2017-05-05"],
    ["Ada", "2018-05-05"],
  ]) {
    await call(page, "AddPerson", { name, gender: 2, birthdate, isPregnancy: false });
  }
  const { people } = await call(page, "ListPeople", {});
  const idOf = (name: string): number => people.find((p: { name: string }) => p.name === name).id;
  const cleo = idOf("Cleo");
  const ada = idOf("Ada");

  const moment = (personId: number, description: string, day: string) =>
    call(page, "AddMilestone", {
      personId,
      description,
      category: "first",
      recordTime: onDay(day),
    });
  await moment(ada, "Ada took a step", "2019-05-05");
  await moment(cleo, "Cleo took a step", "2018-05-05");
  await moment(cleo, "Cleo climbed the fence", "2019-05-05");
  for (const personId of [ada, cleo]) {
    await call(page, "AddGrowthData", {
      personId,
      measurementType: "height",
      value: 90,
      unit: "cm",
      recordTime: onDay("2020-06-01"),
    });
  }
  const { households } = await call(page, "ListHouseholdPeople", {});
  await call(page, "SetPeopleExtended", {
    familyId: households[0].familyId,
    personIds: [cleo],
    extended: true,
  });
  await page.goto("/dashboard");
  await expect(page.getByRole("heading", { name: /Welcome/ })).toBeVisible();
  return { ada, cleo };
}

test("Same Age starts with immediate people and adds the rest in one tap", async ({ page }) => {
  const { ada, cleo } = await familyWithACousin(page);
  const rows = page.locator(".same-age-row");
  const ages = page.getByRole("combobox", { name: "Choose an age" });
  const more = page.getByRole("button", { name: "More family" });

  await page.goto("/same-age?age=12m&view=details");
  await expect(page.getByRole("heading", { name: "Family at 1 year" })).toBeVisible();
  await expect(rows).toHaveText([/Ada took a step/]);
  await expect(ages.locator("option", { hasText: "1 year ·" })).toHaveText(
    "1 year · 1 with records"
  );
  await expect(ages.locator("option", { hasText: "2 years ·" })).toHaveText(
    "2 years · 1 with records"
  );

  await more.click();
  await expect(more).toHaveAttribute("aria-pressed", "true");
  await expect(rows).toHaveCount(2);
  await expect(rows.filter({ hasText: "Cleo took a step" })).toHaveCount(1);
  await expect(ages.locator("option", { hasText: "1 year ·" })).toHaveText(
    "1 year · 2 with records"
  );
  await expect(page).toHaveURL(/family=all/);

  await page.reload();
  await expect(rows).toHaveCount(2);
  await more.click();
  await expect(rows).toHaveText([/Ada took a step/]);
  await expect(page).not.toHaveURL(/family=all/);

  await page.goto(`/same-age?age=12m&from=${cleo}&view=details`);
  await expect(rows).toHaveCount(2);
  await expect(rows.first()).toContainText("Cleo took a step");
  await expect(more).toHaveCount(0);

  await page.goto(`/same-age?age=12m&from=${ada}&view=details`);
  await expect(rows).toHaveText([/Ada took a step/]);
});

test("the growth chart starts with immediate people and can add extended ones", async ({
  page,
}) => {
  await familyWithACousin(page);
  await page.goto("/growth");
  const people = page.getByRole("group", { name: "People", exact: true });
  const legend = page.locator(".age-chart-legend");
  const lines = page.locator(".age-chart-series");
  await expect(people.getByRole("button")).toHaveText([/Ada/]);
  await expect(lines).toHaveCount(1);

  await page.getByRole("button", { name: "More family" }).click();
  await page
    .getByRole("group", { name: "More family" })
    .getByRole("button", { name: "Cleo" })
    .click();
  await expect(legend).toContainText("Cleo");
  await expect(legend).toContainText("Ada");
});

test("History, Search and the photo library hide nobody and list immediate people first", async ({
  page,
}) => {
  const { cleo } = await familyWithACousin(page);
  const uploaded = await page.evaluate(async personId => {
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 64;
    canvas.getContext("2d")!.fillRect(0, 0, 32, 32);
    const photo = await new Promise<Blob | null>(done => canvas.toBlob(done, "image/png"));
    const form = new FormData();
    form.append("photo", photo!, "fence.png");
    form.append("personIds", JSON.stringify([personId]));
    return (await fetch("/api/upload-photo", { method: "POST", body: form })).status;
  }, cleo);
  expect(uploaded).toBe(200);

  await page.goto("/history");
  await expect(page.getByText("Cleo climbed the fence")).toBeVisible();
  await expect(
    page.getByRole("group", { name: "People", exact: true }).getByRole("button")
  ).toHaveText([/Compare/, /Ada/, /Cleo/]);

  await page.goto("/search");
  await expect(
    page.getByRole("group", { name: "Family", exact: true }).getByRole("button")
  ).toHaveText([/Compare/, /Ada/, /Cleo/]);
  await page.getByRole("searchbox", { name: "Search everything" }).fill("fence");
  await expect(page.locator(".search-results")).toContainText("Cleo climbed the");

  await page.goto("/photos");
  await expect(page.locator(".family-photos-page")).toContainText("1 photo");
  await page.getByRole("button", { name: "Filters" }).click();
  await expect(page.locator(".person-checkbox")).toHaveText(["Compare Parent", "Ada", "Cleo"]);
});
