import { createApiClient } from "@budget/api-client";

export const api = createApiClient();

export class ApiError extends Error {
  /** HTTP status, or 0 when the server could not be reached. */
  readonly status: number;
  /** The server's short name for what went wrong, such as "password_needed". */
  readonly code?: string;

  constructor(status: number, message: string, code?: string) {
    super(message);
    this.status = status;
    this.code = code;
  }

  /** The server understood and said no, so trying again won't help. */
  get refused() {
    return this.status >= 400 && this.status < 500 && ![401, 408, 429].includes(this.status);
  }
}

/** Returns the data, or throws an ApiError with a message fit to show. */
export async function unwrap<T>(
  request: Promise<{ data?: T; error?: unknown; response: Response }>,
): Promise<T> {
  const { data, error, response } = await request.catch(() => {
    throw new ApiError(0, "Can't reach the server. Check your connection and try again.");
  });
  if (response.ok) return data as T;
  const message =
    typeof error === "object" && error && "message" in error && typeof error.message === "string"
      ? error.message
      : response.status === 422
        ? "Some details aren't valid. Check them and try again."
        : "The server isn't responding properly. Try again in a moment.";
  const code =
    typeof error === "object" && error && "code" in error && typeof error.code === "string"
      ? error.code
      : undefined;
  throw new ApiError(response.status, message, code);
}
