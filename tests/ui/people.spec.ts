import { test, expect, type Page } from "@playwright/test";
import { signupHeaders } from "./signup";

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
      headers: signupHeaders(),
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
  const add = async (name: string, landsOn: RegExp) => {
    await page.getByLabel("Name", { exact: true }).fill(name);
    await page.getByLabel("Birthday").fill("1975-05-05");
    await page.getByRole("button", { name: "Add Family Member" }).click();
    await expect(page).toHaveURL(landsOn);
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
    await add("Aunt June", /\/people$/);
    await expect(extended).toContainText("Aunt June");
  });

  await test.step("immediate from Home, whatever the relation", async () => {
    await page.getByRole("link", { name: "Home", exact: true }).first().click();
    await page.getByRole("link", { name: "Add family member" }).click();
    await expect(choice.locator("option:checked")).toHaveText("Immediate family");
    await page.locator("#relation").selectOption({ label: "sister" });
    await expect(choice.locator("option:checked")).toHaveText("Immediate family");
    await add("Sister Ann", /\/dashboard$/);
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
    await add("Cousin Bea", /\/people$/);
    await expect(immediate.getByRole("link", { name: /Adding Parent|Sister Ann/ })).toHaveCount(2);
    await expect(extended.getByRole("link", { name: /Aunt June|Cousin Bea/ })).toHaveCount(2);
  });
});

test("someone is marked as having died, and the mark is changed and removed", async ({ page }) => {
  await page.goto("/create-account");
  await page.getByLabel("Full Name").fill("Mark Parent");
  await page.getByLabel("Email Address").fill(`ui-died-${Date.now()}@family-portal.invalid`);
  await page.getByLabel("Password", { exact: true }).fill("ui-portal-password");
  await page.getByLabel("Confirm Password").fill("ui-portal-password");
  await page.getByLabel("Birthday").fill("1988-02-01");
  await page.getByRole("button", { name: "Create Account" }).click();
  await expect(page).toHaveURL(/\/dashboard$/);

  const inexact = page.getByRole("button", { name: "I don't know the exact date" });
  const died = page.getByLabel("This person has died");
  const death = page.getByRole("group", { name: "Date of death" });
  const header = page.locator(".profile-header");
  const openPeople = async () => {
    await page.getByRole("link", { name: "Explore", exact: true }).first().click();
    await page
      .getByRole("navigation", { name: "Explore" })
      .getByRole("link", { name: "People" })
      .click();
  };
  const gran = group(page, "Extended family").getByRole("link", { name: /Gran/ });
  const edit = () => page.locator('a[href^="/edit-person/"]').first().click();
  const save = async () => {
    await page.getByRole("button", { name: "Save Changes" }).click();
    await expect(page).toHaveURL(/\/profile\/\d+$/);
  };

  await test.step("the add form asks only about someone who could be an adult", async () => {
    await openPeople();
    await group(page, "Extended family").getByRole("link", { name: "Add person" }).click();
    await page.getByLabel("Name", { exact: true }).fill("Gran");
    await expect(died).toHaveCount(0);
    await inexact.click();
    await page.getByLabel("Year", { exact: true }).fill("1931");
    await died.check();
    await page.getByRole("button", { name: "Add Family Member" }).click();
    await expect(page).toHaveURL(/\/people$/);
    await expect(gran).toContainText("Born 1931, has died");
  });

  await test.step("a date before the birth is refused, and a later one shows the years", async () => {
    await gran.click();
    await edit();
    await expect(died).toBeChecked();
    await death.getByLabel("How exactly you know it").selectOption({ label: "Year" });
    await death.getByLabel("Year", { exact: true }).fill("1930");
    await page.getByRole("button", { name: "Save Changes" }).click();
    await expect(page.getByText("The date of death can't be before the birth date")).toBeVisible();
    await death.getByLabel("Year", { exact: true }).fill("2004");
    await save();
    await expect(header).toContainText("1931–2004");
  });

  await test.step("the mark can be removed", async () => {
    await edit();
    await died.uncheck();
    await save();
    await expect(header).toContainText("Born 1931");
    await expect(header).not.toContainText("died");
  });
});

