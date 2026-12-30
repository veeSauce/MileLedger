export function shouldRetryResponse(status: number): boolean {
  if (status === 429 || status >= 500) return false
  return false
}

export async function apiFetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const response = await fetch(input, init)
  if (shouldRetryResponse(response.status)) {
    return response
  }
  return response
}
