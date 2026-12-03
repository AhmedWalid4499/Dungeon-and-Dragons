export class ApiError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

async function request<T>(method: string, url: string, body?: unknown): Promise<T> {
  const res = await fetch(`/api${url}`, {
    method,
    credentials: 'same-origin',
    headers: body !== undefined ? { 'Content-Type': 'application/json' } : undefined,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  let data: any = null;
  try {
    data = await res.json();
  } catch {
    /* empty */
  }
  if (!res.ok) throw new ApiError(res.status, data?.error || `Request failed (${res.status})`);
  return data as T;
}

export const api = {
  get: <T>(url: string) => request<T>('GET', url),
  post: <T>(url: string, body?: unknown) => request<T>('POST', url, body ?? {}),
  patch: <T>(url: string, body?: unknown) => request<T>('PATCH', url, body ?? {}),
  put: <T>(url: string, body?: unknown) => request<T>('PUT', url, body ?? {}),
  del: <T>(url: string) => request<T>('DELETE', url),
  /** POST JSON and get a file back (e.g. a voice preview). */
  postBlob: async (url: string, body: unknown): Promise<Blob> => {
    const res = await fetch(`/api${url}`, { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    if (!res.ok) {
      const data: any = await res.json().catch(() => null);
      throw new ApiError(res.status, data?.error || `Request failed (${res.status})`);
    }
    return res.blob();
  },
  /** Upload a file as the raw request body. */
  upload: async <T>(url: string, file: Blob): Promise<T> => {
    const res = await fetch(`/api${url}`, { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': file.type || 'application/octet-stream' }, body: file });
    const data: any = await res.json().catch(() => null);
    if (!res.ok) throw new ApiError(res.status, data?.error || `Upload failed (${res.status})`);
    return data as T;
  },
};

export const errMsg = (e: unknown) => (e instanceof Error ? e.message : 'Something went wrong.');
