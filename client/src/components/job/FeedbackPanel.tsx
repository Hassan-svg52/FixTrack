import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useToast } from '../../context/ToastContext';
import { ApiError, api, errorMessage } from '../../lib/api';
import { date } from '../../lib/format';
import type { Feedback, Job, Role } from '../../lib/types';
import { Button } from '../ui/Button';
import { Field, Textarea } from '../ui/Field';
import { Panel } from '../ui/Panel';
import { StarDisplay, StarInput } from '../ui/Stars';

/** FR-11.1 — rate a delivered job once. */
export function FeedbackPanel({ job, feedback, role }: { job: Job; feedback: Feedback | null; role: Role }) {
  const qc = useQueryClient();
  const toast = useToast();
  const [rating, setRating] = useState(0);
  const [comment, setComment] = useState('');
  const [error, setError] = useState('');
  const m = useMutation({
    mutationFn: () => api.post('/feedback', { jobCardId: job._id, rating, comment }),
    onSuccess: () => {
      toast.success('Thanks for your feedback!');
      void qc.invalidateQueries({ queryKey: ['job', job._id] });
    },
    onError: (e) => setError(e instanceof ApiError ? (e.fields.rating ?? e.message) : errorMessage(e)),
  });

  if (job.status !== 'closed') return null;
  if (feedback) {
    return (
      <Panel title={role === 'customer' ? 'Your rating' : 'Customer rating'}>
        <StarDisplay value={feedback.rating} size="md" />
        {feedback.comment && <p className="mt-2 text-sm text-zinc-800">“{feedback.comment}”</p>}
        <p className="mt-1 text-[12px] text-zinc-500">{date(feedback.createdAt)}</p>
      </Panel>
    );
  }
  if (role !== 'customer') return null;
  return (
    <Panel title="How did we do?" subtitle="Your rating helps us improve.">
      <form
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          if (!rating) return setError('Choose a rating from 1 to 5 stars');
          m.mutate();
        }}
        className="space-y-3"
      >
        <StarInput value={rating} onChange={(v) => (setRating(v), setError(''))} invalid={Boolean(error)} />
        {error && <p className="text-[13px] font-medium text-red-700">{error}</p>}
        <Field label="Comments (optional)">{(p) => <Textarea {...p} maxLength={1000} value={comment} onChange={(e) => setComment(e.target.value)} />}</Field>
        <Button type="submit" loading={m.isPending}>
          Submit rating
        </Button>
      </form>
    </Panel>
  );
}
