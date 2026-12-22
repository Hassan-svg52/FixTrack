import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Bell, CheckCheck } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { clsx } from 'clsx';
import { api } from '../../lib/api';
import { relative } from '../../lib/format';
import type { AppNotification, Paged } from '../../lib/types';
import { Spinner } from '../ui/Spinner';

type NotificationPage = Paged<AppNotification> & { unread: number };

/** FR-10.3 — in-app notification bell, live-updated over Socket.io. */
export function NotificationBell({ dark }: { dark?: boolean }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const qc = useQueryClient();
  const navigate = useNavigate();
  const q = useQuery({ queryKey: ['notifications', 'bell'], queryFn: () => api.get<NotificationPage>('/notifications', { limit: 8 }), refetchInterval: 120_000 });
  const markRead = useMutation({
    mutationFn: (body: { ids?: string[]; all?: boolean }) => api.post('/notifications/read', body),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['notifications'] }),
  });

  useEffect(() => {
    if (!open) return;
    const onDoc = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && setOpen(false);
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('mousedown', onDoc);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDoc);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const unread = q.data?.unread ?? 0;
  const openItem = (n: AppNotification) => {
    if (!n.read) markRead.mutate({ ids: [n._id] });
    setOpen(false);
    if (n.link) navigate(n.link);
  };

  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        aria-label={`Notifications${unread ? `, ${unread} unread` : ''}`}
        className={clsx('relative grid size-9 place-items-center rounded-md', dark ? 'text-zinc-300 hover:bg-zinc-800 hover:text-white' : 'text-zinc-700 hover:bg-zinc-200')}
      >
        <Bell className="size-5" />
        {unread > 0 && <span className="absolute top-1 right-1 min-w-4 rounded-full bg-signal-500 px-1 text-center text-[10px] leading-4 font-bold text-zinc-950 tnum">{unread > 99 ? '99+' : unread}</span>}
      </button>
      {open && (
        <div className="fixed inset-x-2 top-14 z-50 rounded-lg border border-zinc-200 bg-white shadow-xl sm:absolute sm:inset-x-auto sm:top-11 sm:right-0 sm:w-96">
          <div className="flex items-center justify-between border-b border-zinc-200 px-4 py-2.5">
            <p className="text-sm font-semibold">Notifications</p>
            <button type="button" disabled={!unread || markRead.isPending} onClick={() => markRead.mutate({ all: true })} className="inline-flex items-center gap-1 text-[13px] font-medium text-zinc-600 hover:text-zinc-900 disabled:opacity-40">
              <CheckCheck className="size-4" /> Mark all read
            </button>
          </div>
          <div className="max-h-[60dvh] overflow-y-auto">
            {q.isPending ? (
              <div className="flex justify-center py-8">
                <Spinner />
              </div>
            ) : q.isError ? (
              <p className="px-4 py-6 text-center text-sm text-red-700">Could not load notifications.</p>
            ) : q.data.items.length === 0 ? (
              <p className="px-4 py-8 text-center text-sm text-zinc-500">You're all caught up.</p>
            ) : (
              <ul className="divide-y divide-zinc-100">
                {q.data.items.map((n) => (
                  <li key={n._id}>
                    <button type="button" onClick={() => openItem(n)} className="flex w-full gap-3 px-4 py-3 text-left hover:bg-zinc-50">
                      <span className={clsx('mt-1.5 size-2 shrink-0 rounded-full', n.read ? 'bg-transparent' : 'bg-signal-500')} aria-hidden />
                      <span className="min-w-0 flex-1">
                        <span className={clsx('block text-sm', n.read ? 'text-zinc-700' : 'font-semibold text-zinc-900')}>{n.title}</span>
                        <span className="mt-0.5 line-clamp-2 block text-[13px] text-zinc-500">{n.message}</span>
                        <span className="mt-1 block text-[12px] text-zinc-400">{relative(n.createdAt)}</span>
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
          <Link to="/app/notifications" onClick={() => setOpen(false)} className="block border-t border-zinc-200 px-4 py-2.5 text-center text-[13px] font-semibold text-zinc-700 hover:bg-zinc-50">
            View all notifications
          </Link>
        </div>
      )}
    </div>
  );
}
