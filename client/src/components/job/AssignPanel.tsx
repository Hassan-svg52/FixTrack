import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useToast } from '../../context/ToastContext';
import { api, errorMessage } from '../../lib/api';
import type { Job, Mechanic } from '../../lib/types';
import { Button } from '../ui/Button';
import { Modal } from '../ui/Modal';
import { Panel } from '../ui/Panel';
import { Spinner } from '../ui/Spinner';

/** FR-7.1 / FR-7.3 — assign mechanics, showing each one's current open-job count. */
export function AssignPanel({ job, editable }: { job: Job; editable: boolean }) {
  const qc = useQueryClient();
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const [selected, setSelected] = useState<string[]>([]);
  const mechanics = useQuery({ queryKey: ['mechanics'], queryFn: () => api.get<{ mechanics: Mechanic[] }>('/users/mechanics'), enabled: open });
  const save = useMutation({
    mutationFn: () => api.put(`/jobs/${job._id}/mechanics`, { mechanicIds: selected }),
    onSuccess: () => {
      toast.success('Assignment updated');
      setOpen(false);
      void qc.invalidateQueries({ queryKey: ['job', job._id] });
      void qc.invalidateQueries({ queryKey: ['mechanics'] });
    },
    onError: (e) => toast.error('Could not update assignment', errorMessage(e)),
  });

  return (
    <Panel
      title="Assigned mechanics"
      actions={
        editable && (
          <Button size="sm" variant="secondary" onClick={() => (setSelected(job.assignedMechanicIds.map((m) => m._id)), setOpen(true))}>
            {job.assignedMechanicIds.length ? 'Change' : 'Assign'}
          </Button>
        )
      }
    >
      {job.assignedMechanicIds.length === 0 ? (
        <p className="text-sm text-amber-800">No mechanic assigned yet.</p>
      ) : (
        <ul className="space-y-2">
          {job.assignedMechanicIds.map((m) => (
            <li key={m._id} className="text-sm">
              <span className="font-medium text-zinc-900">{m.name}</span>
              {m.specialization && <span className="block text-[12px] text-zinc-500">{m.specialization}</span>}
            </li>
          ))}
        </ul>
      )}
      {job.completedByIds.length > 0 && <p className="mt-3 border-t border-zinc-200 pt-3 text-[13px] text-zinc-600">Completed by {job.completedByIds.map((m) => m.name).join(', ')}</p>}
      <Modal
        open={open}
        onClose={() => setOpen(false)}
        title="Assign mechanics"
        description="Open-job counts help balance the workload."
        footer={
          <>
            <Button variant="secondary" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button loading={save.isPending} onClick={() => save.mutate()}>
              Save assignment
            </Button>
          </>
        }
      >
        {mechanics.isPending ? (
          <div className="flex justify-center py-6">
            <Spinner />
          </div>
        ) : mechanics.isError ? (
          <p className="text-sm text-red-700">{errorMessage(mechanics.error)}</p>
        ) : (
          <ul className="divide-y divide-zinc-100 rounded-md border border-zinc-200">
            {mechanics.data.mechanics.map((m) => (
              <li key={m._id}>
                <label className="flex cursor-pointer items-center gap-3 px-3 py-2.5 hover:bg-zinc-50">
                  <input type="checkbox" className="size-4 accent-zinc-900" checked={selected.includes(m._id)} onChange={(e) => setSelected((s) => (e.target.checked ? [...s, m._id] : s.filter((x) => x !== m._id)))} />
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm font-medium">{m.name}</span>
                    <span className="block truncate text-[12px] text-zinc-500">{m.specialization || 'General'}</span>
                  </span>
                  <span className="text-right">
                    <span className="block font-mono text-sm font-semibold">{m.openJobs}</span>
                    <span className="block text-[11px] text-zinc-500">open jobs</span>
                  </span>
                </label>
              </li>
            ))}
          </ul>
        )}
      </Modal>
    </Panel>
  );
}
