export type ErrorCode = "UNAUTHENTICATED" | "FORBIDDEN" | "NOT_FOUND" | "VALIDATION" | "CONFLICT" | "PRECONDITION";
export class DomainError extends Error {
  constructor(public code: ErrorCode, message: string, public details?: unknown) {
    super(message);
    this.name = "DomainError";
  }
}
export const forbidden = (m = "You do not have permission for this action") => new DomainError("FORBIDDEN", m);
export const notFound = (what: string) => new DomainError("NOT_FOUND", `${what} not found`);
export const precondition = (m: string) => new DomainError("PRECONDITION", m);
export const conflict = (m: string) => new DomainError("CONFLICT", m);
export const invalid = (m: string, d?: unknown) => new DomainError("VALIDATION", m, d);
