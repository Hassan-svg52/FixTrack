import type { Router } from 'express';
import { z, type ZodType } from 'zod';
import { authenticate } from '../middleware/auth.js';
import { photoUpload } from '../middleware/upload.js';
import { apiMounts } from '../routes/index.js';
import { ROUTE_DOCS, type RouteDoc } from './routeDocs.js';

/**
 * Builds the OpenAPI 3.1 document from the live routers.
 *
 * For each route it reads what the code actually enforces: whether
 * `authenticate` runs (bearer auth, 401), which roles `authorize()` allows
 * (403), the Zod schemas the handler validates with (parameters, request body,
 * 422), rate limiting (429) and multipart uploads. Summaries and examples come
 * from ROUTE_DOCS.
 */

type Json = Record<string, unknown>;

interface Marked {
  roles?: string[];
  schemas?: { body?: ZodType; query?: ZodType; params?: ZodType };
  rateLimit?: { name: string; max: number; windowSeconds: number };
}

interface Layer {
  name: string;
  handle: unknown;
  route?: { path: string; methods: Record<string, boolean>; stack: { handle: unknown }[] };
}

export interface DiscoveredRoute {
  /** Key into ROUTE_DOCS, e.g. "GET /jobs/:id". */
  key: string;
  method: string;
  /** Express path under /api, e.g. "/jobs/:id". */
  expressPath: string;
  /** OpenAPI path, e.g. "/api/jobs/{id}". */
  openapiPath: string;
  tag: string;
  authenticated: boolean;
  roles: string[] | null;
  schemas: Marked['schemas'];
  rateLimit?: Marked['rateLimit'];
  multipart: boolean;
}

const ALL_ROLES = ['customer', 'mechanic', 'admin'];

/** Walks each mounted router in order, tracking router-level middleware such as `router.use(authenticate)`. */
export function discoverRoutes(): DiscoveredRoute[] {
  const out: DiscoveredRoute[] = [];
  for (const mount of apiMounts) {
    let authAll = false;
    let rolesAll: string[] | null = null;
    for (const layer of (mount.router as Router & { stack: Layer[] }).stack) {
      if (!layer.route) {
        if (layer.handle === authenticate) authAll = true;
        const r = (layer.handle as Marked).roles;
        if (r) rolesAll = r;
        continue;
      }
      const handlers = layer.route.stack.map((s) => s.handle as Marked & object);
      let roles = rolesAll;
      for (const h of handlers) if (h.roles) roles = h.roles; // innermost authorize() wins, as at runtime
      const method = Object.keys(layer.route.methods)[0]!.toUpperCase();
      const expressPath = mount.path + layer.route.path;
      out.push({
        key: `${method} ${expressPath}`,
        method,
        expressPath,
        openapiPath: '/api' + expressPath.replace(/\/$/, '').replace(/:(\w+)/g, '{$1}'),
        tag: mount.tag,
        authenticated: authAll || handlers.some((h) => h === (authenticate as unknown)),
        roles,
        schemas: handlers.find((h) => h.schemas)?.schemas,
        rateLimit: handlers.find((h) => h.rateLimit)?.rateLimit,
        multipart: handlers.some((h) => h === (photoUpload as unknown)),
      });
    }
  }
  return out;
}

function jsonSchema(schema: ZodType): Json {
  const s = z.toJSONSchema(schema, {
    io: 'input',
    unrepresentable: 'any',
    override(ctx) {
      const def = (ctx.zodSchema as { _zod?: { def?: { type?: string } } })._zod?.def;
      if (def?.type === 'date') Object.assign(ctx.jsonSchema, { type: 'string', format: 'date-time' });
    },
  }) as Json;
  delete s.$schema;
  dropTimeDefaults(s);
  return s;
}

/**
 * Date filters default to a window ending "now" (`default(() => new Date())`). Zod writes the moment the spec was
 * generated into `default`, which made the committed spec change every day; describe the rolling default instead.
 */
function dropTimeDefaults(node: unknown): void {
  if (!node || typeof node !== 'object') return;
  const o = node as Record<string, unknown>;
  if (typeof o.default === 'string' && o.format === 'date-time' && /^\d{4}-\d{2}-\d{2}T/.test(o.default)) {
    delete o.default;
    o.description ??= 'Optional. Defaults to a rolling window relative to the time of the request.';
  }
  for (const v of Object.values(o)) dropTimeDefaults(v);
}

/** Turns a Zod object schema into OpenAPI parameter objects. */
function parametersFrom(schema: ZodType | undefined, where: 'query' | 'path'): Json[] {
  if (!schema) return [];
  const js = jsonSchema(schema) as { properties?: Record<string, Json>; required?: string[] };
  return Object.entries(js.properties ?? {}).map(([name, prop]) => ({
    name,
    in: where,
    required: where === 'path' || (js.required ?? []).includes(name),
    schema: prop,
  }));
}

const errorRef = (description: string, example?: Json) => ({
  description,
  content: { 'application/json': { schema: { $ref: '#/components/schemas/Error' }, ...(example ? { example } : {}) } },
});

