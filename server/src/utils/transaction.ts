import mongoose, { type ClientSession } from 'mongoose';
import { supportsTransactions } from '../config/db.js';

/**
 * Runs `fn` inside a MongoDB multi-document transaction (NFR-4.3).
 *
 * The callback may be retried by the driver on transient errors, so it must
 * only perform database work — side effects (emails, sockets) belong after the
 * returned promise resolves. On a standalone MongoDB (no replica set) the
 * callback runs without a session; callers still use conditional atomic
 * updates so invariants such as "stock never below zero" hold either way.
 */
export async function runTransaction<T>(fn: (session: ClientSession | undefined) => Promise<T>): Promise<T> {
  if (!supportsTransactions()) return fn(undefined);

  const session = await mongoose.startSession();
  try {
    let result: T | undefined;
    await session.withTransaction(async () => {
      result = await fn(session);
    });
    return result as T;
  } finally {
    await session.endSession();
  }
}
