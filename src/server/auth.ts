import { createHash, randomBytes, randomUUID } from "node:crypto";
import bcrypt from "bcryptjs";
import { prisma } from "./db";
import { DomainError, forbidden } from "./errors";
import type { PermissionKey } from "./rbac";

export const SESSION_COOKIE = "demia_session";
const SESSION_TTL_MS = 12 * 60 * 60 * 1000;

export interface Actor {
  userId: string;
  name: string;
  email: string;
  organizationId: string;
  organizationName: string;
  baseCurrency: string;
  isDemoOrg: boolean;
  roles: string[];
  permissions: Set<string>;
  locationScope: string[] | null; // null = all locations
  supplierScope: string[] | null; // external supplier restriction
  correlationId: string;
}

const hashToken = (t: string) => createHash("sha256").update(t).digest("hex");

export async function login(email: string, password: string) {
  const user = await prisma.user.findUnique({ where: { email: email.toLowerCase().trim() }, include: { memberships: { where: { isActive: true } } } });
  // constant-ish work even when user missing
  const ok = user ? await bcrypt.compare(password, user.passwordHash) : await bcrypt.compare(password, "$2a$10$invalidinvalidinvalidinvalidinvalidinvalidinvalidinv");
  if (!user || !ok || !user.isActive || !user.memberships.length) throw new DomainError("UNAUTHENTICATED", "Invalid email or password");
  const token = randomBytes(32).toString("base64url");
  await prisma.session.create({ data: { userId: user.id, organizationId: user.memberships[0].organizationId, tokenHash: hashToken(token), expiresAt: new Date(Date.now() + SESSION_TTL_MS) } });
  return { token, expiresAt: new Date(Date.now() + SESSION_TTL_MS) };
}

export async function logout(token: string) {
  await prisma.session.updateMany({ where: { tokenHash: hashToken(token), revokedAt: null }, data: { revokedAt: new Date() } });
}

export async function actorFromToken(token: string | undefined | null): Promise<Actor | null> {
  if (!token) return null;
  const s = await prisma.session.findUnique({ where: { tokenHash: hashToken(token) }, include: { user: true } });
  if (!s || s.revokedAt || s.expiresAt < new Date() || !s.user.isActive) return null;
  return buildActor(s.userId, s.organizationId);
}

export async function buildActor(userId: string, organizationId: string): Promise<Actor | null> {
  const m = await prisma.membership.findUnique({
    where: { organizationId_userId: { organizationId, userId } },
    include: { user: true, organization: true, roleAssignments: { include: { role: { include: { permissions: { include: { permission: true } } } } } } },
  });
  if (!m || !m.isActive || !m.user.isActive) return null;
  const permissions = new Set<string>();
  const locs = new Set<string>();
  const sups = new Set<string>();
  let unscopedLoc = false;
  let unscopedSup = false;
  for (const ra of m.roleAssignments) {
    for (const rp of ra.role.permissions) permissions.add(`${rp.permission.resource}:${rp.permission.action}`);
    if (ra.locationId) locs.add(ra.locationId); else unscopedLoc = true;
    if (ra.supplierId) sups.add(ra.supplierId); else unscopedSup = true;
  }
  return {
    userId,
    name: m.user.name,
    email: m.user.email,
    organizationId,
    organizationName: m.organization.name,
    baseCurrency: m.organization.baseCurrency,
    isDemoOrg: m.organization.isDemo,
    roles: m.roleAssignments.map((r) => r.role.key),
    permissions,
    locationScope: unscopedLoc ? null : [...locs],
    supplierScope: unscopedSup ? null : [...sups],
    correlationId: randomUUID(),
  };
}

export function can(actor: Actor, key: PermissionKey) {
  return actor.permissions.has(key);
}
export function requirePermission(actor: Actor, key: PermissionKey) {
  if (!actor.permissions.has(key)) throw forbidden(`Missing permission ${key}`);
}
export function requireLocation(actor: Actor, locationId: string) {
  if (actor.locationScope && !actor.locationScope.includes(locationId)) throw forbidden("Location outside your assigned scope");
}

export const hashPassword = (p: string) => bcrypt.hash(p, 10);
