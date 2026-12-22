/**
 * Writes the generated OpenAPI document to docs/api/openapi.json so it can be
 * imported into Postman or attached to a submission without running the server.
 *   npm run openapi -w server
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// Ignore any local .env so the output only depends on the code (CI checks it is committed up to date).
process.env.DOTENV_CONFIG_PATH = '/nonexistent/.env';
process.env.JWT_SECRET ??= 'openapi-export-does-not-sign-tokens-0000000000';
const { buildOpenApi } = await import('../docs/openapi.js');

const out = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../docs/api/openapi.json');
mkdirSync(path.dirname(out), { recursive: true });
const spec = buildOpenApi();
writeFileSync(out, JSON.stringify(spec, null, 2) + '\n');
console.warn(`OpenAPI ${String(spec.openapi)} written to ${path.relative(process.cwd(), out)} (${Object.keys(spec.paths as object).length} paths)`);
process.exit(0);
