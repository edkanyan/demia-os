"use client";
import { useActionState } from "react";
import { loginAction } from "@/app/actions";
import { Submit } from "@/components/action-form";
import { inputCls } from "@/components/ui";

export function LoginForm() {
  const [state, action] = useActionState(loginAction, null);
  return (
    <form action={action} className="mt-8 space-y-4">
      <label className="block"><span className="mb-1.5 block text-[12.5px] font-medium">Email</span><input name="email" type="email" autoComplete="username" required defaultValue="ceo@demia.demo" list="demo-users" className={inputCls} /><datalist id="demo-users">{["ceo", "creative", "designer", "production", "merch", "finance", "store", "admin"].map((r) => <option key={r} value={`${r}@demia.demo`} />)}</datalist></label>
      <label className="block"><span className="mb-1.5 block text-[12.5px] font-medium">Password</span><input name="password" type="password" autoComplete="current-password" required className={inputCls} /></label>
      {state && !state.ok && <p role="alert" className="rounded-xl bg-bad-bg px-3 py-2 text-[12.5px] text-bad">{state.message}</p>}
      <div className="pt-2 [&>button]:h-11 [&>button]:w-full"><Submit>Sign in</Submit></div>
    </form>
  );
}
