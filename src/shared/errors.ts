export class ServiceError extends Error {
  readonly status: number;
  readonly code: string;
  readonly fields?: Record<string, string>;

  constructor(
    status: number,
    code: string,
    message: string,
    fields?: Record<string, string>,
  ) {
    super(message);
    this.name = "ServiceError";
    this.status = status;
    this.code = code;
    this.fields = fields;
  }
}

export function validationError(fields: Record<string, string>): ServiceError {
  return new ServiceError(
    400,
    "VALIDATION_ERROR",
    "The submitted data is invalid.",
    fields,
  );
}

export const unauthorizedError = () =>
  new ServiceError(401, "UNAUTHENTICATED", "Authentication is required.");

export const notFoundError = () =>
  new ServiceError(404, "NOT_FOUND", "The requested resource was not found.");
