// Role matrix & permission model (PRD p.32). Default deny; resource:action pairs.
export const ACTIONS = ["read", "create", "edit", "submit", "approve", "export", "archive", "administer"] as const;
export type Action = (typeof ACTIONS)[number];

export const RESOURCES = [
  "dashboard", "collection", "style", "design", "sample", "tech_pack", "material", "project",
  "supplier", "purchase_order", "production", "receipt", "inventory", "inventory_adjustment",
  "sales", "finance", "finance_sensitive", "budget", "cash", "document", "document_restricted",
  "approval", "decision", "alert", "audit", "user", "brand", "marketing", "customer", "settings",
] as const;
export type Resource = (typeof RESOURCES)[number];
export type PermissionKey = `${Resource}:${Action}`;

const all = (r: Resource): PermissionKey[] => ACTIONS.map((a) => `${r}:${a}` as PermissionKey);
const rw = (r: Resource): PermissionKey[] => (["read", "create", "edit", "submit", "export"] as Action[]).map((a) => `${r}:${a}` as PermissionKey);
const ro = (...rs: Resource[]): PermissionKey[] => rs.map((r) => `${r}:read` as PermissionKey);

export const ROLE_MATRIX: Record<string, { name: string; description: string; permissions: PermissionKey[] }> = {
  admin: { name: "Administrator", description: "System administration and security", permissions: RESOURCES.flatMap(all) },
  ceo: {
    name: "CEO",
    description: "Founder-CEO: runs every business module (create, edit, approve, archive); system administration stays with Admin",
    permissions: [
      ...RESOURCES.filter((r) => r !== "settings" && r !== "user").flatMap((r) => (["read", "create", "edit", "submit", "approve", "export", "archive"] as Action[]).map((a) => `${r}:${a}` as PermissionKey)),
      "user:read", "settings:read",
    ],
  },
  creative_director: {
    name: "Creative director",
    description: "Product, design and brand approval",
    permissions: [
      ...rw("collection"), ...rw("style"), ...rw("design"), ...rw("sample"), ...rw("tech_pack"), ...rw("material"), ...rw("project"), ...rw("brand"),
      "collection:approve", "style:approve", "style:archive", "design:approve", "sample:approve", "tech_pack:approve", "brand:approve",
      ...ro("dashboard", "approval", "inventory", "document", "alert", "decision"),
    ],
  },
  designer: {
    name: "Designer",
    description: "Draft designs and own tasks",
    permissions: [...rw("design"), ...rw("sample"), "style:read", "style:create", "style:edit", "tech_pack:read", "tech_pack:create", "tech_pack:edit", "tech_pack:submit", ...ro("collection", "material", "project", "brand", "dashboard"), "project:edit"],
  },
  production: {
    name: "Production & procurement",
    description: "Suppliers, purchase orders and manufacturing",
    permissions: [...rw("supplier"), ...rw("purchase_order"), ...rw("production"), ...rw("receipt"), ...rw("material"), ...ro("collection", "style", "tech_pack", "inventory", "project", "dashboard", "document", "approval"), "project:edit"],
  },
  merchandiser: {
    name: "Merchandiser",
    description: "Assortment, stock and commercial data",
    permissions: [...rw("collection"), ...rw("inventory"), "inventory_adjustment:create", "inventory_adjustment:submit", ...ro("style", "sales", "purchase_order", "dashboard", "project", "approval"), "sales:export"],
  },
  finance: {
    name: "Finance",
    description: "Costs, budgets and reconciliations",
    permissions: [...rw("finance"), ...rw("budget"), ...rw("cash"), "finance_sensitive:read", "document:create", "document:edit", "budget:approve", "finance:approve", ...ro("sales", "purchase_order", "inventory", "dashboard", "approval", "document", "document_restricted", "audit"), "sales:export", "inventory:export"],
  },
  marketing: {
    name: "Marketing",
    description: "Campaigns and CRM subject to consent",
    permissions: [...rw("marketing"), ...rw("customer"), ...ro("brand", "collection", "style", "dashboard", "sales")],
  },
  store_manager: {
    name: "Store manager",
    description: "Assigned store location only",
    permissions: [...ro("inventory", "sales", "style", "dashboard"), "sales:create", "inventory:edit", "inventory_adjustment:create", "inventory_adjustment:submit"],
  },
  warehouse: {
    name: "Warehouse",
    description: "Receiving, transfers and counts at assigned locations",
    permissions: [...rw("receipt"), "inventory:read", "inventory:create", "inventory:edit", "inventory_adjustment:create", "inventory_adjustment:submit", ...ro("purchase_order", "style")],
  },
  supplier_external: {
    name: "External supplier",
    description: "Explicitly assigned POs and approved spec files only",
    permissions: ["purchase_order:read", "tech_pack:read", "production:read", "production:edit"],
  },
};

export function hasPermission(granted: ReadonlySet<string>, key: PermissionKey) {
  return granted.has(key);
}
