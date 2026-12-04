// Optional sub-path deployment (e.g. braind.am/demia-os). Next prefixes <Link>, redirect() and router calls itself;
// plain <a>, <form action>, CSS urls and next/image `src` need this helper.
export const BASE_PATH = process.env.NEXT_PUBLIC_BASE_PATH ?? "";
export const withBase = <T extends string | null | undefined>(p: T): T => (typeof p === "string" && p.startsWith("/") && !p.startsWith("//") ? (BASE_PATH + p) as T : p);
