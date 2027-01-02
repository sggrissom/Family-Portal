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
