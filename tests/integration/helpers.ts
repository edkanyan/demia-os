import { randomUUID } from "node:crypto";
import { prisma } from "@/server/db";
import { buildActor } from "@/server/auth";
import { seedOrganization, seedUsers } from "@/server/seed/foundation";

export async function freshOrg() {
  const tag = randomUUID().slice(0, 8);
  const { org, roles, depts, locs } = await seedOrganization(prisma, { name: `Test ${tag}`, slug: `t-${tag}`, currency: "USD", timezone: "Asia/Yerevan", isDemo: true });
  const users = await seedUsers(prisma, org.id, roles, depts, locs, tag);
  const actor = async (role: string) => (await buildActor(users[role], org.id))!;
  const scale = await prisma.sizeScale.create({ data: { organizationId: org.id, code: "W-ALPHA", name: "Womenswear alpha", sizes: { create: ["XS", "S", "M", "L", "XL"].map((code, i) => ({ code, sortOrder: i })) } } });
  const season = await prisma.season.create({ data: { organizationId: org.id, code: "SS27", label: "Spring–Summer 2027", startDate: new Date("2027-02-01"), endDate: new Date("2027-07-31") } });
  const material = await prisma.material.create({ data: { organizationId: org.id, code: "SILK-CDC", name: "Silk crêpe de chine", type: "fabric", uom: "m" } });
  const supplier = await prisma.supplier.create({ data: { organizationId: org.id, code: "ATL", legalName: "Yerevan Atelier CJSC", currency: "USD", moqUnits: 50 } });
  const cash = await prisma.cashAccount.create({ data: { organizationId: org.id, name: "Operating account", currency: "USD", openingBalance: "50000", openingDate: new Date("2026-01-01") } });
  await prisma.salesChannel.create({ data: { organizationId: org.id, code: "WEB", name: "Online store", type: "ecommerce", locationId: locs["WH-YVN"], variableCostPct: "0.0833" } });
  return { org, users, actor, locs, scale, season, material, supplier, cash };
}
