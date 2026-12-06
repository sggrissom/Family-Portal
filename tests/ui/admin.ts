import { expect, type APIRequestContext } from "@playwright/test";

// The site admin is user 1, so global-setup.ts makes this account before any
// spec signs up.
const admin = { email: "ui-admin@family-portal.invalid", password: "ui-admin-password" };
const headers = { "X-Forwarded-For": "10.250.0.1" };

export async function createAdmin(request: APIRequestContext) {
  const resp = await request.post("/rpc/CreateAccount", {
    headers,
    data: {
      name: "UI Admin",
      email: admin.email,
      password: admin.password,
      confirmPassword: admin.password,
      familyCode: "",
      initialPersonName: "UI Admin",
      initialPersonGender: 0,
      initialPersonBirthdate: "1980-01-01",
    },
  });
  expect(resp.ok(), await resp.text()).toBe(true);
  const body = await resp.json();
  expect(body.auth?.id, "the admin account must be the first user").toBe(1);
}

/** Turns video on for the family of the account signed up with this email. */
export async function enableVideoFor(request: APIRequestContext, email: string) {
  const login = await request.post("/api/login", { headers, data: admin });
  expect(login.ok(), await login.text()).toBe(true);
  const auth = { ...headers, "x-auth-token": (await login.json()).token };

  const users = await request.post("/rpc/ListAllUsers", { headers: auth, data: {} });
  expect(users.ok(), await users.text()).toBe(true);
  const user = (await users.json()).users.find((u: { email: string }) => u.email === email);
  expect(user?.familyId, `no family for ${email}`).toBeGreaterThan(0);

  const enabled = await request.post("/rpc/SetFamilyVideoEnabled", {
    headers: auth,
    data: { familyId: user.familyId, enabled: true },
  });
  expect(enabled.ok(), await enabled.text()).toBe(true);
}