function operation(route: DiscoveredRoute, doc: RouteDoc | undefined): Json {
  const roles = route.authenticated ? (route.roles ?? ALL_ROLES) : null;
  const pathParams = route.expressPath.match(/:(\w+)/g)?.map((p) => p.slice(1)) ?? [];
  const params = [
    ...parametersFrom(route.schemas?.params, 'path'),
    ...pathParams
      .filter((p) => !(route.schemas?.params && Object.keys((jsonSchema(route.schemas.params) as { properties?: Json }).properties ?? {}).includes(p)))
      .map((name) => ({ name, in: 'path', required: true, schema: { type: 'string' } })),
    ...parametersFrom(route.schemas?.query, 'query'),
  ];

  const responses: Json = {};
  const ok = String(doc?.status ?? 200);
  responses[ok] = doc?.pdf
    ? { description: 'PDF file', content: { 'application/pdf': { schema: { type: 'string', format: 'binary' } } } }
    : { description: doc?.status === 201 ? 'Created' : 'OK', content: { 'application/json': { schema: { type: 'object' } } } };
  if (route.schemas?.body || route.multipart) responses['400'] = errorRef('Malformed JSON, oversized body or rejected upload');
  if (route.authenticated) responses['401'] = errorRef('Missing, invalid, expired or revoked token', { error: { message: 'Please sign in to continue.', code: 'UNAUTHORIZED', requestId: '9f1c…' } });
  if (roles && roles.length < ALL_ROLES.length) responses['403'] = errorRef(`Role not allowed (allowed: ${roles.join(', ')})`, { error: { message: 'You do not have permission to perform this action.', code: 'FORBIDDEN', requestId: '9f1c…' } });
  if (pathParams.length) responses['404'] = errorRef('Not found, or not visible to this user (row-level scoping)');
  if (doc?.conflict) responses['409'] = errorRef('Conflict: duplicate record, illegal state change or capacity reached');
  if (route.schemas && Object.keys(route.schemas).length)
    responses['422'] = errorRef('Validation failed; `fields` maps each invalid field to a message', {
      error: { message: 'Please correct the highlighted fields.', code: 'VALIDATION_ERROR', fields: { email: 'Enter a valid email address' }, requestId: '9f1c…' },
    });
  if (route.rateLimit) responses['429'] = errorRef(`Rate limited: ${route.rateLimit.max} requests per ${route.rateLimit.windowSeconds}s (see Retry-After)`);

  const op: Json = {
    tags: [route.tag],
    summary: doc?.summary ?? route.key,
    operationId: route.key.replace(/[^a-zA-Z0-9]+(.)?/g, (_m, c: string | undefined) => (c ? c.toUpperCase() : '')).replace(/^./, (c) => c.toLowerCase()),
    description: [doc?.description, roles ? `**Roles:** ${roles.join(', ')}` : '**Public**: no token needed'].filter(Boolean).join('\n\n'),
    'x-roles': roles ?? [],
    ...(params.length ? { parameters: params } : {}),
    responses,
  };
  if (route.authenticated) op.security = [{ bearerAuth: [] }];
  else op.security = [];

  if (route.multipart) {
    const caption = route.schemas?.body ? jsonSchema(route.schemas.body) : { type: 'object', properties: {} };
    op.requestBody = {
      required: true,
      content: {
        'multipart/form-data': {
          schema: { ...caption, type: 'object', properties: { ...((caption as { properties?: Json }).properties ?? {}), photos: { type: 'array', items: { type: 'string', format: 'binary' }, maxItems: 6 } }, required: ['photos'] },
        },
      },
    };
  } else if (route.schemas?.body) {
    const body = jsonSchema(route.schemas.body);
    op.requestBody = { required: true, content: { 'application/json': { schema: body, ...(doc?.example ? { example: doc.example } : {}) } } };
  }
  return op;
}

export function buildOpenApi(): Json {
  const paths: Record<string, Json> = {
    '/api/health': {
      get: {
        tags: ['System'],
        summary: 'Liveness and dependency health (MongoDB, Redis)',
        operationId: 'getHealth',
        security: [],
        responses: { '200': { description: 'Healthy' }, '503': { description: 'MongoDB unavailable' } },
      },
    },
  };
  for (const r of discoverRoutes()) {
    paths[r.openapiPath] ??= {};
    paths[r.openapiPath]![r.method.toLowerCase()] = operation(r, ROUTE_DOCS[r.key]);
  }

  return {
    openapi: '3.1.0',
    info: {
      title: 'FixTrack API',
      version: '1.0.0',
      description: [
        'Garage management and live vehicle service tracking.',
        '',
        '**Try it:** call `POST /api/auth/login` with a demo account (password `FixTrack@2026`: `admin@fixtrack.dev`, `imran@fixtrack.dev`, `customer@fixtrack.dev`), copy `token`, click **Authorize** and paste it.',
        '',
        'Errors always look like `{ "error": { "message", "code", "fields?", "requestId" } }`. Lists return `{ items, total, page, limit }`.',
        'Real-time updates are pushed over Socket.io on the same origin (not described here).',
      ].join('\n'),
    },
    servers: [{ url: '/', description: 'This server' }],
    tags: [{ name: 'System' }, ...apiMounts.map((m) => ({ name: m.tag }))],
    paths,
    components: {
      securitySchemes: { bearerAuth: { type: 'http', scheme: 'bearer', bearerFormat: 'JWT' } },
      schemas: {
        Error: {
          type: 'object',
          required: ['error'],
          properties: {
            error: {
              type: 'object',
              required: ['message', 'code', 'requestId'],
              properties: {
                message: { type: 'string' },
                code: { type: 'string', examples: ['VALIDATION_ERROR', 'UNAUTHORIZED', 'FORBIDDEN', 'NOT_FOUND', 'CONFLICT', 'RATE_LIMITED'] },
                fields: { type: 'object', additionalProperties: { type: 'string' } },
                requestId: { type: 'string' },
              },
            },
          },
        },
      },
    },
  };
}
