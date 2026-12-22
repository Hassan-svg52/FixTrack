import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { clsx } from 'clsx';
import { CheckCheck } from 'lucide-react';
import { useState } from 'react';
import { useNavigate } from 'react-router';
import { Button } from '../../components/ui/Button';
import { Pagination } from '../../components/ui/DataTable';
import { PageHeader, Panel } from '../../components/ui/Panel';
import { Segmented } from '../../components/ui/Segmented';
import { EmptyState, QueryView } from '../../components/ui/States';
import { useToast } from '../../context/ToastContext';
import { api, errorMessage } from '../../lib/api';
import { dateTime, relative } from '../../lib/format';
import type { AppNotification, Paged } from '../../lib/types';

type NotificationList = Paged<AppNotification> & { unread: number };

export default function NotificationsPage() {
  const [unreadOnly, setUnreadOnly] = useState<'all' | 'unread'>('all');
  const [page, setPage] = useState(1);
  const qc = useQueryClient();
  const toast = useToast();
  const navigate = useNavigate();
  const q = useQuery({
    queryKey: ['notifications', 'page', unreadOnly, page],
    queryFn: () => api.get<NotificationList>('/notifications', { unread: unreadOnly === 'unread' ? 'true' : undefined, page, limit: 20 }),
    placeholderData: keepPreviousData,
  });
  const mark = useMutation({
    mutationFn: (body: { ids?: string[]; all?: boolean }) => api.post('/notifications/read', body),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['notifications'] }),
    onError: (e) => toast.error('Could not update notifications', errorMessage(e)),
  });

  const open = (n: AppNotification) => {
    if (!n.read) mark.mutate({ ids: [n._id] });
    if (n.link) navigate(n.link);
  };

  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader
        title="Notifications"
        subtitle="Status changes, estimates, invoices and alerts. Also sent by email."
        actions={
          <Button variant="secondary" icon={<CheckCheck className="size-4" />} loading={mark.isPending} disabled={!q.data?.unread} onClick={() => mark.mutate({ all: true })}>
            Mark all read
          </Button>
        }
      />
      <div className="mb-4">
        <Segmented label="Show" value={unreadOnly} onChange={(v) => (setUnreadOnly(v), setPage(1))} options={[{ value: 'all', label: 'All' }, { value: 'unread', label: 'Unread', count: q.data?.unread }]} />
      </div>
      <Panel bodyClassName="p-0">
        <QueryView query={q}>
          {(d) =>
            d.items.length === 0 ? (
              <EmptyState title={unreadOnly === 'unread' ? 'All caught up' : 'No notifications yet'} />
            ) : (
              <>
                <ul className={clsx('divide-y divide-zinc-100', q.isPlaceholderData && 'opacity-60')}>
                  {d.items.map((n) => (
                    <li key={n._id}>
                      <button type="button" onClick={() => open(n)} className="flex w-full gap-3 px-4 py-3.5 text-left hover:bg-zinc-50 focus-visible:bg-zinc-50">
                        <span className={clsx('mt-1.5 size-2 shrink-0 rounded-full', n.read ? 'bg-transparent' : 'bg-signal-500')} aria-hidden />
                        <span className="min-w-0 flex-1">
                          <span className={clsx('block text-sm', n.read ? 'text-zinc-700' : 'font-semibold text-zinc-900')}>
                            {n.title}
                            {!n.read && <span className="sr-only"> (unread)</span>}
                          </span>
                          <span className="mt-0.5 block text-[13px] text-zinc-600">{n.message}</span>
                          <span className="mt-1 block text-[12px] text-zinc-500" title={dateTime(n.createdAt)}>
                            {relative(n.createdAt)}
                          </span>
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
                <Pagination page={page} limit={d.limit} total={d.total} onPage={setPage} />
              </>
            )
          }
        </QueryView>
      </Panel>
    </div>
  );
}