test("a relative is added and edited without an exact birth date", async ({ page }) => {
  await page.goto("/create-account");
  await page.getByLabel("Full Name").fill("Birth Parent");
  await page.getByLabel("Email Address").fill(`ui-birth-${Date.now()}@family-portal.invalid`);
  await page.getByLabel("Password", { exact: true }).fill("ui-portal-password");
  await page.getByLabel("Confirm Password").fill("ui-portal-password");
  await page.getByLabel("Birthday").fill("1988-02-01");
  await page.getByRole("button", { name: "Create Account" }).click();
  await expect(page).toHaveURL(/\/dashboard$/);

  const inexact = page.getByRole("button", { name: "I don't know the exact date" });
  const known = page.getByLabel("How exactly you know it");
  const gran = group(page, "Extended family").getByRole("link", { name: /Gran/ });
  const header = page.locator(".profile-header");

  await test.step("add someone born around a year", async () => {
    await page.getByRole("link", { name: "Explore", exact: true }).first().click();
    await page
      .getByRole("navigation", { name: "Explore" })
      .getByRole("link", { name: "People" })
      .click();
    await group(page, "Extended family").getByRole("link", { name: "Add person" }).click();
    await page.getByLabel("Name", { exact: true }).fill("Gran");
    await expect(page.getByLabel("Birthday")).toHaveAttribute("type", "date");
    await inexact.click();
    await known.selectOption({ label: "Around a year" });
    await page.getByLabel("Year", { exact: true }).fill("1950");
    await page.getByRole("button", { name: "Add Family Member" }).click();
    await expect(page).toHaveURL(/\/people$/);
    await expect(gran).toContainText("Born 1950");
  });

  await test.step("the profile says what was said, and edit opens on it", async () => {
    await gran.click();
    await expect(header).toContainText("Born 1950");
    await page.locator('a[href^="/edit-person/"]').first().click();
    await expect(known.locator("option:checked")).toHaveText("Around a year");
    await expect(page.getByLabel("Year", { exact: true })).toHaveValue("1950");
  });

  await test.step("a month and year reads as an age", async () => {
    await known.selectOption({ label: "Month and year" });
    await page.getByLabel("Month", { exact: true }).selectOption({ label: "May" });
    await page.getByRole("button", { name: "Save Changes" }).click();
    await expect(header).toContainText(/\d+ years · born May 1950/);
  });

  await test.step("unknown shows nothing", async () => {
    await page.locator('a[href^="/edit-person/"]').first().click();
    await known.selectOption({ label: "Unknown" });
    await page.getByRole("button", { name: "Save Changes" }).click();
    await expect(page).toHaveURL(/\/profile\/\d+$/);
    await expect(header).toContainText("Gran");
    await expect(header).not.toContainText(/born|years|0001/i);
  });
});

test("Home shows immediate people and leads to the rest", async ({ browser, page }) => {
  const signUp = async (on: Page, name: string, familyCode = "") => {
    const signup = await on.request.post("/api/signup", {
      headers: signupHeaders(),
      data: {
        name,
        email: `ui-home-${name.toLowerCase()}-${Date.now()}@family-portal.invalid`,
        password: "ui-portal-password",
        confirmPassword: "ui-portal-password",
        familyCode,
        initialPersonName: familyCode ? "" : name,
        initialPersonGender: 1,
        initialPersonBirthdate: "1986-03-09",
      },
    });
    expect((await signup.json()).success, `signup for ${name}`).toBe(true);
  };
  const rpc = async (name: string, data: object) => {
    const resp = await page.request.post(`/rpc/${name}`, { data });
    expect(resp.ok(), await resp.text()).toBe(true);
    return resp.json();
  };

  await signUp(page, "Parent");
  const family = await rpc("GetFamilyInfo", {});
  const now = new Date();
  const monthDay = [now.getMonth() + 1, now.getDate()]
    .map(n => String(n).padStart(2, "0"))
    .join("-");
  await rpc("AddPerson", {
    name: "June",
    gender: 2,
    birthdate: `1972-${monthDay}`,
    isPregnancy: false,
  });
  const { people } = await rpc("ListPeople", {});
  const idOf = (name: string) => people.find((p: { name: string }) => p.name === name).id;

  await rpc("AddMilestone", {
    personId: idOf("June"),
    description: "Never trust a quiet toddler",
    category: "quote",
    recordTime: {
      version: 1,
      meaning: "occurrence",
      basis: "calendar",
      precision: "day",
      from: "2015-06-01",
    },
  });

  const strip = page.getByRole("navigation", { name: "Family" });
  const main = page.getByRole("main");
  await test.step("everyone is on Home to begin with", async () => {
    await page.goto("/dashboard");
    await expect(strip.getByRole("link", { name: /June/ })).toBeVisible();
    await expect(main).toContainText(/June turned/);
    await expect(main).toContainText("Never trust a quiet toddler");
  });

  await test.step("an extended person and their birthday leave Home", async () => {
    await rpc("SetPeopleExtended", { familyId: 0, personIds: [idOf("June")], extended: true });
    await page.reload();
    await expect(strip.getByRole("link", { name: /Parent/ })).toBeVisible();
    await expect(strip.getByRole("link").last()).toHaveText("More family");
    await expect(main).not.toContainText("June");
    await expect(main).not.toContainText("Never trust a quiet toddler");
    await strip.getByRole("link", { name: "More family" }).click();
    await expect(page).toHaveURL(/\/people$/);
    await expect(group(page, "Extended family")).toContainText("June");
  });

  await test.step("Explore still has what they said", async () => {
    await page.goto("/explore");
    await expect(main).toContainText("Never trust a quiet toddler");
  });

  await test.step("with nobody immediate, an admin is asked to choose", async () => {
    await rpc("SetPeopleExtended", { familyId: 0, personIds: [idOf("Parent")], extended: true });
    await page.goto("/dashboard");
    await expect(strip).toHaveCount(0);
    await main.getByRole("link", { name: /Choose who appears here/ }).click();
    await expect(page).toHaveURL(/\/people$/);
  });

  await test.step("someone who cannot choose gets the plain link", async () => {
    const other = await browser.newContext({
      extraHTTPHeaders: { "X-Forwarded-For": "10.0.10.2" },
    });
    const sitter = await other.newPage();
    await signUp(sitter, "Sitter", family.inviteCode);
    await sitter.goto("/dashboard");
    await expect(sitter.getByRole("main").getByRole("link", { name: "More family" })).toBeVisible();
    await expect(sitter.getByText("Choose who appears here")).toHaveCount(0);
    await other.close();
  });
});

