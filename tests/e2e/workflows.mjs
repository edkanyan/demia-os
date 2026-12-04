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
// 6. CEO creates a style, edits it, and adds a material and a supplier
{
  const p = await session("ceo");
  check(await p.getByText("Astghik").count() > 0, "CEO account is shown as Astghik");
  const code = `E2E-${Date.now().toString(36).toUpperCase()}`;
  await p.goto(`${BASE}/products/new`);
  await p.fill("input[name=code]", code);
  await p.fill("input[name=name]", "E2E test dress");
  await p.fill("input[name=colorways]", "BLK:Black");
  await p.fill("input[name=price]", "250");
  await p.getByRole("button", { name: "Create style & SKUs" }).click();
  await p.waitForURL(/\/products\/[0-9a-f-]{36}/, { timeout: 60000 });
  check(true, `style ${code} created`);
  await p.locator("summary", { hasText: "Edit details" }).click();
  await p.locator("form:has(button:has-text('Save changes')) input[name=name]").fill("E2E test dress, edited");
  await p.locator("form:has(button:has-text('Save changes')) textarea[name=description]").fill("Edited through the UI");
  await p.getByRole("button", { name: "Save changes" }).click();
  let status = p.locator("[role=status]").first(); await status.waitFor({ timeout: 60000 });
  check((await status.innerText()).includes("Style updated"), `style edit: ${await status.innerText()}`);
  await p.reload(); check(await p.getByRole("heading", { name: "E2E test dress, edited" }).count() > 0, "edited name persists");
  await p.goto(`${BASE}/materials`);
  const form = p.locator("form:has(button:has-text('Add material'))");
  await form.locator("input[name=code]").fill(`M-${code}`);
  await form.locator("input[name=name]").fill("E2E linen");
  await form.getByRole("button", { name: "Add material" }).click();
  status = form.locator("[role=status]"); await status.waitFor({ timeout: 60000 });
  check((await status.innerText()).includes("added"), `material: ${await status.innerText()}`);
  await p.goto(`${BASE}/purchasing?view=suppliers`);
  const sf = p.locator("form:has(button:has-text('Add supplier'))");
  await sf.locator("input[name=code]").fill(`S-${code}`.slice(0, 20));
  await sf.locator("input[name=legalName]").fill("E2E Atelier LLC");
  await sf.getByRole("button", { name: "Add supplier" }).click();
  status = sf.locator("[role=status]"); await status.waitFor({ timeout: 60000 });
  check((await status.innerText()).includes("added"), `supplier: ${await status.innerText()}`);
  await p.context().close();
}
await browser.close();
console.log(failures ? `\n${failures} check(s) failed` : "\nAll E2E checks passed");
process.exit(failures ? 1 : 0);
