import { test, expect, type Page } from "@playwright/test";

let pageErrors: string[] = [];
let clients = 0;

test.beforeEach(async ({ page }, testInfo) => {
  pageErrors = [];
  page.on("pageerror", error => pageErrors.push(error.message));
  clients++;
  await page.setExtraHTTPHeaders({
    "X-Forwarded-For": `10.${testInfo.workerIndex}.9.${clients}`,
  });
});

test.afterEach(() => {
  expect(pageErrors, "the page threw while the test ran").toEqual([]);
});

const group = (page: Page, name: string) => page.getByRole("region", { name });

test("an admin moves relatives to extended family, one and then several", async ({ page }) => {
  await test.step("sign up and add relatives", async () => {
    await page.goto("/create-account");
    await page.getByLabel("Full Name").fill("People Parent");
    await page.getByLabel("Email Address").fill(`ui-people-${Date.now()}@family-portal.invalid`);
    await page.getByLabel("Password", { exact: true }).fill("ui-portal-password");
    await page.getByLabel("Confirm Password").fill("ui-portal-password");
    await page.getByLabel("Birthday").fill("1988-02-01");
    await page.getByRole("button", { name: "Create Account" }).click();
    await expect(page).toHaveURL(/\/dashboard$/);

    for (const name of ["Aunt June", "Uncle Ray", "Cousin Bea"]) {
      const added = await page.request.post("/rpc/AddPerson", {
        data: { name, gender: 2, birthdate: "1975-05-05", isPregnancy: false },
      });
      expect(added.ok(), await added.text()).toBe(true);
    }
  });

  const immediate = group(page, "Immediate family");
  const extended = group(page, "Extended family");

  await test.step("everyone starts as immediate", async () => {
    await page.getByRole("link", { name: "Explore", exact: true }).first().click();
    await page
      .getByRole("navigation", { name: "Explore" })
      .getByRole("link", { name: "People" })
      .click();
    await expect(page).toHaveURL(/\/people$/);
    await expect(immediate.getByRole("link")).toHaveCount(4);
    await expect(extended).toContainText("Nobody is in extended family.");
  });

  await test.step("move one", async () => {
    await page.getByRole("button", { name: "Move people" }).click();
    await immediate.getByRole("checkbox", { name: /Aunt June/ }).check();
    await page.getByRole("button", { name: "Move to extended" }).click();
    await expect(extended.getByRole("checkbox")).toHaveCount(1);
    await expect(extended).toContainText("Aunt June");
  });

  await test.step("move the rest at once, then one back", async () => {
    await page.getByRole("button", { name: "Select all: Immediate family" }).click();
    await page.getByRole("button", { name: "Move to extended" }).click();
    await expect(extended.getByRole("checkbox")).toHaveCount(4);
    await expect(immediate).toContainText("Nobody is in immediate family.");

    await extended.getByRole("checkbox", { name: /People Parent/ }).check();
    await page.getByRole("button", { name: "Move to immediate" }).click();
    await expect(immediate.getByRole("checkbox")).toHaveCount(1);
  });

  await test.step("the choice is kept, and each person links to their profile", async () => {
    await page.getByRole("button", { name: "Done" }).click();
    await page.reload();
    await expect(immediate.getByRole("link")).toHaveCount(1);
    await expect(extended.getByRole("listitem")).toHaveCount(3);
    await extended.getByRole("link", { name: /Uncle Ray/ }).click();
    await expect(page).toHaveURL(/\/profile\/\d+$/);
    await expect(page.getByRole("heading", { name: "Uncle Ray", level: 1 })).toBeVisible();
  });
});

