// Synthetic "Demia Demo" dataset (PRD p.39). Every record is flagged isDemo and shown with a DEMO label.
// Built through the real domain services so stock, cost and finance reconcile exactly.
// Product names, categories, colours and photos come from the DEMIA storefront.
import { PrismaClient } from "@prisma/client";
import { seedOrganization, seedUsers, DEMO_PASSWORD } from "../src/server/seed/foundation";

const prisma = new PrismaClient();
const DAY = 86400000;
const TODAY = new Date(new Date().toISOString().slice(0, 10) + "T00:00:00Z");
const ago = (d: number) => new Date(TODAY.getTime() - d * DAY);
const ahead = (d: number) => new Date(TODAY.getTime() + d * DAY);
const iso = (d: Date) => d.toISOString().slice(0, 10);

// deterministic PRNG so the demo is reproducible
let seed = 20261204;
const rnd = () => ((seed = (seed * 1664525 + 1013904223) % 4294967296) / 4294967296);
const pick = <T,>(a: T[]) => a[Math.floor(rnd() * a.length)];

const COLORS: Record<string, [string, string]> = {
  IVR: ["Ivory", "#EDE6DA"], MOC: ["Mocha", "#6B4E3D"], WHT: ["White", "#F6F5F1"], BLK: ["Black", "#1F1D21"], OAT: ["Oat", "#D8CCB8"],
  CHR: ["Charcoal", "#3D3B40"], WIN: ["Bordeaux", "#6A2234"], TAU: ["Taupe", "#9C8C7F"], BUT: ["Butter", "#EFE3AE"], OLV: ["Olive", "#6C6A4A"], SKY: ["Sky", "#B8CADB"],
};
// [id, code, name, category, colors, material, retail USD, image?, collection, plannedUnits]
const STYLES: [string, string, string, string, string[], string, number, boolean, string, number][] = [
  ["ani", "DM-TP-101", "Satin Mock-Neck Blouse", "tops", ["IVR", "MOC"], "SILK-CDC", 128, true, "FW26-MAIN", 220],
  ["dina", "DM-TP-102", "Open-Back Halter Top", "tops", ["MOC"], "SILK-CDC", 98, true, "FW26-MAIN", 160],
  ["roza", "DM-TP-103", "Draped Cap-Sleeve Top", "tops", ["WIN"], "JERSEY-SC", 72, true, "FW26-MAIN", 180],
  ["vera", "DM-TP-104", "Fold-Over Off-Shoulder Top", "tops", ["BLK"], "JERSEY-SC", 84, true, "FW26-MAIN", 200],
  ["siran", "DM-TP-105", "Lace-Trim Satin Cami", "tops", ["BLK", "IVR"], "SILK-CDC", 68, true, "FW26-MAIN", 240],
  ["nare", "DM-KN-106", "Merino V-Neck Sweater", "tops", ["MOC", "CHR"], "WOOL-MER", 148, true, "FW26-MAIN", 150],
  ["gohar", "DM-TR-201", "Pleated Wide-Leg Wool Trouser", "trousers", ["IVR", "MOC"], "WOOL-TW", 152, true, "FW26-MAIN", 200],
  ["mane", "DM-TR-202", "Pleated Tailored Trouser", "trousers", ["OAT"], "WOOL-TW", 140, true, "FW26-MAIN", 140],
  ["tatev", "DM-TR-203", "Wide-Leg Pull-On Trouser", "trousers", ["IVR", "BLK"], "SILK-CDC", 136, true, "FW26-HOL", 160],
  ["gayane", "DM-DR-301", "Ruched V-Neck Midi Dress", "dresses", ["BLK"], "JERSEY-SC", 152, true, "FW26-HOL", 180],
  ["hasmik", "DM-SK-302", "Slit Pencil Skirt", "dresses", ["BLK"], "WOOL-TW", 110, true, "FW26-HOL", 120],
  ["shoghik", "DM-TP-107", "Scalloped Satin Cami", "tops", ["BUT"], "SILK-CDC", 94, true, "FW26-HOL", 120],
  ["meri", "DM-TP-401", "Strapless Tailored Top", "tops", ["IVR"], "WOOL-TW", 89, true, "SS27-MAIN", 160],
  ["lia", "DM-TP-402", "Drape-Sleeve Tee", "tops", ["MOC"], "JERSEY-SC", 58, true, "SS27-MAIN", 260],
  ["arevik", "DM-TR-403", "Pleated Barrel Trouser", "trousers", ["TAU"], "COTTON-PO", 120, true, "SS27-MAIN", 150],
  ["nune", "DM-TR-404", "Tailored Balloon Trouser", "trousers", ["BLK"], "WOOL-TW", 125, true, "SS27-MAIN", 140],
  ["shushan", "DM-SK-405", "Vest & Satin Midi Skirt Set", "dresses", ["WHT"], "SILK-CDC", 178, true, "SS27-MAIN", 90],
  ["tamar", "DM-TP-406", "Draped Tie-Front Top", "tops", ["WIN"], "JERSEY-SC", 76, true, "SS27-MAIN", 180],
];
const SIZES = ["XXS", "XS", "S", "M", "L", "XL"];
const CURVE = [0.06, 0.16, 0.28, 0.26, 0.16, 0.08];

