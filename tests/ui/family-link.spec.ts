import { test, expect, type Page } from "@playwright/test";
import { signupHeaders } from "./signup";

let pageErrors: string[] = [];
let clients = 0;

test.beforeEach(async ({ page }, testInfo) => {
  pageErrors = [];
  page.on("pageerror", error => pageErrors.push(error.message));
  clients++;
  await page.setExtraHTTPHeaders({
    "X-Forwarded-For": `10.${testInfo.workerIndex}.12.${clients}`,
  });
});

test.afterEach(() => {
  expect(pageErrors, "the page threw while the test ran").toEqual([]);
});

async function rpc(on: Page, proc: string, data: object) {
  const resp = await on.request.post(`/rpc/${proc}`, { data });
  expect(resp.ok(), `${proc}: ${await resp.text()}`).toBe(true);
  return resp.json();
}

async function signUp(on: Page, name: string) {
  const signup = await on.request.post("/api/signup", {
    headers: signupHeaders(),
    data: {
      name,
      email: `ui-link-${name.toLowerCase()}-${Date.now()}@family-portal.invalid`,
      password: "ui-portal-password",
      confirmPassword: "ui-portal-password",
      familyCode: "",
      initialPersonName: name,
      initialPersonGender: 1,
      initialPersonBirthdate: "1956-03-09",
    },
  });
  expect((await signup.json()).success, `signup for ${name}`).toBe(true);
}

for (const answer of ["Yes", "No"]) {
  test(`answering ${answer} to the Home question groups people shared later`, async ({
    browser,
    page,
  }, testInfo) => {
    await signUp(page, `Grandparent${answer}`);
    const elders = await rpc(page, "GetFamilyInfo", {});

    const parent = await browser.newContext({
      extraHTTPHeaders: { "X-Forwarded-For": `10.${testInfo.workerIndex}.13.${clients}` },
    });
    const parentsPage = await parent.newPage();
    await signUp(parentsPage, `Parent${answer}`);
    const offered = await rpc(parentsPage, "CreateFamilyLink", {
      inviteCode: elders.inviteCode,
      scopes: { people: true },
    });
    expect(offered.success, offered.error).toBe(true);

    await page.goto("/settings");
    const question = page.getByRole("group", { name: "Show people they share on your Home?" });
    await expect(question.getByRole("radio", { name: "Yes" })).toBeChecked();
    if (answer === "No") {
      await question.getByRole("radio", { name: "No" }).check();
      await expect(question.getByRole("radio", { name: "Yes" })).not.toBeChecked();
    }
    await page.getByRole("button", { name: "Accept", exact: true }).click();
    await expect(page.getByText("Connected", { exact: true })).toBeVisible();
    await expect(question).toHaveCount(0);

    const wren = await rpc(parentsPage, "AddPerson", {
      name: "Wren",
      gender: 1,
      birthdate: "2025-02-03",
      isPregnancy: false,
    });
    const shared = await rpc(parentsPage, "SharePersonWithFamily", {
      personId: wren.person.id,
      familyId: elders.id,
    });
    expect(shared.success, shared.error).toBe(true);
    await parent.close();

    await page.goto("/people");
    const group = answer === "Yes" ? "Immediate family" : "Extended family";
    await expect(
      page.getByRole("region", { name: group }).getByRole("link", { name: /Wren/ })
    ).toBeVisible();
  });
}
