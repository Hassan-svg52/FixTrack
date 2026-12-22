import { useMutation, useQueryClient } from '@tanstack/react-query';
import { ArrowRight, Ban, RotateCcw } from 'lucide-react';
import { useState } from 'react';
import { useToast } from '../../context/ToastContext';
import { api, errorMessage } from '../../lib/api';
import { STATUS_LABEL } from '../../lib/constants';
import type { JobDetail, JobStatus, Role } from '../../lib/types';
import { Button } from '../ui/Button';
import { Field, Textarea } from '../ui/Field';
import { Modal } from '../ui/Modal';
import { Panel } from '../ui/Panel';
import { Alert } from '../ui/States';

const WAITING: Partial<Record<JobStatus, string>> = {
  diagnosed: 'Next: build the estimate and send it — the job moves to “Estimate Sent” automatically.',
  estimate_sent: 'Waiting for the customer to approve the estimate. The job moves to “Approved” automatically.',
};

/** FR-4.2 / 4.4 — only transitions the server allows for this user are offered. */
export function TransitionPanel({ detail, role }: { detail: JobDetail; role: Role }) {
  const { job, allowedTransitions } = detail;
  const qc = useQueryClient();
  const toast = useToast();
  const [target, setTarget] = useState<JobStatus | null>(null);
  const [note, setNote] = useState('');
  const [noteError, setNoteError] = useState('');
  const [error, setError] = useState<string | null>(null);

  const m = useMutation({
    mutationFn: (v: { to: JobStatus; note: string }) => api.post(`/jobs/${job._id}/transition`, v),
    onSuccess: (_d, v) => {
      toast.success(`Moved to ${STATUS_LABEL[v.to]}`, v.to === 'closed' ? 'Invoice generated and sent to the customer.' : 'The customer sees this update live.');
      setTarget(null);
      setError(null);
      void qc.invalidateQueries({ queryKey: ['job', job._id] });
    },
    onError: (e) => {
      setTarget(null);
      setError(errorMessage(e));
    },
  });

  const forward = allowedTransitions.filter((s) => s !== 'cancelled');
  const canCancel = allowedTransitions.includes('cancelled');
  const label = (s: JobStatus) => (job.status === 'quality_check' && s === 'in_repair' ? 'Failed QC — back to repair' : s === 'closed' ? 'Deliver & close (generate invoice)' : `Move to ${STATUS_LABEL[s]}`);
  const confirm = () => {
    if (target === 'cancelled' && note.trim().length < 3) return setNoteError('Give a reason for cancelling');
    m.mutate({ to: target!, note: note.trim() });
  };

  if (job.status === 'closed' || job.status === 'cancelled') return null;

  return (
    <Panel title="Workflow" subtitle="Statuses follow the fixed order — enforced by the server.">
      <div className="space-y-3">
        {error && (
          <Alert title="That step is not possible yet">
            {error}
          </Alert>
        )}
        {forward.length === 0 && !canCancel && <p className="text-sm text-zinc-600">{WAITING[job.status] ?? (role === 'mechanic' ? 'The next step is performed by an admin.' : 'No manual step available.')}</p>}
        {forward.length === 0 && canCancel && WAITING[job.status] && <p className="text-sm text-zinc-600">{WAITING[job.status]}</p>}
        {forward.map((s) => (
          <Button key={s} className="w-full justify-between" variant={job.status === 'quality_check' && s === 'in_repair' ? 'secondary' : 'primary'} onClick={() => (setTarget(s), setNote(''), setNoteError(''))}>
            <span className="truncate">{label(s)}</span>
            {job.status === 'quality_check' && s === 'in_repair' ? <RotateCcw className="size-4" /> : <ArrowRight className="size-4" />}
          </Button>
        ))}
        {canCancel && (
          <Button variant="ghost" size="sm" className="w-full text-red-700 hover:bg-red-50 hover:text-red-800" icon={<Ban className="size-4" />} onClick={() => (setTarget('cancelled'), setNote(''), setNoteError(''))}>
            Cancel job
          </Button>
        )}
      </div>
      <Modal
        open={Boolean(target)}
        onClose={() => setTarget(null)}
        size="sm"
        title={target ? (target === 'cancelled' ? 'Cancel this job?' : `${label(target)}?`) : ''}
        description={target === 'closed' ? 'This finalises the job and issues the invoice from the approved estimates.' : 'The change is logged with your name and pushed to the customer immediately.'}
        footer={
          <>
            <Button variant="secondary" onClick={() => setTarget(null)}>
              Back
            </Button>
            <Button variant={target === 'cancelled' ? 'danger' : 'primary'} loading={m.isPending} onClick={confirm}>
              Confirm
            </Button>
          </>
        }
      >
        <Field label={target === 'cancelled' ? 'Reason' : 'Note (optional)'} error={noteError} required={target === 'cancelled'}>
          {(p) => <Textarea {...p} value={note} maxLength={500} onChange={(e) => (setNote(e.target.value), setNoteError(''))} placeholder={target === 'in_repair' && job.status === 'quality_check' ? 'What failed the check?' : ''} />}
        </Field>
      </Modal>
    </Panel>
  );
}
