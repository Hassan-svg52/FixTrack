import { useQueryClient } from '@tanstack/react-query';
import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { io, type Socket } from 'socket.io-client';
import { API_BASE, getToken } from '../lib/api';
import type { AppNotification } from '../lib/types';
import { useAuth } from './AuthContext';
import { useToast } from './ToastContext';

interface SocketState {
  socket: Socket | null;
  connected: boolean;
}

const SocketContext = createContext<SocketState>({ socket: null, connected: false });

/**
 * FR-5.1 — one authenticated Socket.io connection per signed-in session. Server
 * events invalidate the matching React Query caches, so every open screen
 * re-reads fresh state from the API (and therefore from MongoDB — FR-5.3).
 */
export function SocketProvider({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  const qc = useQueryClient();
  const toast = useToast();
  const token = user ? getToken() : null;
  // One socket per (user, token); created idle and connected by the effect below.
  const socket = useMemo(
    () => (user && token ? io(API_BASE || undefined, { auth: { token }, transports: ['websocket', 'polling'], reconnectionDelayMax: 10_000, autoConnect: false }) : null),
    [user, token],
  );
  const [connectedSocket, setConnectedSocket] = useState<Socket | null>(null);

  useEffect(() => {
    if (!socket) return;
    socket.on('connect', () => {
      setConnectedSocket(socket);
      // Catch up on anything missed while disconnected.
      void qc.invalidateQueries();
    });
    socket.on('disconnect', () => setConnectedSocket((s) => (s === socket ? null : s)));

    socket.on('job:updated', (p: { _id: string }) => {
      void qc.invalidateQueries({ queryKey: ['job', p._id] });
      void qc.invalidateQueries({ queryKey: ['jobs'] });
      void qc.invalidateQueries({ queryKey: ['analytics'] });
      void qc.invalidateQueries({ queryKey: ['vehicles'] });
    });
    socket.on('notification:new', (n: AppNotification) => {
      void qc.invalidateQueries({ queryKey: ['notifications'] });
      toast.info(n.title, n.message);
    });
    socket.on('inventory:low', () => {
      void qc.invalidateQueries({ queryKey: ['inventory'] });
      void qc.invalidateQueries({ queryKey: ['analytics'] });
    });
    socket.on('invoice:updated', (p: { invoiceId: string }) => {
      void qc.invalidateQueries({ queryKey: ['invoices'] });
      void qc.invalidateQueries({ queryKey: ['invoice', p.invoiceId] });
      void qc.invalidateQueries({ queryKey: ['job'] });
      void qc.invalidateQueries({ queryKey: ['analytics'] });
    });
    socket.on('appointment:updated', () => {
      void qc.invalidateQueries({ queryKey: ['appointments'] });
      void qc.invalidateQueries({ queryKey: ['analytics'] });
    });
    socket.connect();

    return () => {
      socket.removeAllListeners();
      socket.close();
    };
  }, [socket, qc, toast]);

  const state = useMemo<SocketState>(() => ({ socket, connected: socket !== null && connectedSocket === socket }), [socket, connectedSocket]);

  return <SocketContext.Provider value={state}>{children}</SocketContext.Provider>;
}

// eslint-disable-next-line react-refresh/only-export-components
export const useSocket = () => useContext(SocketContext);

/** Joins a job's room while the component is mounted (and re-joins after reconnects). */
// eslint-disable-next-line react-refresh/only-export-components
export function useJobSubscription(jobId: string | undefined) {
  const { socket, connected } = useSocket();
  useEffect(() => {
    if (!socket || !connected || !jobId) return;
    socket.emit('job:subscribe', jobId);
    return () => {
      socket.emit('job:unsubscribe', jobId);
    };
  }, [socket, connected, jobId]);
  return connected;
}
