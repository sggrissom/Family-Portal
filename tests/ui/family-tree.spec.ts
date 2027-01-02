import { test, expect, type Browser, type Page } from "@playwright/test";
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

async function signUp(page: Page, name: string) {
  const signup = await page.request.post("/api/signup", {
    headers: signupHeaders(),
    data: {
      name,
      email: `ui-tree-${name.toLowerCase()}-${Date.now()}@family-portal.invalid`,
      password: "ui-portal-password",
      confirmPassword: "ui-portal-password",
      familyCode: "",
      initialPersonName: name,
      initialPersonGender: 1,
      initialPersonBirthdate: "1986-03-09",
    },
  });
  expect(await signup.json()).toMatchObject({ success: true });
}

// Nora with her mother June, whose birth date is unknown, sister Wren, former husband Sam and daughter Mia.
async function signUpWithFamily(page: Page) {
  await signUp(page, "Nora");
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

const section = (page: Page, name: string) => page.getByRole("region", { name, exact: true });

async function personId(page: Page, name: string): Promise<number> {
  const { people } = await rpc(page, "ListPeople", {});
  return people.find((p: { name: string }) => p.name === name).id;
}

test("add relatives from the tree and come back to it", async ({ page }) => {
  await signUpWithFamily(page);
  const wren = await personId(page, "Wren");
  await page.goto("/dashboard");
  await page.goto(`/tree/${wren}`);

  for (const [relation, name, group] of [
    ["partner", "Theo", "Partners and former partners"],
    ["child", "Ada", "Children"],
    ["parent", "Hugh", "Parents"],
    ["sibling", "Cleo", "Siblings"],
  ]) {
    await test.step(`add a ${relation}`, async () => {
      await page.getByRole("link", { name: `Add ${relation}` }).click();
      await expect(page.locator("#relation option:checked")).toHaveText(relation);
      await expect(page.locator("#relationAnchor option:checked")).toHaveText("Wren");
      await page.getByLabel("Name").fill(name);
      await page.locator("#birthdate").fill("2001-02-03");
      await page.getByRole("button", { name: "Add Family Member" }).click();
      await expect(page).toHaveURL(new RegExp(`/tree/${wren}$`));
      await expect(list(page, group).getByRole("link", { name: new RegExp(name) })).toBeVisible();
    });
  }

  await test.step("cancelling comes back too", async () => {
    await page.getByRole("link", { name: "Add child" }).click();
    await page.getByRole("link", { name: "Cancel" }).click();
    await expect(centered(page)).toContainText("Wren");
  });
});

test("link someone who is not connected yet", async ({ page }) => {
  await signUpWithFamily(page);
  await rpc(page, "AddPerson", {
    name: "Ivo",
    gender: 0,
    birthdate: "2013-01-01",
    isPregnancy: false,
  });
  await rpc(page, "AddPerson", {
    name: "Una",
    gender: 1,
    birthdate: "2014-01-01",
    isPregnancy: false,
  });
  const una = await personId(page, "Una");
  await page.goto("/dashboard");
  await page.goto(`/tree/${una}`);
  await page.getByRole("link", { name: "Link to someone already here" }).click();
  await page.locator("#relationKind").selectOption({ label: "sister" });
  await page.locator("#relationAnchor").selectOption({ label: "Wren" });
  await page.getByRole("button", { name: "Add relationship" }).click();
  await expect(page).toHaveURL(new RegExp(`/tree/${una}$`));
  await expect(list(page, "Siblings").getByRole("link", { name: /Wren/ })).toBeVisible();

  const mia = await personId(page, "Mia");
  await page.goto(`/tree/${mia}`);

  const unlinked = section(page, "Not connected yet");
  await expect(unlinked.getByRole("listitem")).toHaveText([/Ivo/]);
  await unlinked.getByRole("link", { name: "Link Ivo to Mia" }).click();
  await expect(page.locator("#relationAnchor option:checked")).toHaveText("Mia");
  await expect(page.locator("#relationKind")).toBeFocused();
  await page.locator("#relationKind").selectOption({ label: "brother" });
  await page.getByRole("button", { name: "Add relationship" }).click();

  await expect(page).toHaveURL(new RegExp(`/tree/${mia}$`));
  await expect(list(page, "Siblings").getByRole("link")).toHaveText([/Ivo.*brother/]);
  await expect(unlinked).toHaveCount(0);
});

// Nora shares herself and Mia with Grace's household, which has Nora's sister
// Opal but shares only Opal's son Theo back.
async function shareCousinWithoutAunt(browser: Browser, page: Page) {
  await signUpWithFamily(page);
  const context = await browser.newContext({ ignoreHTTPSErrors: true });
  const graces = await context.newPage();
  await signUp(graces, "Grace");

  const nora = await personId(page, "Nora");
  const mia = await personId(page, "Mia");
  const noras = await rpc(page, "GetFamilyInfo", {});
  const gracesFamily = await rpc(graces, "GetFamilyInfo", {});
  for (const [from, to, family] of [
    [page, graces, gracesFamily],
    [graces, page, noras],
  ] as const) {
    const offered = await rpc(from, "CreateFamilyLink", {
      inviteCode: family.inviteCode,
      scopes: { people: true },
    });
    expect(offered.success, offered.error).toBe(true);
    const accepted = await rpc(to, "AcceptFamilyLink", { id: offered.link.id });
    expect(accepted.success, accepted.error).toBe(true);
  }
  for (const personId of [nora, mia]) {
    await rpc(page, "SharePersonWithFamily", { personId, familyId: gracesFamily.id });
  }
  const added = await rpc(graces, "AddPerson", {
    name: "Opal Zephyrine",
    gender: 1,
    birthdate: "1988-07-07",
    isPregnancy: false,
    stated: SIBLING,
    anchorId: nora,
  });
  const opal = added.person.id;
  const theo = await rpc(graces, "AddPerson", {
    name: "Theo",
    gender: 0,
    birthdate: "2018-01-01",
    isPregnancy: false,
    stated: CHILD,
    anchorId: opal,
  });
  await rpc(graces, "SharePersonWithFamily", { personId: theo.person.id, familyId: noras.id });
  await context.close();
  return { mia, opal };
}

test("a cousin shared without his mother is also related, and she is never named", async ({
  browser,
  page,
}) => {
  const { mia, opal } = await shareCousinWithoutAunt(browser, page);
  const answers: Promise<string>[] = [];
  page.on("response", resp => {
    if (resp.url().includes("/rpc/")) answers.push(resp.text());
  });
  await page.goto("/dashboard");
  await page.goto(`/tree/${mia}`);

  const related = section(page, "Also related");
  await expect(related.getByRole("link")).toHaveText([/Theo.*cousin/]);
  await expect(section(page, "Not connected yet")).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Add parent" })).toBeVisible();

  await test.step("he belongs to another household, so nobody here can add to his family", async () => {
    await related.getByRole("link", { name: /Theo/ }).click();
    await expect(centered(page)).toContainText("Theo");
    await expect(related.getByRole("link", { name: /Nora/ })).toContainText("aunt");
    await expect(page.getByRole("link", { name: /^Add / })).toHaveCount(0);
    await expect(page.getByText("Nobody is linked to Theo yet.")).toHaveCount(0);
  });

  expect(answers.length).toBeGreaterThan(0);
  for (const body of await Promise.all(answers)) {
    expect(body).not.toContain("Zephyrine");
    expect(body).not.toMatch(new RegExp(`"(personId|fromId|toId)":${opal}\\b`));
  }
});
