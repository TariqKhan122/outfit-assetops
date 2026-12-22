export class ApiError extends Error {
  constructor(
    public readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

export async function requestJson<T>(
  path: string,
  options?: RequestInit,
): Promise<T> {
  const response = await fetch(`/api/v1${path}`, {
    ...options,
    cache: "no-store",
    headers: options?.body ? { "Content-Type": "application/json" } : undefined,
  });
  if (!response.ok) {
    const body = (await response.json().catch(() => ({}))) as {
      message?: string;
    };
    throw new ApiError(
      response.status,
      response.status === 401
        ? "Your session expired. Sign in again."
        : (body.message ?? "The request failed."),
    );
  }
  return (response.status === 204 ? undefined : await response.json()) as T;
}

export function sendJson<T>(path: string, method: string, data?: unknown) {
  return requestJson<T>(path, {
    method,
    body: data === undefined ? undefined : JSON.stringify(data),
  });
}

export function describeError(error: unknown) {
  return error instanceof ApiError
    ? error.message
    : "The server could not be reached.";
}
