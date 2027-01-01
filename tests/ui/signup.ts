import { test } from "@playwright/test";

let clients = 0;

// page.setExtraHTTPHeaders doesn't cover page.request. Give each API signup
// its own address on the shared test server, including after a worker restart.
export function signupHeaders() {
  clients++;
  return { "X-Forwarded-For": `10.${test.info().workerIndex}.15.${clients}` };
}