async function main() {
  const existing = await prisma.organization.findUnique({ where: { slug: "demia-demo" } });
  if (existing) { console.log("Demo organization already exists — skipping. Drop the database to reseed."); return; }
  const svc = {
    product: await import("../src/server/services/product"),
    col: await import("../src/server/services/collections"),
    proc: await import("../src/server/services/procurement"),
    inv: await import("../src/server/services/inventory"),
    sales: await import("../src/server/services/sales"),
    appr: await import("../src/server/services/approvals"),
  };
  const { buildActor } = await import("../src/server/auth");

  const { org, roles, depts, locs } = await seedOrganization(prisma, { name: "Demia Demo", slug: "demia-demo", currency: "USD", timezone: "Asia/Yerevan", isDemo: true });
  const U = await seedUsers(prisma, org.id, roles, depts, locs);
  const A = async (r: string) => (await buildActor(U[r], org.id))!;
  const ceo = await A("ceo"), creative = await A("creative_director"), designer = await A("designer"), prod = await A("production"), merch = await A("merchandiser"), fin = await A("finance"), admin = await A("admin");

  // reference data
  const cats: Record<string, string> = {};
  for (const [code, name] of [["tops", "Tops"], ["trousers", "Trousers"], ["dresses", "Dresses & skirts"], ["outerwear", "Outerwear"], ["accessories", "Accessories"], ["bodysuits", "Bodysuits"], ["activewear", "Activewear"]])
    cats[code] = (await prisma.category.create({ data: { organizationId: org.id, code, name } })).id;
  const scale = await prisma.sizeScale.create({ data: { organizationId: org.id, code: "W-ALPHA", name: "Womenswear XXS–XL", sizes: { create: SIZES.map((code, i) => ({ code, sortOrder: i })) } } });
  const mats: Record<string, string> = {};
  for (const m of [
    { code: "WOOL-TW", name: "Merino wool twill", type: "fabric", composition: "100% merino wool", gsm: 260, widthCm: 150, uom: "m", colorRef: "Biella, Italy", swatchHex: "#3D3B40", certifications: ["RWS"] },
    { code: "WOOL-MER", name: "Fine merino knit yarn", type: "yarn", composition: "100% merino wool", uom: "kg", colorRef: "Biella, Italy", swatchHex: "#6B4E3D", certifications: ["RWS"] },
    { code: "SILK-CDC", name: "Mulberry silk crêpe de chine", type: "fabric", composition: "100% mulberry silk", gsm: 68, widthCm: 140, uom: "m", colorRef: "Como, Italy", swatchHex: "#E3D3C1", certifications: ["OEKO-TEX 100"], certExpiry: ahead(40) },
    { code: "COTTON-PO", name: "Organic cotton poplin", type: "fabric", composition: "100% organic cotton", gsm: 120, widthCm: 145, uom: "m", colorRef: "Porto, Portugal", swatchHex: "#C9D6E2", certifications: ["GOTS"] },
    { code: "JERSEY-SC", name: "Sculpting jersey", type: "fabric", composition: "88% modal, 12% elastane", gsm: 230, widthCm: 160, uom: "m", colorRef: "Catalonia, Spain", swatchHex: "#2A2629", certifications: [] },
    { code: "LBL-WOVEN", name: "Woven DEMIA neck label", type: "trim", uom: "pcs", swatchHex: "#000000", certifications: [] },
  ]) mats[m.code] = (await prisma.material.create({ data: { organizationId: org.id, isDemo: true, ...m } })).id;

  const atelier = await svc.proc.createSupplier(prod, { code: "ATL-YVN", legalName: "Demia Atelier Yerevan (demo)", country: "AM", currency: "USD", moqUnits: 60, leadTimeDays: 45, paymentTerms: "30% deposit, 70% on delivery", incoterm: "EXW", capabilities: ["cut & sew", "tailoring", "finishing"] });
  const knit = await svc.proc.createSupplier(prod, { code: "KNT-GYU", legalName: "Gyumri Knitwear CJSC (demo)", country: "AM", currency: "USD", moqUnits: 100, leadTimeDays: 60, paymentTerms: "30% deposit, 70% on delivery", incoterm: "FCA", capabilities: ["knitwear"] });
  for (const [sup, mat, price] of [[atelier.id, "WOOL-TW", "24.50"], [atelier.id, "SILK-CDC", "31.00"], [atelier.id, "JERSEY-SC", "11.20"], [atelier.id, "COTTON-PO", "8.40"], [knit.id, "WOOL-MER", "62.00"]] as const)
    await prisma.supplierMaterialOffer.create({ data: { supplierId: sup, materialId: mats[mat], price, currency: "USD", validFrom: ago(120), validTo: ahead(60), leadTimeDays: 21 } });

  const web = await prisma.salesChannel.create({ data: { organizationId: org.id, code: "WEB", name: "demia.am online store", type: "ecommerce", locationId: locs["WH-YVN"], variableCostPct: "0.12" } });
  const store = await prisma.salesChannel.create({ data: { organizationId: org.id, code: "STORE", name: "Northern Avenue store", type: "store", locationId: locs["STORE-YVN"], variableCostPct: "0.03" } });
  const cash = await prisma.cashAccount.create({ data: { organizationId: org.id, name: "Operating account (demo)", currency: "USD", openingBalance: "185000", openingDate: ago(200), isDemo: true } });

  // seasons & collections
  const fw26 = await prisma.season.create({ data: { organizationId: org.id, code: "FW26", label: "Autumn–Winter 2026", startDate: ago(125), endDate: ahead(58), status: "ACTIVE", isDemo: true } });
  const ss27 = await prisma.season.create({ data: { organizationId: org.id, code: "SS27", label: "Spring–Summer 2027", startDate: ahead(59), endDate: ahead(240), status: "PLANNING", isDemo: true } });
  const cols: Record<string, string> = {};
  for (const c of [
    { seasonId: fw26.id, code: "FW26-MAIN", name: "Autumn–Winter 2026", type: "main" as const, narrative: "Everyday luxury, made to move. Soft tailoring, fluid silk and second-skin jersey, cut and sewn in Yerevan.", targetLaunchDate: iso(ago(95)), budget: "210000", targetRevenue: "520000", targetMarginPct: "68", coverImage: "/brand/products/gohar.jpg" },
    { seasonId: fw26.id, code: "FW26-HOL", name: "Holiday capsule", type: "capsule" as const, narrative: "From desk to dinner: satin, sculpting jersey and a slit pencil skirt for the festive weeks.", targetLaunchDate: iso(ago(20)), budget: "70000", targetRevenue: "160000", targetMarginPct: "66", coverImage: "/brand/products/gayane.jpg" },
    { seasonId: ss27.id, code: "SS27-MAIN", name: "Spring–Summer 2027", type: "main" as const, narrative: "Lighter tailoring in organic cotton and silk, with a sharper silhouette for warmer days.", targetLaunchDate: iso(ahead(75)), budget: "180000", targetRevenue: "450000", targetMarginPct: "67", coverImage: "/brand/products/meri.jpg" },
  ]) cols[c.code] = (await svc.col.createCollection(creative, c)).id;

  // styles, tech packs, samples, costing
  const styleIds: Record<string, { id: string; retail: number; col: string; planned: number; skus: { id: string; code: string; size: string }[]; cost: number }> = {};
  for (const [img, code, name, cat, colors, mat, retail, hasImg, col, planned] of STYLES) {
    const { style } = await svc.product.createStyle(designer, {
      code, name, categoryId: cats[cat], sizeScaleId: scale.id, imageUrl: hasImg ? `/brand/products/${img}.jpg` : null, isCore: ["DM-TR-201", "DM-TP-105"].includes(code),
      colorways: colors.map((c) => ({ code: c, name: COLORS[c][0], hex: COLORS[c][1] })), price: String(retail), collectionId: cols[col], plannedUnits: planned,
      description: `${name} from the ${col.startsWith("SS") ? "Spring–Summer 2027" : "Autumn–Winter 2026"} range.`,
    });
    const isSS = col === "SS27-MAIN";
    const advanced = !isSS || ["DM-TP-401", "DM-TP-402"].includes(code);
    await svc.product.addDesignRevision(designer, style.id, { stage: "SKETCH", notes: "Final sketch" });
    const tp = await svc.product.createTechPackVersion(designer, style.id, { constructionNotes: "French seams; hand-finished hem; woven DEMIA label at centre back." });
    await svc.product.addBomLine(designer, tp.id, { materialId: mats[mat], quantity: mat === "WOOL-MER" ? "0.45" : "1.6", uom: mat === "WOOL-MER" ? "kg" : "m", placement: "Body" });
    await svc.product.addBomLine(designer, tp.id, { materialId: mats["LBL-WOVEN"], quantity: "1", uom: "pcs", placement: "Neck" });
    const landed = Math.round(retail * (0.27 + rnd() * 0.06) * 100) / 100;
    if (advanced) {
      const req = await svc.product.submitTechPack(designer, tp.id);
      await svc.appr.decideApproval(creative, req.id, "approve");
      const s = await svc.product.requestSample(designer, style.id);
      if (code === "DM-TP-402") { await svc.product.reviewSample(creative, s.id, "reject", "Shoulder drape too heavy; shorten by 2 cm"); await svc.product.requestSample(designer, style.id); }
      else await svc.product.reviewSample(creative, s.id, "approve", "Approved for production");
      const factory = (landed * 0.9).toFixed(2);
      const cv = await svc.product.createCostEstimate(creative, style.id, { materialCost: (landed * 0.4).toFixed(2), labourCost: (landed * 0.45).toFixed(2), factoryPrice: factory, freightDuty: (landed * 0.07).toFixed(2), packaging: (landed * 0.02).toFixed(2), qualityCost: (landed - Number(factory) - Number((landed * 0.07).toFixed(2)) - Number((landed * 0.02).toFixed(2))).toFixed(2) });
      if (!isSS || code === "DM-TP-401") await svc.product.approveCostVersion(creative, cv.id);
    } else if (code === "DM-TR-403") {
      await svc.product.submitTechPack(designer, tp.id); // pending in approval center
    }
    const skus = await prisma.sku.findMany({ where: { colorway: { styleId: style.id } }, include: { size: true } });
    styleIds[code] = { id: style.id, retail, col, planned, skus: skus.map((s) => ({ id: s.id, code: s.code, size: s.size.code })), cost: landed };
  }
  // continuing style: the core trouser also joins SS27 (membership, not a duplicate SKU)
  await svc.col.addStyleToCollection(creative, cols["SS27-MAIN"], styleIds["DM-TR-201"].id, 120);

  // approve FW26 plans retroactively; SS27 plan is pending with the CEO
  for (const code of ["FW26-MAIN", "FW26-HOL"]) {
    const req = await svc.col.submitCollectionPlan(creative, cols[code]);
    await svc.appr.decideApproval(ceo, req.id, "approve");
    await prisma.collection.update({ where: { id: cols[code] }, data: { status: code === "FW26-MAIN" ? "LAUNCHED" : "LAUNCH_READY" } });
    const tasks = await prisma.task.findMany({ where: { project: { collectionId: cols[code] } } });
    for (const t of tasks) if (t.forecastEnd < TODAY) await prisma.task.update({ where: { id: t.id }, data: { status: "done", actualEnd: t.forecastEnd } });
  }
  await svc.col.submitCollectionPlan(creative, cols["SS27-MAIN"]);

  // purchase orders & receipts for FW26
  const poFor = async (codes: string[], supplierId: string, due: Date, receiveAt: Date | null, fraction = 1, rejectPct = 0.02) => {
    const lines = codes.flatMap((c) => { const st = styleIds[c]; const nCol = st.skus.length / SIZES.length; return st.skus.map((s) => ({ skuId: s.id, quantity: Math.max(4, Math.round((st.planned / nCol) * CURVE[SIZES.indexOf(s.size)])), unitPrice: (st.cost * 0.9).toFixed(2) })); });
    const po = await svc.proc.createPurchaseOrder(prod, { supplierId, dueDate: iso(due), lines });
    const req = await svc.proc.submitPurchaseOrder(prod, po.id);
    await svc.appr.decideApproval(ceo, req.id, "approve");
    // Backdate the commercial history so dates read like a real season (seed only; services stamp "now").
    const ordered = new Date(due.getTime() - 60 * DAY);
    if (ordered < TODAY) {
      await prisma.purchaseOrder.update({ where: { id: po.id }, data: { orderDate: ordered } });
      await prisma.paymentSchedule.updateMany({ where: { purchaseOrderId: po.id, label: "deposit" }, data: { dueDate: new Date(ordered.getTime() + 7 * DAY) } });
    }
    if (receiveAt) await prisma.productionOrder.updateMany({ where: { purchaseOrderId: po.id }, data: { stage: fraction === 1 ? "RECEIVED" : "DISPATCHED" } });
    if (receiveAt) {
      const pls = await prisma.poLine.findMany({ where: { purchaseOrderId: po.id } });
      await svc.proc.receivePurchaseOrder(prod, { purchaseOrderId: po.id, locationId: locs["WH-YVN"], idempotencyKey: `seed-gr-${po.number}`, receivedAt: receiveAt, freightCost: (lines.length * 18).toFixed(2), dutyCost: (lines.length * 9).toFixed(2), allocationBasis: "value", lines: pls.map((l) => { const got = Math.round(l.quantity * fraction); const rej = Math.round(got * rejectPct); return { poLineId: l.id, acceptedQty: got - rej, rejectedQty: rej }; }) });
      const pays = await prisma.paymentSchedule.findMany({ where: { purchaseOrderId: po.id } });
      for (const p of pays) if (p.label === "deposit" || fraction === 1) await svc.proc.markPaymentPaid(fin, p.id, cash.id, iso(p.label === "deposit" ? new Date(due.getTime() - 53 * DAY) : receiveAt));
    }
    return po;
  };
  await poFor(["DM-TP-101", "DM-TP-102", "DM-TP-103", "DM-TP-104", "DM-TP-105"], atelier.id, ago(110), ago(108));
  await poFor(["DM-KN-106"], knit.id, ago(105), ago(100), 1, 0.05);
  await poFor(["DM-TR-201", "DM-TR-202"], atelier.id, ago(100), ago(98));
  const holPo = await poFor(["DM-TR-203", "DM-DR-301", "DM-SK-302", "DM-TP-107"], atelier.id, ago(30), ago(28), 0.7);
  // SS27 early PO approved, in production, delayed
  const ssPo = await poFor(["DM-TP-401"], atelier.id, ahead(40), null);
  const mo = await prisma.productionOrder.findFirstOrThrow({ where: { purchaseOrderId: ssPo.id } });
  await svc.proc.advanceProduction(prod, mo.id, "MATERIALS_READY");
  await svc.proc.advanceProduction(prod, mo.id, "CUTTING");
  await svc.proc.updateProductionForecast(prod, mo.id, iso(ahead(58)), "Silk delivery from Como slipped 18 days");
  // a draft PO waiting for submission, and one submitted for approval
  const sub = await svc.proc.createPurchaseOrder(prod, { supplierId: atelier.id, dueDate: iso(ahead(50)), lines: styleIds["DM-TP-402"].skus.map((s) => ({ skuId: s.id, quantity: 20, unitPrice: (styleIds["DM-TP-402"].cost * 0.9).toFixed(2) })) });
  await svc.proc.submitPurchaseOrder(prod, sub.id);
  void holPo;

  // move part of the stock to the store
  const fwCodes = Object.keys(styleIds).filter((c) => styleIds[c].col !== "SS27-MAIN");
  let trn = 0;
  for (const c of fwCodes) for (const s of styleIds[c].skus.filter((x) => ["S", "M"].includes(x.size))) {
    const avail = await svc.inv.availableQty(prisma, org.id, s.id, locs["WH-YVN"]);
    const q = Math.min(4, Math.floor(avail / 3));
    if (q > 0) { const tr = await svc.inv.createTransfer(merch, { skuId: s.id, fromLocationId: locs["WH-YVN"], toLocationId: locs["STORE-YVN"], quantity: q, idempotencyKey: `seed-tr-${++trn}` }); await svc.inv.receiveTransfer(admin, tr.id); }
  }

  // sales history: ~90 days, web + store, with discounts on older styles and some returns
  let n = 0;
  const customers = Array.from({ length: 60 }, (_, i) => `client${i + 1}@example.com`);
  for (let d = 90; d >= 1; d--) {
    const orders = 3 + Math.floor(rnd() * 5);
    for (let k = 0; k < orders; k++) {
      const ch = rnd() < 0.62 ? web : store;
      const lines: { skuCode: string; quantity: number; unitPrice: string; discount: string; taxRate: string }[] = [];
      const nLines = rnd() < 0.7 ? 1 : 2;
      for (let li = 0; li < nLines; li++) {
        const code = pick(fwCodes);
        const st = styleIds[code];
        if (st.col === "FW26-HOL" && d > 28) continue;
        const sku = pick(st.skus);
        const loc = ch.locationId!;
        if ((await svc.inv.availableQty(prisma, org.id, sku.id, loc)) < 1 || lines.some((l) => l.skuCode === sku.code)) continue;
        const disc = d < 25 && st.col === "FW26-MAIN" && rnd() < 0.4 ? 0.2 : 0;
        lines.push({ skuCode: sku.code, quantity: 1, unitPrice: String(st.retail), discount: (st.retail * disc).toFixed(2), taxRate: "0.2" });
      }
      if (!lines.length) continue;
      const at = new Date(ago(d).getTime() + (9 + Math.floor(rnd() * 10)) * 3600000);
      const { order } = await svc.sales.ingestOrder(admin, { externalId: `${ch.code}-${String(++n).padStart(6, "0")}`, channelCode: ch.code, orderedAt: at.toISOString(), customerEmail: rnd() < 0.8 ? pick(customers) : null, lines });
      if (d > 1 || rnd() < 0.5) {
        await svc.sales.fulfillOrder(admin, order.id, at);
        if (rnd() < 0.07 && d > 3) {
          const ol = await prisma.orderLine.findFirstOrThrow({ where: { orderId: order.id } });
          await svc.sales.returnLine(admin, { orderLineId: ol.id, quantity: 1, restock: rnd() < 0.8, reason: pick(["Size too small", "Size too large", "Changed mind", "Colour differs from photo"]), idempotencyKey: `seed-ret-${order.id}`, at: new Date(at.getTime() + 5 * DAY) });
        }
      }
    }
  }
  // receipts of cash from sales (weekly settlement, demo)
  const facts = await prisma.orderLine.findMany({ where: { order: { organizationId: org.id, fulfilledAt: { not: null } } }, include: { order: true } });
  const byWeek = new Map<number, number>();
  for (const l of facts) { const w = Math.floor((TODAY.getTime() - l.order.fulfilledAt!.getTime()) / (7 * DAY)); byWeek.set(w, (byWeek.get(w) ?? 0) + Number(l.netAmount) + Number(l.taxAmount)); }
  for (const [w, amt] of byWeek) if (w > 0) await prisma.cashTransaction.create({ data: { organizationId: org.id, cashAccountId: cash.id, idempotencyKey: `seed-settle-${w}`, postedDate: ago(w * 7 - 2), amount: amt.toFixed(2), currency: "USD", category: "sales_settlement", counterparty: "Payment processor (demo)", isDemo: true } });

  // operating expenses (paid history + upcoming due)
  for (let m = 3; m >= 0; m--) {
    const date = new Date(Date.UTC(TODAY.getUTCFullYear(), TODAY.getUTCMonth() - m, 1));
    for (const [dept, cat, amt, variable] of [["RETAIL", "rent", "4200", false], ["EXEC", "salaries", "21500", false], ["MKT", "marketing", "6800", false], ["COMMERCIAL", "fulfilment & packaging", "2100", true], ["EXEC", "software & services", "900", false]] as const) {
      const paid = m > 0;
      const e = await prisma.expense.create({ data: { organizationId: org.id, date, department: dept, category: cat, isVariableSelling: variable, amount: amt, currency: "USD", dueDate: new Date(date.getTime() + 10 * DAY), paidAt: paid ? new Date(date.getTime() + 9 * DAY) : null, description: `${cat} ${date.toISOString().slice(0, 7)}`, isDemo: true } });
      if (paid) await prisma.cashTransaction.create({ data: { organizationId: org.id, cashAccountId: cash.id, idempotencyKey: `seed-exp-${e.id}`, postedDate: e.paidAt!, amount: `-${amt}`, currency: "USD", category: cat, counterparty: dept, sourceType: "expense", sourceId: e.id, isDemo: true } });
    }
  }
  for (let m = 1; m <= 3; m++) {
    const date = new Date(Date.UTC(TODAY.getUTCFullYear(), TODAY.getUTCMonth() + m, 1));
    for (const [dept, cat, amt] of [["RETAIL", "rent", "4200"], ["EXEC", "salaries", "21500"], ["MKT", "marketing", "7400"]] as const)
      await prisma.expense.create({ data: { organizationId: org.id, date, department: dept, category: cat, amount: amt, currency: "USD", dueDate: new Date(date.getTime() + 10 * DAY), description: `${cat} ${date.toISOString().slice(0, 7)} (scheduled)`, isDemo: true } });
  }
  // budget (approved baseline)
  const bv = await prisma.budgetVersion.create({ data: { organizationId: org.id, name: "FY2026 H2 operating budget (demo)", periodStart: new Date(Date.UTC(TODAY.getUTCFullYear(), 6, 1)), periodEnd: new Date(Date.UTC(TODAY.getUTCFullYear(), 11, 31)), status: "approved", currency: "USD", approvedById: U.ceo } });
  for (const [dept, cat, amt] of [["RETAIL", "rent", "25200"], ["EXEC", "salaries", "126000"], ["MKT", "marketing", "36000"], ["COMMERCIAL", "fulfilment & packaging", "12000"], ["EXEC", "software & services", "6000"]])
    await prisma.budgetLine.create({ data: { budgetVersionId: bv.id, department: dept, category: cat, amount: amt } });

  // documents / contracts with expiry
  for (const d of [
    { name: "Atelier manufacturing agreement 2026", type: "contract", counterparty: "Demia Atelier Yerevan", confidentiality: "restricted", effectiveDate: ago(330), expiryDate: ahead(35), renewalNoticeDays: 60 },
    { name: "Northern Avenue store lease", type: "contract", counterparty: "Northern Avenue Properties", confidentiality: "finance", effectiveDate: ago(700), expiryDate: ahead(395), renewalNoticeDays: 90 },
    { name: "OEKO-TEX certificate — silk CDC", type: "certificate", counterparty: "Como mill", confidentiality: "internal", effectiveDate: ago(325), expiryDate: ahead(40), renewalNoticeDays: 30 },
    { name: "DEMIA brand guidelines v1", type: "brand", counterparty: null, confidentiality: "internal", effectiveDate: ago(60), expiryDate: null, renewalNoticeDays: null },
  ]) await prisma.document.create({ data: { organizationId: org.id, ownerId: U.ceo, isDemo: true, ...d } });

  // decision journal
  await prisma.decision.create({ data: { organizationId: org.id, title: "Markdown 20% on FW26 tops at week 10", hypothesis: "A targeted 20% markdown on slow FW26 tops clears residual stock before SS27 without hurting core trousers.", selectedAction: "20% online markdown on 4 tops for 3 weeks", alternatives: "Hold price; transfer to store; bundle with trousers", baseline: "Sell-through 48% at week 10", target: "Sell-through ≥ 70% by season end", ownerId: U.merchandiser, reviewDate: ahead(21), entityType: "collection", entityId: cols["FW26-MAIN"] } });

  // stock count adjustment pending approval
  const someSku = styleIds["DM-TP-105"].skus.find((s) => s.size === "M")!;
  await svc.inv.requestAdjustment(merch, { skuId: someSku.id, locationId: locs["WH-YVN"], quantity: -2, reason: "Cycle count found 2 fewer units" });

  // alerts derived from data
  await prisma.alert.create({ data: { organizationId: org.id, ruleKey: "contract_renewal", dedupeKey: "contract:atelier-2026", severity: "warning", title: "Atelier agreement expires in 35 days", detail: "Renewal notice period (60 days) has started.", href: "/documents" } });
  await prisma.alert.create({ data: { organizationId: org.id, ruleKey: "connector_status", dedupeKey: "connector:shop", severity: "info", title: "No commerce connector is connected", detail: "Sales shown are synthetic demo orders imported through the CSV path. Connect a store or POS to replace them.", href: "/settings" } });

  const counts = { styles: await prisma.style.count({ where: { organizationId: org.id } }), skus: await prisma.sku.count({ where: { organizationId: org.id } }), orders: await prisma.salesOrder.count({ where: { organizationId: org.id } }), movements: await prisma.inventoryMovement.count({ where: { organizationId: org.id } }) };
  console.log("Seeded Demia Demo", counts);
  console.log(`Demo logins (password "${DEMO_PASSWORD}"): ceo@demia.demo, creative@demia.demo, designer@demia.demo, production@demia.demo, merch@demia.demo, finance@demia.demo, store@demia.demo, admin@demia.demo`);
}
main().then(() => prisma.$disconnect()).catch(async (e) => { console.error(e); await prisma.$disconnect(); process.exit(1); });
