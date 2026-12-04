// Create / edit forms for materials and suppliers (shared by the list pages).
import type { Material, Supplier } from "@prisma/client";
import { Field, inputCls } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { createMaterialAction, createSupplierAction, updateMaterialAction, updateSupplierAction } from "@/app/actions";

export function MaterialForm({ m }: { m?: Material }) {
  return (
    <ActionForm action={m ? updateMaterialAction : createMaterialAction} className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4" resetOnSuccess={!m}>
      {m && <input type="hidden" name="id" value={m.id} />}
      <Field label="Code"><input name="code" required defaultValue={m?.code} placeholder="SILK-CDC" className={inputCls} /></Field>
      <Field label="Name"><input name="name" required defaultValue={m?.name} className={inputCls} /></Field>
      <Field label="Type"><select name="type" defaultValue={m?.type ?? "fabric"} className={inputCls}>{["fabric", "trim", "label", "packaging"].map((x) => <option key={x} value={x}>{x}</option>)}</select></Field>
      <Field label="Unit"><select name="uom" defaultValue={m?.uom ?? "m"} className={inputCls}>{["m", "kg", "pcs"].map((x) => <option key={x} value={x}>{x}</option>)}</select></Field>
      <Field label="Composition"><input name="composition" defaultValue={m?.composition ?? ""} placeholder="100% silk" className={inputCls} /></Field>
      <Field label="Weight (gsm)"><input name="gsm" type="number" min={0} defaultValue={m?.gsm ?? ""} className={inputCls} /></Field>
      <Field label="Width (cm)"><input name="widthCm" type="number" min={0} defaultValue={m?.widthCm ?? ""} className={inputCls} /></Field>
      <Field label="Origin / colour ref"><input name="colorRef" defaultValue={m?.colorRef ?? ""} className={inputCls} /></Field>
      <Field label="Certifications" hint="Comma separated"><input name="certifications" defaultValue={m?.certifications.join(", ") ?? ""} placeholder="GOTS, OEKO-TEX" className={inputCls} /></Field>
      <Field label="Swatch colour"><input type="color" name="swatchHex" defaultValue={m?.swatchHex ?? "#cccccc"} className="h-10 w-full rounded-xl" /></Field>
      <div className="flex items-end gap-4 sm:col-span-2">
        {m && <label className="flex h-10 items-center gap-2 text-[13px]"><input type="checkbox" name="archive" /> Archive</label>}
        <Submit variant={m ? "secondary" : "primary"}>{m ? "Save" : "Add material"}</Submit>
      </div>
    </ActionForm>
  );
}

export function SupplierForm({ s, currency }: { s?: Supplier; currency: string }) {
  return (
    <ActionForm action={s ? updateSupplierAction : createSupplierAction} className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4" resetOnSuccess={!s}>
      {s && <input type="hidden" name="id" value={s.id} />}
      <Field label="Code"><input name="code" required defaultValue={s?.code} placeholder="SUP-01" className={inputCls} /></Field>
      <Field label="Legal name"><input name="legalName" required defaultValue={s?.legalName} className={inputCls} /></Field>
      <Field label="Country" hint="2 letters, e.g. AM"><input name="country" maxLength={2} defaultValue={s?.country ?? ""} className={inputCls} /></Field>
      <Field label="Currency"><input name="currency" maxLength={3} required defaultValue={s?.currency ?? currency} className={inputCls} /></Field>
      <Field label="MOQ (units)"><input name="moqUnits" type="number" min={0} defaultValue={s?.moqUnits ?? ""} className={inputCls} /></Field>
      <Field label="Lead time (days)"><input name="leadTimeDays" type="number" min={0} defaultValue={s?.leadTimeDays ?? ""} className={inputCls} /></Field>
      <Field label="Payment terms"><input name="paymentTerms" defaultValue={s?.paymentTerms ?? ""} placeholder="30% deposit, 70% before ship" className={inputCls} /></Field>
      <Field label="Incoterm"><input name="incoterm" defaultValue={s?.incoterm ?? ""} placeholder="EXW" className={inputCls} /></Field>
      <Field label="Contact email"><input name="contactEmail" type="email" defaultValue={s?.contactEmail ?? ""} className={inputCls} /></Field>
      <div className="sm:col-span-2"><Field label="Capabilities" hint="Comma separated"><input name="capabilities" defaultValue={s?.capabilities.join(", ") ?? ""} placeholder="cut & sew, knitwear" className={inputCls} /></Field></div>
      <div className="flex items-end gap-4">
        {s && <label className="flex h-10 items-center gap-2 text-[13px]"><input type="checkbox" name="isActive" defaultChecked={s.isActive} /> Active</label>}
        <Submit variant={s ? "secondary" : "primary"}>{s ? "Save" : "Add supplier"}</Submit>
      </div>
    </ActionForm>
  );
}
