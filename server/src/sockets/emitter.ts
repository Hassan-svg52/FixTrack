import type { Server } from 'socket.io';
import { logger } from '../config/logger.js';

let io: Server | null = null;

export function setIO(server: Server | null) {
  io = server;
}

export const rooms = {
  user: (id: string) => `user:${id}`,
  staff: (shopId: string) => `staff:${shopId}`,
  admins: (shopId: string) => `admins:${shopId}`,
  job: (id: string) => `job:${id}`,
};

export const SocketEvents = {
  jobUpdated: 'job:updated',
  notification: 'notification:new',
  inventoryLow: 'inventory:low',
  appointmentUpdated: 'appointment:updated',
  invoiceUpdated: 'invoice:updated',
} as const;

/** Fire-and-forget emit; a socket failure must never break the HTTP request that triggered it. */
export function emitTo(roomList: string[], event: string, payload: unknown) {
  if (!io || roomList.length === 0) return;
  try {
    io.to(roomList).emit(event, payload);
  } catch (err) {
    logger.warn({ err, event }, 'socket emit failed');
  }
}
