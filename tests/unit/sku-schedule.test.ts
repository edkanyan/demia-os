import { describe, expect, it } from "vitest";
import { buildSkuMatrix, validateSizeCurve } from "@/domain/sku";
import { propagateForecast, wouldCreateCycle, weightedProgress } from "@/domain/schedule";

describe("SKU matrix", () => {
  it("3 colorways × 5 sizes = 15 unique SKUs", () => {
    const m = buildSkuMatrix({ styleCode: "DM-TP-001", colorways: [{ code: "BLK" }, { code: "IVR" }, { code: "MOC" }], sizes: ["XS", "S", "M", "L", "XL"].map((code) => ({ code })) });
    expect(m).toHaveLength(15);
    expect(new Set(m.map((x) => x.code)).size).toBe(15);
  });
  it("size curve must total 100%", () => {
    expect(validateSizeCurve([10, 20, 30, 25, 15])).toBe(true);
    expect(validateSizeCurve([10, 20, 30, 25])).toBe(false);
  });
});

describe("schedule", () => {
  const d = (s: string) => new Date(s + "T00:00:00Z");
  it("rejects circular dependency", () => {
    const deps = [{ predecessorId: "a", successorId: "b", lagDays: 0 }, { predecessorId: "b", successorId: "c", lagDays: 0 }];
    expect(wouldCreateCycle(deps, "c", "a")).toBe(true);
    expect(wouldCreateCycle(deps, "a", "c")).toBe(false);
    expect(wouldCreateCycle(deps, "a", "a")).toBe(true);
  });
  it("delaying a milestone pushes dependent forecasts; external commitments flagged not moved", () => {
    const tasks = [
      { id: "sample", forecastStart: d("2027-01-01"), forecastEnd: d("2027-01-20"), durationDays: 20 },
      { id: "po", forecastStart: d("2027-01-15"), forecastEnd: d("2027-01-16"), durationDays: 2 },
      { id: "launch", forecastStart: d("2027-01-17"), forecastEnd: d("2027-01-17"), durationDays: 1, isExternalCommitment: true },
    ];
    const deps = [{ predecessorId: "sample", successorId: "po", lagDays: 0 }, { predecessorId: "po", successorId: "launch", lagDays: 0 }];
    const r = propagateForecast(tasks, deps);
    const po = r.tasks.find((t) => t.id === "po")!;
    expect(po.forecastStart.toISOString().slice(0, 10)).toBe("2027-01-21");
    expect(po.forecastEnd.toISOString().slice(0, 10)).toBe("2027-01-22");
    expect(r.changed).toEqual(["po"]);
    expect(r.conflicts[0].taskId).toBe("launch");
  });
  it("weighted progress", () => {
    expect(weightedProgress([{ weight: 3, status: "done" }, { weight: 1, status: "todo" }])).toBe(0.75);
    expect(weightedProgress([])).toBeNull();
  });
});