test("an admin of two households sets each one's choice", async ({ browser, page }) => {
  const signUp = async (on: Page, name: string) => {
    const signup = await on.request.post("/api/signup", {
      data: {
        name,
        email: `ui-people-${name.toLowerCase()}-${Date.now()}@family-portal.invalid`,
        password: "ui-portal-password",
        confirmPassword: "ui-portal-password",
        familyCode: "",
        initialPersonName: name,
        initialPersonGender: 1,
        initialPersonBirthdate: "1986-03-09",
      },
    });
    expect((await signup.json()).success, `signup for ${name}`).toBe(true);
  };

  const brother = await browser.newContext({
    extraHTTPHeaders: { "X-Forwarded-For": "10.0.10.1" },
  });
  const brothersPage = await brother.newPage();
  await signUp(brothersPage, "Brother");
  const family = await (await brothersPage.request.post("/rpc/GetFamilyInfo", { data: {} })).json();
  await brother.close();

  await signUp(page, "Daughter");
  const joined = await page.request.post("/rpc/JoinFamily", {
    data: { inviteCode: family.inviteCode },
  });
  expect((await joined.json()).success, "joining the second household").toBe(true);

  await page.goto("/people");
  const immediate = group(page, "Immediate family");
  const extended = group(page, "Extended family");
  await expect(immediate.getByRole("link")).toHaveCount(2);

  await page.getByRole("button", { name: "Move people" }).click();
  await expect(immediate.getByRole("checkbox")).toHaveCount(1);
  await expect(immediate).toContainText("Daughter");

  await page.getByLabel("Household").selectOption(String(family.id));
  await expect(immediate).toContainText("Brother");
  await immediate.getByRole("checkbox", { name: /Brother/ }).check();
  await page.getByRole("button", { name: "Move to extended" }).click();
  await expect(extended.getByRole("checkbox", { name: /Brother/ })).toBeVisible();

  await page.getByRole("button", { name: "Done" }).click();
  await expect(immediate.getByRole("link", { name: /Daughter/ })).toBeVisible();
  await expect(extended.getByRole("link", { name: /Brother/ })).toBeVisible();
});

test("the add form starts from where it was opened", async ({ page }) => {
  const choice = page.getByLabel("Family group");
  const add = async (name: string) => {
    await page.getByLabel("Name", { exact: true }).fill(name);
    await page.getByLabel("Birthday").fill("1975-05-05");
    await page.getByRole("button", { name: "Add Family Member" }).click();
    await expect(page).toHaveURL(/\/dashboard$/);
  };
  const openPeople = async () => {
    await page.getByRole("link", { name: "Explore", exact: true }).first().click();
    await page
      .getByRole("navigation", { name: "Explore" })
      .getByRole("link", { name: "People" })
      .click();
    await expect(page).toHaveURL(/\/people$/);
  };
  const immediate = group(page, "Immediate family");
  const extended = group(page, "Extended family");

  await page.goto("/create-account");
  await page.getByLabel("Full Name").fill("Adding Parent");
  await page.getByLabel("Email Address").fill(`ui-adding-${Date.now()}@family-portal.invalid`);
  await page.getByLabel("Password", { exact: true }).fill("ui-portal-password");
  await page.getByLabel("Confirm Password").fill("ui-portal-password");
  await page.getByLabel("Birthday").fill("1988-02-01");
  await page.getByRole("button", { name: "Create Account" }).click();
  await expect(page).toHaveURL(/\/dashboard$/);

  await test.step("extended from the extended section, whatever the relation", async () => {
    await openPeople();
    await extended.getByRole("link", { name: "Add person" }).click();
    await expect(choice.locator("option:checked")).toHaveText("Extended family");
    await page.locator("#relation").selectOption({ label: "daughter" });
    await expect(choice.locator("option:checked")).toHaveText("Extended family");
    await add("Aunt June");
  });

  await test.step("immediate from Home, whatever the relation", async () => {
    await page.getByRole("link", { name: "Add family member" }).click();
    await expect(choice.locator("option:checked")).toHaveText("Immediate family");
    await page.locator("#relation").selectOption({ label: "sister" });
    await expect(choice.locator("option:checked")).toHaveText("Immediate family");
    await add("Sister Ann");
  });

  await test.step("leaving the form doesn't carry the choice to the next one", async () => {
    await openPeople();
    await extended.getByRole("link", { name: "Add person" }).click();
    await expect(choice.locator("option:checked")).toHaveText("Extended family");
    await page.getByRole("link", { name: "Cancel" }).click();
    await page.getByRole("link", { name: "Add family member" }).click();
    await expect(choice.locator("option:checked")).toHaveText("Immediate family");
  });

  await test.step("the choice can be changed while adding", async () => {
    await choice.selectOption({ label: "Extended family" });
    await add("Cousin Bea");
    await openPeople();
    await expect(immediate.getByRole("link", { name: /Adding Parent|Sister Ann/ })).toHaveCount(2);
    await expect(extended.getByRole("link", { name: /Aunt June|Cousin Bea/ })).toHaveCount(2);
  });
});
