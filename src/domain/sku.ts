// SKU matrix generation (PRD p.8): style × colorway × size → unique SKU codes.
export interface MatrixInput {
  styleCode: string;
  colorways: { code: string }[];
  sizes: { code: string }[];
}
export function skuCode(styleCode: string, colorCode: string, sizeCode: string) {
  return `${styleCode}-${colorCode}-${sizeCode}`.toUpperCase().replace(/\s+/g, "");
}
export function buildSkuMatrix(i: MatrixInput) {
  const out: { colorCode: string; sizeCode: string; code: string }[] = [];
  for (const c of i.colorways) for (const s of i.sizes) out.push({ colorCode: c.code, sizeCode: s.code, code: skuCode(i.styleCode, c.code, s.code) });
  const codes = new Set(out.map((o) => o.code));
  if (codes.size !== out.length) throw new Error("SKU matrix produced duplicate codes");
  return out;
}
/** Validate a size curve: percentages must total exactly 100. */
export function validateSizeCurve(pcts: number[]) {
  const total = pcts.reduce((a, b) => a + b, 0);
  return Math.abs(total - 100) < 1e-9;
}
