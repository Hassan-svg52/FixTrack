import { describe, expect, it } from 'vitest';
import { buildOpenApi, discoverRoutes } from '../../src/docs/openapi.js';
import { ROUTE_DOCS } from '../../src/docs/routeDocs.js';

type Op = { summary: string; security: unknown[]; responses: Record<string, unknown>; requestBody?: { content: Record<string, { schema: { required?: string[] } }> }; 'x-roles': string[]; parameters?: { name: string; in: string }[] };
const spec = buildOpenApi() as { openapi: string; paths: Record<string, Record<string, Op>> };
const op = (path: string, method: string) => spec.paths[path]![method]!;

describe('generated OpenAPI document', () => {
  it('documents every mounted route, and only those', () => {
    const keys = discoverRoutes().map((r) => r.key);
    expect(keys.filter((k) => !ROUTE_DOCS[k]), 'routes missing from ROUTE_DOCS').toEqual([]);
    expect(Object.keys(ROUTE_DOCS).filter((k) => !keys.includes(k)), 'stale ROUTE_DOCS entries').toEqual([]);
    expect(new Set(keys).size).toBe(keys.length);
  });

  it('is OpenAPI 3.1 with a bearer-JWT scheme', () => {
    expect(spec.openapi).toBe('3.1.0');
    expect(JSON.stringify(spec)).toContain('"bearerAuth":{"type":"http","scheme":"bearer","bearerFormat":"JWT"}');
  });

  it('marks public routes as needing no token and everything else as bearer-protected with a 401', () => {
    for (const [path, methods] of Object.entries(spec.paths)) {
      for (const [method, o] of Object.entries(methods)) {
        const isPublic = o.security.length === 0;
        expect(isPublic ? !('401' in o.responses) : '401' in o.responses, `${method} ${path}`).toBe(true);
      }
    }
    const publicOps = Object.entries(spec.paths).flatMap(([p, m]) => Object.entries(m).filter(([, o]) => o.security.length === 0).map(([k]) => `${k.toUpperCase()} ${p}`));
    expect(publicOps.sort()).toEqual([
      'GET /api/health',
      'GET /api/public/shop',
      'POST /api/auth/forgot-password',
      'POST /api/auth/login',
      'POST /api/auth/register',
      'POST /api/auth/reset-password',
    ]);
  });

  it('reads roles from authorize(), including router-level guards', () => {
    expect(op('/api/jobs', 'post')['x-roles']).toEqual(['admin']);
    expect(op('/api/analytics/revenue', 'get')['x-roles']).toEqual(['admin']);
    expect(op('/api/inventory/reports/top-used', 'get')['x-roles']).toEqual(['admin']); // narrowed from router's admin+mechanic
    expect(op('/api/jobs', 'get')['x-roles']).toEqual(['customer', 'mechanic', 'admin']);
    expect('403' in op('/api/jobs', 'post').responses).toBe(true);
    expect('403' in op('/api/jobs', 'get').responses).toBe(false);
  });

  it('builds request bodies and parameters from the Zod schemas', () => {
    const login = op('/api/auth/login', 'post');
    expect(login.requestBody!.content['application/json']!.schema.required).toEqual(['email', 'password']);
    expect(Object.keys(login.responses)).toEqual(expect.arrayContaining(['200', '400', '422', '429']));
    expect(op('/api/jobs/{id}/transition', 'post').parameters).toEqual([expect.objectContaining({ name: 'id', in: 'path' })]);
    expect(op('/api/jobs', 'get').parameters!.map((p) => p.name)).toEqual(expect.arrayContaining(['page', 'limit', 'status', 'search']));
    expect(Object.keys(op('/api/jobs/{id}/photos', 'post').requestBody!.content)).toEqual(['multipart/form-data']);
  });

  it('uses 201 for creation and documents the PDF download as binary', () => {
    expect('201' in op('/api/vehicles', 'post').responses).toBe(true);
    expect(JSON.stringify(op('/api/invoices/{id}/pdf', 'get').responses['200'])).toContain('application/pdf');
  });
});
