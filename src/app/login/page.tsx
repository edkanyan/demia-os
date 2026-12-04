import { withBase } from "@/lib/base";
import { redirect } from "next/navigation";
import { getActor } from "@/server/session";
import { DemiaLogo } from "@/components/logo";
import { LoginForm } from "./login-form";

export const metadata = { title: "Sign in" };
export default async function LoginPage() {
  if (await getActor()) redirect("/");
  const demo = process.env.DEMIA_SHOW_DEMO_LOGINS !== "false";
  return (
    <div className="grid min-h-screen lg:grid-cols-[1.1fr_1fr]">
      <div className="relative hidden overflow-hidden bg-ink lg:block">
        <div className="absolute inset-0 grid grid-cols-3 gap-[2px] opacity-90">
          {["ani", "gohar", "gayane"].map((p) => <div key={p} className="bg-cover bg-top" style={{ backgroundImage: `url(${withBase(`/brand/products/${p}.jpg`)})` }} />)}
        </div>
        <div className="absolute inset-0 bg-gradient-to-t from-black/70 via-black/10 to-black/30" />
        <div className="absolute inset-x-0 bottom-0 p-12 text-paper">
          <div className="text-[11px] tracking-[.2em] uppercase opacity-80">Company operating system</div>
          <h1 className="mt-3 max-w-lg text-[44px] leading-[1.02] font-normal tracking-[-0.02em]">Everyday luxury, run with precision.</h1>
        </div>
        <div className="absolute top-10 left-12 text-paper"><DemiaLogo className="h-7 w-auto" /></div>
      </div>
      <div className="flex items-center justify-center bg-paper px-6 py-16">
        <div className="w-full max-w-[380px]">
          <div className="mb-10 lg:hidden"><DemiaLogo className="h-7 w-auto" /></div>
          <h2 className="text-[28px] font-semibold tracking-[-0.02em]">Sign in to DEMIA OS</h2>
          <p className="mt-2 text-[14px] text-mute">Use your company account.</p>
          <LoginForm />
          {demo && (
            <div className="mt-10 rounded-2xl bg-stone p-4 text-[12.5px] text-mute">
              <div className="mb-1 font-semibold text-ink">Demo workspace</div>
              {process.env.DEMO_PASSWORD ? "Use the shared password you were given, with any role:" : <>Password <code className="rounded bg-paper px-1">demia-demo-2026</code> for any role:</>} ceo@, creative@, designer@, production@, merch@, finance@, store@, admin@ <span className="whitespace-nowrap">…demia.demo</span>. All records are synthetic and labelled DEMO.
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
