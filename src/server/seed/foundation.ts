// Synthetic foundation data. Everything here is DEMO and labelled as such (PRD p.39).
import type { PrismaClient } from "@prisma/client";
import bcrypt from "bcryptjs";
import { ACTIONS, RESOURCES, ROLE_MATRIX } from "../rbac";

export const DEMO_PASSWORD = process.env.DEMO_PASSWORD || "demia-demo-2026";
export const DEMO_USERS = [
  { email: "ceo@demia.demo", name: "Astghik", role: "ceo", dept: "EXEC", title: "Chief executive" },
  { email: "creative@demia.demo", name: "Lilit Sargsyan", role: "creative_director", dept: "CREATIVE", title: "Creative director" },
  { email: "designer@demia.demo", name: "Narek Hakobyan", role: "designer", dept: "CREATIVE", title: "Designer" },
  { email: "production@demia.demo", name: "Gor Avetisyan", role: "production", dept: "OPS", title: "Production & sourcing lead" },
  { email: "merch@demia.demo", name: "Mariam Grigoryan", role: "merchandiser", dept: "COMMERCIAL", title: "Merchandiser" },
  { email: "finance@demia.demo", name: "Armen Vardanyan", role: "finance", dept: "FIN", title: "Finance manager" },
  { email: "store@demia.demo", name: "Sona Mkrtchyan", role: "store_manager", dept: "RETAIL", title: "Store manager, Northern Ave", scopeLocation: "STORE-YVN" },
  { email: "admin@demia.demo", name: "System Admin", role: "admin", dept: "EXEC", title: "Administrator" },
] as const;

export async function seedPermissions(db: PrismaClient) {
  for (const r of RESOURCES) for (const a of ACTIONS) await db.permission.upsert({ where: { resource_action: { resource: r, action: a } }, create: { resource: r, action: a }, update: {} });
}

export async function seedOrganization(db: PrismaClient, o: { name: string; slug: string; currency: string; timezone: string; isDemo: boolean }) {
  await seedPermissions(db);
  const org = await db.organization.create({ data: { name: o.name, slug: o.slug, baseCurrency: o.currency, reportingTimezone: o.timezone, isDemo: o.isDemo } });
  await db.legalEntity.create({ data: { organizationId: org.id, name: `${o.name} LLC (demo)`, country: "AM", currency: o.currency } });
  const perms = await db.permission.findMany();
  const permId = new Map(perms.map((p) => [`${p.resource}:${p.action}`, p.id]));
  const roles: Record<string, string> = {};
  for (const [key, def] of Object.entries(ROLE_MATRIX)) {
    const role = await db.role.create({ data: { organizationId: org.id, key, name: def.name, description: def.description } });
    roles[key] = role.id;
    const ids = [...new Set(def.permissions)].map((k) => permId.get(k)).filter(Boolean) as string[];
    await db.rolePermission.createMany({ data: ids.map((permissionId) => ({ roleId: role.id, permissionId })) });
  }
  const depts: Record<string, string> = {};
  for (const [code, name] of [["EXEC", "Executive"], ["CREATIVE", "Creative & design"], ["OPS", "Production & sourcing"], ["COMMERCIAL", "Merchandising & sales"], ["FIN", "Finance"], ["RETAIL", "Retail"], ["MKT", "Marketing"]]) {
    depts[code] = (await db.department.create({ data: { organizationId: org.id, code, name } })).id;
  }
  const locs: Record<string, string> = {};
  for (const l of [
    { code: "WH-YVN", name: "Yerevan atelier warehouse", type: "WAREHOUSE" as const },
    { code: "STORE-YVN", name: "Northern Avenue store", type: "STORE" as const, floorAreaSqm: "85" },
    { code: "TRANSIT", name: "In transit", type: "IN_TRANSIT" as const },
  ]) locs[l.code] = (await db.location.create({ data: { organizationId: org.id, ...l, currency: o.currency, isDemo: o.isDemo } })).id;
  return { org, roles, depts, locs };
}

export async function seedUsers(db: PrismaClient, orgId: string, roles: Record<string, string>, depts: Record<string, string>, locs: Record<string, string>, emailSuffix = "") {
  const hash = await bcrypt.hash(DEMO_PASSWORD, 10);
  const users: Record<string, string> = {};
  for (const u of DEMO_USERS) {
    const email = emailSuffix ? u.email.replace("@", `+${emailSuffix}@`) : u.email;
    const user = await db.user.create({ data: { email, name: u.name, passwordHash: hash } });
    const m = await db.membership.create({ data: { organizationId: orgId, userId: user.id, departmentId: depts[u.dept], title: u.title } });
    await db.roleAssignment.create({ data: { membershipId: m.id, roleId: roles[u.role], locationId: "scopeLocation" in u ? locs[u.scopeLocation] : null } });
    users[u.role] = user.id;
  }
  return users;
}

/** Bring every organisation's system roles in line with ROLE_MATRIX (adds and removes grants). Audited per org. */
export async function syncRolePermissions(db: PrismaClient) {
  await seedPermissions(db);
  const permId = new Map((await db.permission.findMany()).map((p) => [`${p.resource}:${p.action}`, p.id]));
  const roles = await db.role.findMany({ where: { key: { in: Object.keys(ROLE_MATRIX) } }, include: { permissions: true } });
  let added = 0, removed = 0;
  for (const r of roles) {
    const want = new Set(ROLE_MATRIX[r.key].permissions.map((k) => permId.get(k)).filter(Boolean) as string[]);
    const have = new Set(r.permissions.map((p) => p.permissionId));
    const add = [...want].filter((id) => !have.has(id)), del = [...have].filter((id) => !want.has(id));
    if (add.length) await db.rolePermission.createMany({ data: add.map((permissionId) => ({ roleId: r.id, permissionId })) });
    if (del.length) await db.rolePermission.deleteMany({ where: { roleId: r.id, permissionId: { in: del } } });
    if (add.length || del.length) await db.auditEvent.create({ data: { organizationId: r.organizationId, action: "role.permissions_synced", resourceType: "role", resourceId: r.id, after: { added: add.length, removed: del.length } } });
    added += add.length; removed += del.length;
  }
  // One-off rename requested by the owner: the CEO demo account is Astghik.
  await db.user.updateMany({ where: { email: "ceo@demia.demo", name: "Anahit Petrosyan" }, data: { name: "Astghik" } });
  return { roles: roles.length, added, removed };
}
