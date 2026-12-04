import { describe, expect, it } from "vitest";
import * as K from "@/domain/kpi";
import { D } from "@/lib/money";

describe("PRD finance fixtures (pp.20, 38)", () => {
  it("price 120, 20% discount, landed 32, variable 8 → contribution 56", () => {
    const u = K.unitEconomics({ price: 120, discountPct: "0.2", landedCost: 32, variableSellingCost: 8 });
    expect(u.netPrice.toString()).toBe("96");
    expect(u.grossProfit.toString()).toBe("64");
    expect(u.grossMargin!.times(100).toFixed(2)).toBe("66.67");
    expect(u.contribution.toString()).toBe("56");
  });
  it("480 units → 26,880; minus 2,000 fixed → 24,880; 120 unsold at cost 32 → 3,840", () => {
    const total = D(56).times(480);
    expect(total.toString()).toBe("26880");
    expect(total.minus(2000).toString()).toBe("24880");
    expect(D(32).times(120).toString()).toBe("3840");
  });
  it("break-even units", () => {
    expect(K.breakEvenUnits(2000, 56)!.toString()).toBe("36");
    expect(K.breakEvenUnits(2000, 0)).toBeNull();
  });
});

describe("cross-cutting rules", () => {
  it("undefined denominator returns N/A (null), not zero", () => {
    expect(K.safeDiv(10, 0)).toBeNull();
    expect(K.grossMargin(0, 0)).toBeNull();
    expect(K.conversion(5, null)).toBeNull();
    expect(K.conversion(5, 0)).toBeNull();
    expect(K.conversion(5, 100)!.toString()).toBe("0.05");
  });
  it("weighted margin differs from naive average", () => {
    const items = [{ netSales: 1000, cogs: 500 }, { netSales: 100, cogs: 90 }];
    expect(K.weightedMargin(items)!.toFixed(4)).toBe("0.4636");
    // naive average would be (0.5+0.1)/2 = 0.3
  });
  it("decimal arithmetic avoids float error", () => {
    expect(D("0.1").plus("0.2").toString()).toBe("0.3");
  });
});

describe("sales", () => {
  const lines = [
    { quantity: 2, unitPrice: 120, discount: 48, unitCost: 32, returnedQty: 1, restockedQty: 1 },
    { quantity: 1, unitPrice: 50, discount: 0, unitCost: 20 },
  ];
  it("net sales pro-rates returns and excludes tax", () => {
    // line1 net = 240-48 = 192, one of two returned → 96; line2 = 50
    expect(K.netSales(lines).toString()).toBe("146");
  });
  it("COGS reverses restocked returns", () => {
    expect(K.cogs(lines).toString()).toBe("52");
  });
  it("AOV", () => expect(K.aov(146, 2)!.toString()).toBe("73"));
});

describe("inventory & buying", () => {
  it("available = sellable − reservations", () => expect(K.available(10, 3)).toBe(7));
  it("sell-through", () => expect(K.sellThrough(30, 50, 50)!.toString()).toBe("0.3"));
  it("OTB at cost", () =>
    expect(K.openToBuy({ plannedEndingStock: 5000, plannedCogs: 12000, beginningStock: 6000, committedReceipts: 4000 }).toString()).toBe("7000"));
  it("GMROI and turnover", () => {
    expect(K.gmroi(6400, 3200)!.toString()).toBe("2");
    expect(K.turnover(3200, 1600)!.toString()).toBe("2");
  });
  it("reorder rounds to pack and MOQ, never negative", () => {
    expect(K.suggestedReorder({ weeklyDemand: 10, leadTimeWeeks: 4, safetyStock: 10, inventoryPosition: 20, packSize: 6 })).toBe(30);
    expect(K.suggestedReorder({ weeklyDemand: 1, leadTimeWeeks: 1, safetyStock: 0, inventoryPosition: 100 })).toBe(0);
    expect(K.suggestedReorder({ weeklyDemand: 5, leadTimeWeeks: 2, safetyStock: 0, inventoryPosition: 0, moq: 50 })).toBe(50);
  });
});

describe("cash", () => {
  it("13-week projection chains opening → closing and finds trough", () => {
    const r = K.cashProjection(1000, [
      { week: 0, amount: 500, kind: "actual" },
      { week: 1, amount: -1200, kind: "committed" },
      { week: 2, amount: 300, kind: "estimated" },
    ]);
    expect(r.weeks).toHaveLength(13);
    expect(r.weeks[0].closing.toString()).toBe("1500");
    expect(r.weeks[1].opening.toString()).toBe("1500");
    expect(r.weeks[1].closing.toString()).toBe("300");
    expect(r.weeks[2].closing.toString()).toBe("600");
    expect(r.trough).toEqual({ week: 1, closing: D(300) });
  });
  it("budget variance & uncommitted budget", () => {
    expect(K.budgetVariance(120, 100).toString()).toBe("20");
    expect(K.uncommittedBudget(1000, 300, 200).toString()).toBe("500");
  });
});

describe("operations & marketing", () => {
  it("WAPE", () => expect(K.wape([{ forecast: 10, actual: 8 }, { forecast: 5, actual: 7 }])!.toFixed(4)).toBe("0.2667"));
  it("ROAS / MER / CAC", () => {
    expect(K.roas(500, 100)!.toString()).toBe("5");
    expect(K.mer(1000, 0)).toBeNull();
    expect(K.cac(300, 3)!.toString()).toBe("100");
  });
});
