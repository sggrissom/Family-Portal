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

const CHILD = 1;
const PARENT = 2;
const SIBLING = 3;
const FORMER_PARTNER = 5;

async function rpc(page: Page, name: string, data: object) {
  const resp = await page.request.post(`/rpc/${name}`, { data });
  expect(resp.ok(), await resp.text()).toBe(true);
  return resp.json();
}

// Nora with her mother June, whose birth date is unknown, sister Wren, former husband Sam and daughter Mia.
async function signUpWithFamily(page: Page) {
  const signup = await page.request.post("/api/signup", {
    headers: signupHeaders(),
    data: {
      name: "Nora",
      email: `ui-tree-${Date.now()}@family-portal.invalid`,
      password: "ui-portal-password",
      confirmPassword: "ui-portal-password",
      familyCode: "",
      initialPersonName: "Nora",
      initialPersonGender: 1,
      initialPersonBirthdate: "1986-03-09",
    },
  });
  expect(await signup.json()).toMatchObject({ success: true });
  const nora = (await rpc(page, "ListPeople", {})).people[0].id;
  const add = (name: string, gender: number, birthdate: string, stated: number, childIds = [0]) =>
    rpc(page, "AddPerson", {
      name,
      gender,
      birthdate,
      statedBirth: birthdate ? null : { kind: "unknown", value: "" },
      isPregnancy: false,
      stated,
      anchorId: nora,
      childIds: childIds.filter(Boolean),
    });
  await add("June", 1, "", PARENT);
  await add("Wren", 1, "1989-02-02", SIBLING);
  await add("Mia", 1, "2016-04-11", CHILD);
  const { people } = await rpc(page, "ListPeople", {});
  const mia = people.find((p: { name: string }) => p.name === "Mia").id;
  await add("Sam", 0, "1984-05-05", FORMER_PARTNER, [mia]);
}

const list = (page: Page, name: string) => page.getByRole("list", { name, exact: true });
const centered = (page: Page) => page.getByRole("main").getByRole("link", { name: /Open profile/ });

test("walk the tree from People, come Back, and open a profile", async ({ page }) => {
  await signUpWithFamily(page);
  await page.goto("/dashboard");
  await page.getByRole("link", { name: "Explore", exact: true }).first().click();
  await page
    .getByRole("navigation", { name: "Explore" })
    .getByRole("link", { name: "People" })
    .click();

  await test.step("it opens on the viewer, with their family around them", async () => {
    await page.getByRole("link", { name: "Family tree" }).click();
    await expect(page).toHaveURL(/\/tree\/\d+$/);
    await expect(centered(page)).toContainText("Nora");
    await expect(list(page, "Parents").getByRole("link")).toHaveText([/June\s*mother$/]);
    await expect(list(page, "Siblings").getByRole("link")).toHaveText([/Wren.*sister/]);
    await expect(list(page, "Partners and former partners").getByRole("link")).toHaveText([
      /Sam.*former husband/,
    ]);
    await expect(list(page, "Children").getByRole("link")).toHaveText([/Mia.*daughter/]);
  });
  const noras = page.url();

  await test.step("a relative becomes the center, with a grandmother above", async () => {
    await list(page, "Children").getByRole("link", { name: /Mia/ }).click();
    await expect(centered(page)).toContainText("Mia");
    await expect(centered(page)).not.toContainText("daughter");
    await expect(list(page, "Nora's parents").getByRole("link")).toHaveText([
      /June\s*grandmother$/,
    ]);
    await expect(page.getByText("Former partners", { exact: true })).toBeVisible();
    await expect(list(page, "Siblings")).toHaveCount(0);
  });
  const mias = page.url();

  await test.step("the keyboard carries on from the new center", async () => {
    await list(page, "Nora's parents").getByRole("link", { name: /June/ }).press("Enter");
    await expect(centered(page)).toContainText("June");
    await expect(centered(page)).toBeFocused();
    await page.keyboard.press("Tab");
    await expect(list(page, "Children").getByRole("link").first()).toBeFocused();
  });

  await test.step("Back retraces the steps", async () => {
    await page.goBack();
    await expect(page).toHaveURL(mias);
    await expect(centered(page)).toContainText("Mia");
    await page.goBack();
    await expect(page).toHaveURL(noras);
    await expect(centered(page)).toContainText("Nora");
  });

  await test.step("the centered person leads to their profile, and back to the tree", async () => {
    await centered(page).click();
    await expect(page).toHaveURL(/\/profile\/\d+$/);
    await expect(page.getByRole("heading", { name: "Nora", level: 1 })).toBeVisible();
    await page.getByRole("link", { name: "See in tree" }).click();
    await expect(page).toHaveURL(noras);
    await expect(centered(page)).toContainText("Nora");
  });
});

test("the tree fits a phone, and an unknown person is not found", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 });
  await signUpWithFamily(page);
  const { people } = await rpc(page, "ListPeople", {});
  const mia = people.find((p: { name: string }) => p.name === "Mia").id;

  await page.goto(`/tree/${mia}`);
  await expect(centered(page)).toContainText("Mia");
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth
  );
  expect(overflow).toBe(0);

  await page.goto("/tree/999999");
  await expect(page.getByRole("main")).toContainText(/not found/i);
});
