import "server-only";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { cache } from "react";
import { actorFromToken, SESSION_COOKIE, type Actor } from "./auth";

export const getActor = cache(async (): Promise<Actor | null> => {
  const c = await cookies();
  return actorFromToken(c.get(SESSION_COOKIE)?.value);
});
export async function requireActor(): Promise<Actor> {
  const a = await getActor();
  if (!a) redirect("/login");
  return a;
}
