import { createApiClient, type User } from "@budget/api-client";
import { queryOptions } from "@tanstack/react-query";

export const api = createApiClient();

export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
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
  throw new ApiError(response.status, message);
}

export const meQuery = queryOptions<User>({
  queryKey: ["me"],
  queryFn: () => unwrap(api.GET("/api/v1/auth/me")),
});