test("a long household name stays clear of the photos on Home", async ({ page }) => {
  const signup = await page.request.post("/api/signup", {
    headers: signupHeaders(),
    data: {
      name: "Strip Parent",
      email: `ui-strip-${Date.now()}@family-portal.invalid`,
      password: "ui-portal-password",
      confirmPassword: "ui-portal-password",
      familyCode: "",
      initialPersonName: "Strip Parent",
      initialPersonGender: 1,
      initialPersonBirthdate: "1986-03-09",
    },
  });
  expect(await signup.json()).toMatchObject({ success: true });
  await page.request.post("/rpc/AddPerson", {
    data: { name: "Gran", gender: 2, birthdate: "1950-05-05", isPregnancy: false },
  });
  await page.route("**/rpc/GetDashboard", async route => {
    const response = await route.fetch();
    const home = await response.json();
    home.people.find((p: { name: string }) => p.name === "Gran").familyId = -1;
    home.families = [
      { id: home.people.find((p: { name: string }) => p.name !== "Gran").familyId, name: "Us" },
      { id: -1, name: "Whitfield Grandparents" },
    ];
    await route.fulfill({ response, json: home });
  });

  for (const width of [1100, 390]) {
    await page.setViewportSize({ width, height: 800 });
    await page.goto("/dashboard");
    const label = page.getByText("Whitfield Grandparents");
    await expect(label).toBeVisible();
    const gaps = await label.evaluate(element => {
      const text = document.createRange();
      text.selectNodeContents(element);
      const avatar = (beside: Element | null) =>
        beside!.querySelector(".family-strip-avatar")!.getBoundingClientRect();
      const { left, right } = text.getBoundingClientRect();
      return [
        left - avatar(element.previousElementSibling).right,
        avatar(element.nextElementSibling).left - right,
      ];
    });
    expect(Math.min(...gaps), `gaps at ${width}px: ${gaps}`).toBeGreaterThan(8);
  }
});

