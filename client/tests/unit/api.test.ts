import { afterEach, describe, expect, it, vi } from 'vitest';
import { api, ApiError, errorMessage, getToken, onUnauthorized, setToken } from '../../src/lib/api';

const json = (status: number, body: unknown) =>
  new Response(body === undefined ? null : JSON.stringify(body), { status, headers: body === undefined ? {} : { 'content-type': 'application/json' } });

function mockFetch(...responses: (Response | Error)[]) {
  const fn = vi.fn<typeof fetch>();
  for (const r of responses) {
    if (r instanceof Error) fn.mockRejectedValueOnce(r);
    else fn.mockResolvedValueOnce(r);
  }
  vi.stubGlobal('fetch', fn);
  return fn;
}

afterEach(() => vi.unstubAllGlobals());

describe('api client (NFR-5.2)', () => {
  it('sends JSON with the stored bearer token', async () => {
    setToken('tok-123');
    const f = mockFetch(json(200, { ok: true }));
    expect(await api.post('/jobs', { a: 1 })).toEqual({ ok: true });
    const [url, init] = f.mock.calls[0]!;
    expect(url).toBe('/api/jobs');
    expect(init!.method).toBe('POST');
    expect(init!.body).toBe('{"a":1}');
    expect(init!.headers).toMatchObject({ Authorization: 'Bearer tok-123', 'Content-Type': 'application/json' });
  });

  it('omits the Authorization header when signed out', async () => {
    const f = mockFetch(json(200, {}));
    await api.get('/public/shop');
    expect(f.mock.calls[0]![1]!.headers).not.toHaveProperty('Authorization');
  });

  it('builds query strings and skips empty values', async () => {
    const f = mockFetch(json(200, {}));
    await api.get('/jobs', { status: 'in_repair', search: '', mechanicId: undefined, page: 2, open: false, x: null });
    expect(f.mock.calls[0]![0]).toBe('/api/jobs?status=in_repair&page=2&open=false');
  });

  it('turns error envelopes into ApiError with per-field messages', async () => {
    mockFetch(json(422, { error: { message: 'Please correct the highlighted fields.', code: 'VALIDATION_ERROR', fields: { email: 'Enter a valid email address' } } }));
    const err = await api.post('/auth/register', {}).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ApiError);
    expect(err).toMatchObject({ status: 422, code: 'VALIDATION_ERROR', fields: { email: 'Enter a valid email address' } });
  });

  it('gives a friendly message for server errors without a JSON body', async () => {
    mockFetch(new Response('<html>Bad gateway</html>', { status: 502, headers: { 'content-type': 'text/html' } }));
    await expect(api.get('/jobs')).rejects.toMatchObject({ status: 502, message: 'The server ran into a problem. Please try again.' });
  });

  it('reports network failures as a NETWORK ApiError', async () => {
    mockFetch(new TypeError('Failed to fetch'));
    await expect(api.get('/jobs')).rejects.toMatchObject({ status: 0, code: 'NETWORK' });
  });

  it('returns undefined for 204 No Content', async () => {
    mockFetch(new Response(null, { status: 204 }));
    expect(await api.delete('/x')).toBeUndefined();
  });

  it('ends the session everywhere on a 401 for a signed-in user, but not for a failed login', async () => {
    const listener = vi.fn();
    const off = onUnauthorized(listener);
    setToken('expired');
    mockFetch(json(401, { error: { message: 'expired', code: 'TOKEN_EXPIRED' } }), json(401, { error: { message: 'bad creds', code: 'INVALID_CREDENTIALS' } }));
    await api.get('/jobs').catch(() => undefined);
    expect(listener).toHaveBeenCalledTimes(1);
    await api.post('/auth/login', {}).catch(() => undefined);
    expect(listener).toHaveBeenCalledTimes(1);
    off();
  });

  it('stores and clears the token', () => {
    setToken('abc');
    expect(getToken()).toBe('abc');
    setToken(null);
    expect(getToken()).toBeNull();
  });

  it('never shows raw error text to users', () => {
    expect(errorMessage(new ApiError('Plate already registered', 409))).toBe('Plate already registered');
    expect(errorMessage(new Error('TypeError: x is undefined at foo.js:12'))).toBe('Something went wrong. Please try again.');
    expect(errorMessage('weird')).toBe('Something went wrong. Please try again.');
  });
});
