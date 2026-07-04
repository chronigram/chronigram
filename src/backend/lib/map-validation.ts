import type { ValidationError } from "elysia";

import type { Violation } from "./responses";

const toField = (path: string) => path.replace(/^\//, "").replace(/\//g, ".");

export function mapElysiaValidation(err: ValidationError): Violation[] {
  const root = err.all[0];
  const required = root?.schema?.required;

  if (
    root &&
    (root.value === null || typeof root.value !== "object") &&
    Array.isArray(required)
  ) {
    return required.map((field: string) => ({
      field,
      message: "is required"
    }));
  }

  return err.all.map(ve => ({
    field: toField(ve.path),
    message:
      typeof ve.schema.error === "string"
        ? ve.schema.error
        : ve.summary || "is invalid"
  }));
}
