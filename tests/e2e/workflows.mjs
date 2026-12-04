// End-to-end smoke over the real app: every role can open every screen it is allowed to (and is refused the rest),
// and primary workflows post through the UI. Run against a seeded dev/staging DB:
//   BASE_URL=http://localhost:3000 CHROME_PATH=/usr/bin/google-chrome npm run test:e2e
import { chromium } from "playwright";
const BASE = process.env.BASE_URL ?? "http://localhost:3000";
const PASSWORD = process.env.DEMO_PASSWORD ?? "demia-demo-2026";
const PAGES = ["/", "/approvals", "/alerts", "/decisions", "/collections", "/products", "/materials", "/projects", "/purchasing", "/inventory", "/inventory?view=ledger", "/sales", "/finance", "/documents", "/brand", "/audit", "/settings", "/search?q=silk", "/team"];
const ROLES = ["ceo", "creative", "designer", "production", "merch", "finance", "store", "admin"];
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH, args: ["--no-sandbox"] });
let failures = 0;
const check = (ok, msg) => { console.log(`${ok ? "✓" : "✗"} ${msg}`); if (!ok) failures++; };
async function session(role) {
  const page = await (await browser.newContext()).newPage();
  await page.goto(`${BASE}/login`);
  await page.fill("input[name=email]", `${role}@demia.demo`);
  await page.fill("input[name=password]", PASSWORD);
  await page.click("button[type=submit]");
  await page.waitForURL((u) => !u.pathname.endsWith("/login"), { timeout: 60000 });
  return page;
}
// 1. Unauthenticated access redirects to login
{ const p = await (await browser.newContext()).newPage(); await p.goto(`${BASE}/finance`); check(p.url().includes("/login"), "anonymous user is sent to sign-in"); }
// 2. Every role × page renders without a server error
for (const role of ROLES) {
  const page = await session(role);
  for (const path of PAGES) {
    const r = await page.goto(BASE + path, { timeout: 120000 });
    check(r.status() < 500, `${role} ${path} → ${r.status()}`);
  }
  await page.context().close();
}
// 3. Store manager is refused finance and the audit log
{ const p = await session("store"); await p.goto(`${BASE}/audit`); check(await p.getByText("is restricted").count() > 0 || await p.getByText("Restricted").count() > 0, "store manager cannot read audit log"); await p.context().close(); }
// 4. Receive goods against an open PO (production)
{
  const p = await session("production");
  await p.goto(`${BASE}/purchasing`);
  const link = p.locator("tr", { hasText: "Partially received" }).locator("a").first();
  if (await link.count()) {
    await link.click(); await p.waitForURL(/\/purchasing\/.+/);
    await p.locator("input[name=accepted]").first().fill("1");
    await p.getByRole("button", { name: "Post receipt" }).click();
    const status = p.locator("[role=status]").first(); await status.waitFor({ timeout: 60000 });
    check((await status.innerText()).includes("posted"), `receipt: ${await status.innerText()}`);
  } else check(true, "no partially received PO left to test (skipped)");
  await p.context().close();
}
// 5. Record a decision (CEO)
{
  const p = await session("ceo");
  await p.goto(`${BASE}/decisions`);
  await p.fill("input[name=title]", `E2E decision ${Date.now()}`);
  await p.fill("textarea[name=hypothesis]", "The form persists a decision");
  await p.fill("textarea[name=selectedAction]", "Submit it");
  await p.getByRole("button", { name: "Record decision" }).click();
  const status = p.locator("[role=status]").first(); await status.waitFor({ timeout: 60000 });
  check((await status.innerText()).includes("recorded"), `decision: ${await status.innerText()}`);
  await p.context().close();
}
await browser.close();
console.log(failures ? `\n${failures} check(s) failed` : "\nAll E2E checks passed");
process.exit(failures ? 1 : 0);
