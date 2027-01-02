import { test, expect, type Page } from "@playwright/test";
import { signupHeaders } from "./signup";

let pageErrors: string[] = [];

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

test("someone without a full birthday is left out with a note until it is added", async ({
  page,
}) => {
  const signup = await page.request.post("/api/signup", {
    headers: signupHeaders(),
    data: {
      name: "Note Parent",
      email: `ui-note-${Date.now()}@family-portal.invalid`,
      password: "ui-portal-password",
      confirmPassword: "ui-portal-password",
      familyCode: "",
      initialPersonName: "Note Parent",
      initialPersonGender: 1,
      initialPersonBirthdate: "1986-03-09",
    },
  });
  expect(await signup.json()).toMatchObject({ success: true });
  await call(page, "AddPerson", {
    name: "Gran",
    gender: 1,
    birthdate: "",
    statedBirth: { kind: "year", value: "1950" },
    isPregnancy: false,
  });
  const { people } = await call(page, "ListPeople", {});
  const gran: number = people.find((p: { name: string }) => p.name === "Gran").id;
  const { growthData } = await call(page, "AddGrowthData", {
    personId: gran,
    measurementType: "height",
    value: 160,
    unit: "cm",
    recordTime: {
      version: 1,
      meaning: "occurrence",
      basis: "calendar",
      precision: "day",
      from: "2020-06-01",
    },
  });

  await page.goto("/dashboard");
  await expect(page.getByRole("heading", { name: /Welcome/ })).toBeVisible();

  const note = page.locator(".full-birthday-note");
  const places = [
    "/growth",
    "/same-age",
    "/new-book?preset=first-year",
    "/interview-questions",
    `/profile/${gran}?tab=growth`,
    `/view-growth/${growthData.id}`,
  ];
  for (const path of places) {
    await test.step(`the note on ${path}`, async () => {
      await page.goto(path);
      await expect(note).toHaveText("This goes by exact age. Add a full birthday for Gran.");
      await expect(note.getByRole("link", { name: "Gran" })).toHaveAttribute(
        "href",
        `/edit-person/${gran}`
      );
    });
  }

  await test.step("her measurements stay listed on her profile, without a percentile", async () => {
    await page.goto(`/profile/${gran}?tab=growth`);
    const measurements = page.locator(".profile-measurements li");
    await expect(measurements).toHaveCount(1);
    await expect(measurements).toContainText("160 cm");
    await expect(measurements).not.toContainText("%");
  });

  await test.step("the link leads to giving the full date", async () => {
    await note.getByRole("link", { name: "Gran" }).click();
    await page.getByLabel("How exactly you know it").selectOption({ label: "Full date" });
    await page.getByLabel("Birthdate").fill("1950-05-04");
    await page.getByRole("button", { name: "Save Changes" }).click();
    await expect(page).toHaveURL(/\/profile\/\d+$/);
  });

  for (const path of places) {
    await test.step(`no note on ${path}`, async () => {
      await page.goto(path);
      await expect(page.locator("main")).toContainText(/\S/);
      await page.waitForLoadState("networkidle");
      await expect(note).toHaveCount(0);
    });
  }
});

test("a yearbook takes someone whose birth year is all that's known, and a year of age doesn't", async ({
  page,
}) => {
  const signup = await page.request.post("/api/signup", {
    headers: signupHeaders(),
    data: {
      name: "Book Parent",
      email: `ui-book-${Date.now()}@family-portal.invalid`,
      password: "ui-portal-password",
      confirmPassword: "ui-portal-password",
      familyCode: "",
      initialPersonName: "Book Parent",
      initialPersonGender: 1,
      initialPersonBirthdate: "1986-03-09",
    },
  });
  expect(await signup.json()).toMatchObject({ success: true });
  await call(page, "AddPerson", {
    name: "Gran",
    gender: 1,
    birthdate: "",
    statedBirth: { kind: "year", value: "1950" },
    isPregnancy: false,
  });
  const { people } = await call(page, "ListPeople", {});
  const gran: number = people.find((p: { name: string }) => p.name === "Gran").id;
  await call(page, "AddMilestone", {
    personId: gran,
    description: "Learned to juggle",
    category: "first",
    recordTime: {
      version: 1,
      meaning: "occurrence",
      basis: "calendar",
      precision: "day",
      from: "2020-06-01",
    },
  });

  await page.goto("/dashboard");
  await expect(page.getByRole("heading", { name: /Welcome/ })).toBeVisible();
  const note = page.locator(".full-birthday-note");

  await test.step("a year of age asks for her birthday; a calendar year doesn't", async () => {
    await page.goto("/new-book?preset=year");
    await page.getByRole("radio", { name: "Gran" }).check();
    await expect(note).toHaveCount(0);
    await page.getByRole("button", { name: "Year of age" }).click();
    await expect(note).toHaveText("This goes by exact age. Add a full birthday for Gran.");
    await expect(page.getByRole("radio", { name: "Gran" })).toHaveCount(0);
    await page.getByRole("button", { name: "Calendar year" }).click();
    await expect(page.getByRole("radio", { name: "Gran" })).toBeChecked();
  });

  await test.step("she is in the family yearbook from the start", async () => {
    await page.goto("/new-book?preset=family-year");
    await expect(page.getByRole("checkbox", { name: "Gran" })).toBeChecked();
    await expect(note).toHaveCount(0);
    await page.getByRole("combobox", { name: /^Year/ }).selectOption("2020");
    await page.getByRole("button", { name: "Make the draft" }).click();
    await expect(page).toHaveURL(/\/book\/\d+$/);
    const section = page.getByRole("region", { name: "Gran" });
    await expect(section.locator(".book-chapter-dates")).toHaveText("Born 1950");
    await expect(section.locator(".book-moment")).toContainText("Learned to juggle");
    await expect(section.locator(".book-when")).toContainText("about 70");
  });

  await test.step("the editor words her age the same way", async () => {
    await page.getByRole("link", { name: "Edit book" }).click();
    await expect(page.locator(".book-editor-item")).toContainText("about 70");
  });
});

