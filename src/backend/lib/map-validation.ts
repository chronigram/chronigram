import type { ValidationError } from "elysia";

import type { Violation } from "./responses";

const toField = (path: string): string => {
  const field = path.replace(/^\//, "").replaceAll("/", ".");
  return field && field !== "root" ? field : "root";
};

export function mapElysiaValidation(err: ValidationError): Violation[] {
  return err.all.map(ve => ({
    field: toField(ve.path ?? "root"),
    message: ve.summary || "is invalid"
  }));
}
