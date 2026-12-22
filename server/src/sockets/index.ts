import type { Server as HttpServer } from 'node:http';
import { Server, type Socket } from 'socket.io';
import { Types } from 'mongoose';
import { allowedOrigins } from '../config/env.js';
import { logger } from '../config/logger.js';
import { JobCard } from '../models/JobCard.js';
import { resolveUserFromToken } from '../services/token.service.js';
import type { AuthUser } from '../types.js';
import { AppError } from '../utils/AppError.js';
import { rooms, setIO } from './emitter.js';

interface SocketData {
  user: AuthUser;
}

/**
 * FR-5.1 — real-time channel. Each connection is authenticated with the same
 * JWT as the REST API and placed in rooms: its own user room, its shop's staff
 * room (admins/mechanics), and any job rooms it is allowed to watch.
 */
export function initSockets(httpServer: HttpServer): Server {
  const io = new Server<Record<string, never>, Record<string, never>, Record<string, never>, SocketData>(httpServer, {
    cors: { origin: allowedOrigins, credentials: true },
    pingInterval: 20_000,
    pingTimeout: 20_000,
  });

  io.use(async (socket, next) => {
    try {
      const token = (socket.handshake.auth as { token?: unknown })?.token;
      if (typeof token !== 'string' || !token) throw AppError.unauthorized();
      socket.data.user = await resolveUserFromToken(token);
      next();
    } catch (err) {
      next(new Error(err instanceof AppError ? err.code : 'UNAUTHORIZED'));
    }
  });

  io.on('connection', (socket: Socket) => {
    const user = (socket.data as SocketData).user;
    const shopId = String(user.shopId);
    socket.join(rooms.user(user.id));
    if (user.role !== 'customer') socket.join(rooms.staff(shopId));
    if (user.role === 'admin') socket.join(rooms.admins(shopId));

    socket.on('job:subscribe', async (jobId: unknown, ack?: (res: { ok: boolean; error?: string }) => void) => {
      try {
        if (typeof jobId !== 'string' || !Types.ObjectId.isValid(jobId)) throw new Error('Invalid job id');
        const filter: Record<string, unknown> = { _id: jobId, shopId: user.shopId };
        if (user.role === 'customer') filter.customerId = user._id; // NFR-2.5 ownership
        if (user.role === 'mechanic') filter.assignedMechanicIds = user._id;
        const exists = await JobCard.exists(filter);
        if (!exists) throw new Error('Job not found');
        await socket.join(rooms.job(jobId));
        ack?.({ ok: true });
      } catch (err) {
        ack?.({ ok: false, error: err instanceof Error ? err.message : 'Subscription failed' });
      }
    });

    socket.on('job:unsubscribe', (jobId: unknown) => {
      if (typeof jobId === 'string') socket.leave(rooms.job(jobId));
    });

    logger.debug({ userId: user.id, role: user.role }, 'socket connected');
  });

  setIO(io);
  return io;
}