test("a former partner can be added, and changed to a partner and back", async ({ page }) => {
  const signup = await page.request.post("/api/signup", {
    headers: signupHeaders(),
    data: {
      name: "Former Parent",
      email: `ui-former-${Date.now()}@family-portal.invalid`,
      password: "ui-portal-password",
      confirmPassword: "ui-portal-password",
      familyCode: "",
      initialPersonName: "Former Parent",
      initialPersonGender: 1,
      initialPersonBirthdate: "1986-03-09",
    },
  });
  expect(await signup.json()).toMatchObject({ success: true });
  const listed = await (await page.request.post("/rpc/ListPeople", { data: {} })).json();
  const added = await page.request.post("/rpc/AddPerson", {
    data: {
      name: "Mia",
      gender: 1,
      birthdate: "2016-04-11",
      isPregnancy: false,
      stated: 1,
      anchorId: listed.people[0].id,
    },
  });
  expect(added.ok(), await added.text()).toBe(true);

  await test.step("add a child's other parent as a former husband", async () => {
    await page.goto("/dashboard");
    await page.getByRole("link", { name: "Add family member" }).click();
    await page.getByLabel("Name", { exact: true }).fill("Sam");
    await page.getByLabel("Birthday").fill("1984-05-05");
    await page.locator("#relation").selectOption({ label: "former husband" });
    await page.locator("#relationAnchor").selectOption({ label: "Former Parent" });
    await expect(page.getByRole("checkbox", { name: "Mia" })).toBeChecked();
    await page.getByRole("button", { name: "Add Family Member" }).click();
    await expect(page).toHaveURL(/\/dashboard$/);
  });

  await page
    .getByRole("navigation", { name: "Family" })
    .getByRole("link", { name: /^Sam/ })
    .click();
  await page.locator('a[href^="/edit-person/"]').click();
  const main = page.getByRole("main");
  await expect(main).toContainText("Sam's former wife");
  await expect(main).toContainText("Sam's daughter");

  await page.getByRole("button", { name: "Change to partner" }).click();
  await expect(main).toContainText("Sam's wife");
  await page.getByRole("button", { name: "Change to former partner" }).click();
  await expect(main).toContainText("Sam's former wife");
  await expect(main).toContainText("Sam's daughter");
  await expect(page.getByRole("button", { name: "Change to partner" })).toHaveCount(1);
});

test("records of someone born around a year say about how old they were", async ({ page }) => {
  const rpc = async (name: string, data: object) => {
    const resp = await page.request.post(`/rpc/${name}`, { data });
    expect(resp.ok(), await resp.text()).toBe(true);
    return resp.json();
  };
  const signup = await page.request.post("/api/signup", {
    headers: signupHeaders(),
    data: {
      name: "Ages Parent",
      email: `ui-ages-${Date.now()}@family-portal.invalid`,
      password: "ui-portal-password",
      confirmPassword: "ui-portal-password",
      familyCode: "",
      initialPersonName: "Ages Parent",
      initialPersonGender: 1,
      initialPersonBirthdate: "1986-03-09",
    },
  });
  expect(await signup.json()).toMatchObject({ success: true });
  const { person } = await rpc("AddPerson", {
    name: "Gran",
    gender: 1,
    statedBirth: { kind: "around", value: "1950" },
    isPregnancy: false,
  });
  const { milestone } = await rpc("AddMilestone", {
    personId: person.id,
    description: "Moved to the farm",
    category: "other",
    recordTime: {
      version: 1,
      meaning: "occurrence",
      basis: "calendar",
      precision: "day",
      from: "1957-07-04",
    },
  });
  const main = page.getByRole("main");

  await test.step("a moment on a day", async () => {
    await page.goto("/dashboard");
    await page.goto(`/profile/${person.id}`);
    await expect(main).toContainText("Moved to the farm");
    await expect(main).not.toContainText("Before birth");
    await page.goto(`/milestone/${milestone.id}`);
    await expect(main).toContainText("at about 7");
  });

  await test.step("a moment by age previews the whole span", async () => {
    await main.getByRole("link", { name: "Edit" }).click();
    await page.getByLabel("When", { exact: true }).selectOption({ label: "By age…" });
    await page.getByLabel("Age in years").fill("8");
    await page.getByLabel("Happened sometime then").check();
    await expect(main).toContainText(
      "An estimate, based on birth around 1950: January 1, 1958 – December 30, 1959"
    );
    await page.getByRole("button", { name: /^Save/ }).click();
    await expect(page).not.toHaveURL(/edit-milestone/);
    const saved = await rpc("GetMilestone", { id: milestone.id });
    expect(saved.milestone.recordTime).toMatchObject({
      start: "1958-01-01",
      end: "1959-12-31",
      rangeEstimated: true,
    });
  });

  await test.step("a measurement by age asks for a full birthday", async () => {
    await page.goto(`/add-growth/${person.id}`);
    await page.getByLabel("When", { exact: true }).selectOption({ label: "By age…" });
    await expect(main).toContainText("Add a full birthday to date this by age");
  });
});
