import { request, type FullConfig } from "@playwright/test";
import { createAdmin } from "./admin";

export default async function globalSetup(config: FullConfig) {
  const context = await request.newContext({
    baseURL: config.projects[0].use.baseURL,
    ignoreHTTPSErrors: true,
  });
  await createAdmin(context);
  await context.dispose();
}
