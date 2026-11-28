export interface MemoryCall {
  method: string;
  path: string;
  credentials: RequestCredentials | undefined;
  body: unknown;
}

export interface MemoryResponse {
  status?: number;
  body?: unknown;
}

export interface MemoryFetch {
  fetch: (path: string, init: RequestInit) => Promise<Response>;
  calls: MemoryCall[];
}

/**
 * Fake fetch that records every call and answers with a scripted response.
 * Lets the host port's contract suite run without a network: this is the
 * in-memory adapter half of the port/adapter seam (src/host-port.ts).
 */
export function createMemoryFetch(handler: (call: MemoryCall) => MemoryResponse): MemoryFetch {
  const calls: MemoryCall[] = [];
  const fetch = async (path: string, init: RequestInit = {}): Promise<Response> => {
    const call: MemoryCall = {
      method: init.method ?? "GET",
      path,
      credentials: init.credentials,
      body: typeof init.body === "string" ? JSON.parse(init.body) : undefined,
    };
    calls.push(call);
    const { status = 200, body = null } = handler(call);
    return {
      ok: status >= 200 && status < 300,
      status,
      statusText: status === 200 ? "OK" : "Error",
      json: async () => body,
    } as Response;
  };
  return { fetch, calls };
}
