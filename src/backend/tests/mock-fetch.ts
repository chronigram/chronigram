interface MockFetchCall {
  url: string;
  init?: RequestInit;
}

type MockFetchHandler = (
  url: string,
  init: RequestInit | undefined
) => Response | Promise<Response>;

export function mockFetch(handler: MockFetchHandler): {
  fetchImpl: typeof fetch;
  calls: MockFetchCall[];
} {
  const calls: MockFetchCall[] = [];
  const fetchImpl = (async (
    input: Request | URL | string,
    init?: RequestInit
  ) => {
    const url = input instanceof Request ? input.url : String(input);
    calls.push({ url, init });
    return handler(url, init);
  }) as typeof fetch;

  return { fetchImpl, calls };
}
