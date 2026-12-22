import { connectDB, disconnectDB } from '../config/db.js';
import { env } from '../config/env.js';
import { seedDatabase } from './seedData.js';

/**
 * Usage:
 *   npm run seed            # idempotent: safe to run repeatedly
 *   npm run seed -- --reset # wipe the demo shop's data and re-seed
 */
async function main() {
  const reset = process.argv.includes('--reset');
  await connectDB();
  const result = await seedDatabase({ reset });
  console.warn('\nFixTrack seed complete' + (reset ? ' (reset)' : ''));
  console.warn('Created:', Object.keys(result.created).length ? result.created : 'nothing new (already seeded)');
  if (result.skippedOperational) console.warn('Operational data already present — skipped (use --reset to regenerate).');
  console.warn(`\nDemo logins (password: ${env.SEED_PASSWORD})`);
  console.warn(`  Admin     ${env.SEED_ADMIN_EMAIL}`);
  console.warn('  Mechanic  imran@fixtrack.dev  |  waqas@fixtrack.dev  |  kamran@fixtrack.dev');
  console.warn('  Customer  customer@fixtrack.dev\n');
  await disconnectDB();
}

main().catch(async (err) => {
  console.error('Seed failed:', err);
  await disconnectDB().catch(() => undefined);
  process.exit(1);
});
