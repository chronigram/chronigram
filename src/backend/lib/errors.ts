import { ErrorCode } from "@/shared/errors";

import { apiError, type ApiError } from "./responses";

// Thrown from services to short-circuit a request with a specific status + apiError body
export class AppError extends Error {
  readonly status: number;
  readonly body: ApiError;

  constructor(
    status: number,
    code: ErrorCode | string,
    message: string,
    extra?: Partial<Pick<ApiError, "violations">>
  ) {
    super(message);
    this.name = "AppError";
    this.status = status;
    this.body = apiError(code, message, extra);
  }
}

export const toApiError = (e: AppError): AppError => e;

export const notFound = (message = "Resource not found"): AppError =>
  new AppError(404, ErrorCode.NOT_FOUND, message);

export const conflict = (message: string): AppError =>
  new AppError(409, ErrorCode.CONFLICT, message);

export const forbidden = (message = "Forbidden"): AppError =>
  new AppError(403, ErrorCode.FORBIDDEN, message);

export const badRequest = (message: string): AppError =>
  new AppError(400, ErrorCode.VALIDATION_FAILED, message);
