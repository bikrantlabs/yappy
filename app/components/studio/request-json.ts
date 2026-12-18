interface ApiError {
  error?: string;
}

export async function requestJson<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, init);
  const body = await response.json() as T & ApiError;

  if (!response.ok) {
    throw new Error(body.error ?? "The request could not be completed.");
  }

  return body;
}

export function formatDate(timestamp: number): string {
  return new Date(timestamp).toLocaleString();
}
