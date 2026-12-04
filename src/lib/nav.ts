// Navigation organised by work, not subsystem (PRD p.4). `planned` modules are visibly flagged, never simulated.
export type NavItem = { href: string; label: string; icon: string; planned?: boolean; perm?: string };
export const NAV: { group: string; items: NavItem[] }[] = [
  { group: "Executive", items: [
    { href: "/", label: "Overview", icon: "M3 12l9-8 9 8v8a1 1 0 01-1 1h-5v-6H9v6H4a1 1 0 01-1-1z" },
    { href: "/approvals", label: "Approvals", icon: "M5 12l4 4L19 6" },
    { href: "/alerts", label: "Alerts", icon: "M12 3l9 16H3zM12 10v4M12 17h.01" },
    { href: "/decisions", label: "Decision journal", icon: "M5 4h11l3 3v13H5zM9 9h6M9 13h6M9 17h3" },
    { href: "/intelligence", label: "Intelligence", icon: "M12 3v3M12 18v3M3 12h3M18 12h3M6 6l2 2M16 16l2 2M6 18l2-2M16 8l2-2", planned: true },
  ] },
  { group: "Creative & product", items: [
    { href: "/collections", label: "Collections", icon: "M4 5h7v7H4zM13 5h7v7h-7zM4 14h7v6H4zM13 14h7v6h-7z" },
    { href: "/products", label: "Products & design", icon: "M8 3l-5 4 3 3v11h12V10l3-3-5-4c0 2-2 3-4 3S8 5 8 3z" },
    { href: "/materials", label: "Materials", icon: "M4 6c4-3 12 3 16 0v12c-4 3-12-3-16 0z" },
  ] },
  { group: "Operations", items: [
    { href: "/projects", label: "Projects", icon: "M4 6h10M4 12h16M4 18h7" },
    { href: "/purchasing", label: "Purchasing & production", icon: "M3 7h18l-2 12H5zM8 7V5a4 4 0 018 0v2" },
    { href: "/inventory", label: "Inventory", icon: "M3 8l9-5 9 5v8l-9 5-9-5zM3 8l9 5 9-5M12 13v8" },
  ] },
  { group: "Commerce & finance", items: [
    { href: "/sales", label: "Sales & orders", icon: "M4 19V9M10 19V5M16 19v-7M22 19H2" },
    { href: "/finance", label: "Finance & cash", icon: "M12 3v18M17 7H9.5a3 3 0 000 6h5a3 3 0 010 6H6" },
    { href: "/merchandising", label: "Merchandising", icon: "M4 4h16v4H4zM6 8v12h12V8", planned: true },
  ] },
  { group: "Marketing & relationships", items: [
    { href: "/marketing", label: "Marketing & campaigns", icon: "M3 11l14-6v14L3 13zM7 13v5", planned: true },
    { href: "/customers", label: "Customers & community", icon: "M9 11a4 4 0 100-8 4 4 0 000 8zM2 21a7 7 0 0114 0M17 11a3 3 0 100-6M22 21a6 6 0 00-5-6", planned: true },
    { href: "/influencers", label: "Influencers", icon: "M12 3l2.6 5.6 6 .7-4.5 4 1.3 6L12 16l-5.4 3.3 1.3-6-4.5-4 6-.7z", planned: true },
  ] },
  { group: "Company", items: [
    { href: "/team", label: "Team", icon: "M16 11a4 4 0 10-8 0M4 21a8 8 0 0116 0", planned: true },
    { href: "/documents", label: "Contracts & documents", icon: "M6 3h9l4 4v14H6zM14 3v5h5" },
    { href: "/brand", label: "Brand library", icon: "M4 4h16v16H4zM4 15l5-5 4 4 3-3 4 4" },
    { href: "/audit", label: "Audit log", icon: "M12 8v5l3 2M12 3a9 9 0 110 18 9 9 0 010-18z" },
    { href: "/settings", label: "Settings & data", icon: "M12 15a3 3 0 100-6 3 3 0 000 6zM19 12l2-1-2-4-2 1-2-1V5h-4v2l-2 1-2-1-2 4 2 1v0l-2 1 2 4 2-1 2 1v2h4v-2l2-1 2 1 2-4z" },
  ] },
];

/** Read permission required to show a nav item (default deny for listed routes; unlisted = all signed-in users). */
export const NAV_PERM: Record<string, string> = {
  "/approvals": "approval:read", "/decisions": "decision:read", "/collections": "collection:read", "/products": "style:read",
  "/materials": "material:read", "/projects": "project:read", "/purchasing": "purchase_order:read", "/inventory": "inventory:read",
  "/sales": "sales:read", "/finance": "finance:read", "/documents": "document:read", "/audit": "audit:read",
};
