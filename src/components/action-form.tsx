"use client";
import { useActionState, useEffect, useRef, type ReactNode } from "react";
import { useFormStatus } from "react-dom";
import type { ActionState } from "@/app/actions";
import { btn } from "./ui";

export function Submit({ children, variant = "primary", confirm }: { children: ReactNode; variant?: keyof typeof btn; confirm?: string }) {
  const { pending } = useFormStatus();
  return (
    <button type="submit" className={btn[variant]} disabled={pending} onClick={(e) => { if (confirm && !window.confirm(confirm)) e.preventDefault(); }}>
      {pending ? <span className="inline-block h-3.5 w-3.5 animate-spin rounded-full border-2 border-current border-r-transparent" aria-hidden /> : null}
      {children}
    </button>
  );
}

/** Form bound to a server action; shows the result inline (success or the precise validation reason). */
export function ActionForm({ action, children, className, resetOnSuccess }: { action: (s: ActionState, fd: FormData) => Promise<ActionState>; children: ReactNode; className?: string; resetOnSuccess?: boolean }) {
  const [state, formAction] = useActionState(action, null);
  const ref = useRef<HTMLFormElement>(null);
  useEffect(() => { if (state?.ok && resetOnSuccess) ref.current?.reset(); }, [state, resetOnSuccess]);
  return (
    <form ref={ref} action={formAction} className={className}>
      {children}
      {state && (
        <p role="status" aria-live="polite" className={`mt-3 rounded-xl px-3 py-2 text-[12.5px] ${state.ok ? "bg-ok-bg text-ok" : "bg-bad-bg text-bad"}`}>
          {state.ok ? "✓ " : "✕ "}{state.message}
        </p>
      )}
    </form>
  );
}
