import mongoose from 'mongoose';
import { env } from './env.js';
import { logger } from './logger.js';

let transactionsSupported = false;

mongoose.set('strictQuery', true);

export async function connectDB(uri = env.MONGODB_URI): Promise<void> {
  mongoose.connection.on('disconnected', () => logger.warn('MongoDB disconnected'));
  mongoose.connection.on('reconnected', () => logger.info('MongoDB reconnected'));
  mongoose.connection.on('error', (err) => logger.error({ err }, 'MongoDB error'));

  await mongoose.connect(uri, { serverSelectionTimeoutMS: 10_000, autoIndex: true });

  // Multi-document transactions need a replica set or sharded cluster (Atlas always is).
  const hello = await mongoose.connection.db!.admin().command({ hello: 1 });
  transactionsSupported = Boolean(hello.setName || hello.msg === 'isdbgrid');
  logger.info(
    { host: mongoose.connection.host, db: mongoose.connection.name, transactions: transactionsSupported },
    'MongoDB connected',
  );
  if (!transactionsSupported) {
    logger.warn(
      'MongoDB is running as a standalone server: multi-document transactions are DISABLED. ' +
        'Critical writes fall back to atomic single-document guards. Use a replica set (see README) for full NFR-4.3 compliance.',
    );
  }
}

export function supportsTransactions() {
  return transactionsSupported;
}

export async function disconnectDB() {
  await mongoose.disconnect();
}

export function dbHealth() {
  const states: Record<number, string> = { 0: 'disconnected', 1: 'connected', 2: 'connecting', 3: 'disconnecting' };
  return { status: states[mongoose.connection.readyState] ?? 'unknown', transactions: transactionsSupported };
}