test("a big household's yearbook starts with at most twelve immediate people", async ({ page }) => {
  const signup = await page.request.post("/api/signup", {
    headers: signupHeaders(),
    data: {
      name: "Big Parent",
      email: `ui-big-${Date.now()}@family-portal.invalid`,
      password: "ui-portal-password",
      confirmPassword: "ui-portal-password",
      familyCode: "",
      initialPersonName: "Big Parent",
      initialPersonGender: 1,
      initialPersonBirthdate: "1986-03-09",
    },
  });
  expect(await signup.json()).toMatchObject({ success: true });
  const add = (name: string, year: string, more: object = {}) =>
    call(page, "AddPerson", {
      name,
      gender: 1,
      birthdate: "",
      statedBirth: { kind: "year", value: year },
      isPregnancy: false,
      ...more,
    });
  for (let i = 0; i < 12; i++) await add(`Kid ${i + 1}`, "2001");
  await add("Cousin", "2001", { extended: true });
  await add("Grandpa", "1931", { died: true, statedDeath: { kind: "year", value: "2004" } });

  await page.goto("/dashboard");
  await expect(page.getByRole("heading", { name: /Welcome/ })).toBeVisible();
  await page.goto("/new-book?preset=family-year");
  const person = (name: string) => page.getByRole("checkbox", { name, exact: true });
  const year = page.getByRole("combobox", { name: /^Year/ });

  await test.step("twelve are ticked and a thirteenth can't be", async () => {
    await expect(page.getByText("A book can be about up to 12 people.")).toBeVisible();
    await expect(person("Kid 1")).toBeChecked();
    for (const name of ["Big Parent", "Cousin", "Grandpa"]) {
      await expect(person(name)).not.toBeChecked();
      await expect(person(name)).toBeDisabled();
    }
  });

  await test.step("unticking never ticks someone a choice had pushed out", async () => {
    await year.selectOption("2000");
    await person("Cousin").check();
    await year.selectOption("2020");
    await expect(page.getByRole("checkbox", { name: /^(Kid|Cousin)/, checked: true })).toHaveCount(
      12
    );
    await person("Kid 1").uncheck();
    await expect(page.getByRole("checkbox", { name: /^(Kid|Cousin)/, checked: true })).toHaveCount(
      11
    );
    await person("Big Parent").check();
    await expect(person("Big Parent")).toBeChecked();
    await page.goto("/new-book?preset=family-year");
    await expect(person("Kid 1")).toBeChecked();
  });

  await test.step("unticking one makes room, and the choice outlasts a change of year", async () => {
    await person("Kid 1").uncheck();
    await expect(person("Big Parent")).not.toBeChecked();
    await person("Cousin").check();
    await year.selectOption("2000");
    await expect(person("Kid 2")).not.toBeChecked();
    await expect(person("Big Parent")).toBeChecked();
    await expect(person("Grandpa")).toBeChecked();
    await expect(person("Cousin")).toBeChecked();
    await person("Cousin").uncheck();
    await year.selectOption("2020");
    await expect(person("Kid 1")).not.toBeChecked();
    await expect(person("Kid 2")).toBeChecked();
    await expect(person("Grandpa")).not.toBeChecked();
  });

  await test.step("the draft is accepted", async () => {
    await person("Cousin").check();
    await page.getByRole("button", { name: "Make the draft" }).click();
    await expect(page).toHaveURL(/\/book\/\d+$/);
  });
});
