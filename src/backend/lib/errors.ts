import { ErrorCode } from "@/shared/errors";

import { apiError, type ApiError, type Violation } from "./responses";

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

export const conflict = (message: string, violations?: Violation[]): AppError =>
  new AppError(
    409,
    ErrorCode.CONFLICT,
    message,
    violations ? { violations } : undefined
  );

export const forbidden = (message = "Forbidden"): AppError =>
  new AppError(403, ErrorCode.FORBIDDEN, message);

export const badRequest = (
  message: string,
  violations?: Violation[]
): AppError =>
  new AppError(
    400,
    ErrorCode.VALIDATION_FAILED,
    message,
    violations ? { violations } : undefined
  );

export const payloadTooLarge = (
  message = "Payload too large",
  violations?: Violation[]
): AppError =>
  new AppError(
    413,
    ErrorCode.PAYLOAD_TOO_LARGE,
    message,
    violations ? { violations } : undefined
  );

export const unsupportedMedia = (
  message = "Unsupported media type",
  violations?: Violation[]
): AppError =>
  new AppError(
    415,
    ErrorCode.UNSUPPORTED_MEDIA,
    message,
    violations ? { violations } : undefined
  );
