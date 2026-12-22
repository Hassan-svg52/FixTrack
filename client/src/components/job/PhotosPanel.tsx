import { useMutation, useQueryClient } from '@tanstack/react-query';
import { ImagePlus, Trash2 } from 'lucide-react';
import { useRef, useState } from 'react';
import { useToast } from '../../context/ToastContext';
import { ApiError, api, errorMessage } from '../../lib/api';
import { dateTime } from '../../lib/format';
import type { Job, User } from '../../lib/types';
import { Button } from '../ui/Button';
import { Field, Input } from '../ui/Field';
import { Panel } from '../ui/Panel';
import { Alert } from '../ui/States';

const MAX_MB = 5;
const TYPES = ['image/jpeg', 'image/png', 'image/webp'];

/** FR-4.6 — photo evidence (client checks type/size; server re-checks file signatures). */
export function PhotosPanel({ job, user }: { job: Job; user: User }) {
  const qc = useQueryClient();
  const toast = useToast();
  const input = useRef<HTMLInputElement>(null);
  const [files, setFiles] = useState<File[]>([]);
  const [caption, setCaption] = useState('');
  const [error, setError] = useState<string | null>(null);
  const staff = user.role !== 'customer';

  const upload = useMutation({
    mutationFn: () => {
      const fd = new FormData();
      files.forEach((f) => fd.append('photos', f));
      fd.append('caption', caption);
      return api.upload(`/jobs/${job._id}/photos`, fd);
    },
    onSuccess: () => {
      toast.success(`${files.length} photo${files.length > 1 ? 's' : ''} uploaded`);
      setFiles([]);
      setCaption('');
      if (input.current) input.current.value = '';
      void qc.invalidateQueries({ queryKey: ['job', job._id] });
    },
    onError: (e) => setError(e instanceof ApiError ? (e.fields.photos ?? e.message) : errorMessage(e)),
  });
  const remove = useMutation({
    mutationFn: (id: string) => api.delete(`/jobs/${job._id}/photos/${id}`),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['job', job._id] }),
    onError: (e) => toast.error('Could not remove photo', errorMessage(e)),
  });

  const pick = (list: FileList | null) => {
    setError(null);
    const chosen = Array.from(list ?? []);
    if (chosen.length > 6) return setError('Choose up to 6 photos at a time.');
    const bad = chosen.find((f) => !TYPES.includes(f.type));
    if (bad) return setError(`${bad.name}: only JPEG, PNG or WebP images are allowed.`);
    const big = chosen.find((f) => f.size > MAX_MB * 1024 * 1024);
    if (big) return setError(`${big.name} is larger than ${MAX_MB} MB.`);
    setFiles(chosen);
  };

  if (!staff && job.photos.length === 0) return null;

  return (
    <Panel title="Photos" subtitle={staff ? 'Damaged parts, before/after evidence' : 'Shared by your technician'}>
      {job.photos.length > 0 ? (
        <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          {job.photos.map((p) => (
            <li key={p._id} className="group relative overflow-hidden rounded-md border border-zinc-200">
              <a href={p.url} target="_blank" rel="noreferrer" className="block aspect-[4/3] bg-zinc-100">
                <img src={p.url} alt={p.caption || 'Job photo'} loading="lazy" className="size-full object-cover" />
              </a>
              <div className="px-2 py-1.5">
                <p className="truncate text-[12px] font-medium text-zinc-800">{p.caption || 'Photo'}</p>
                <p className="truncate text-[11px] text-zinc-500">
                  {p.uploadedByName} · {dateTime(p.createdAt)}
                </p>
              </div>
              {staff && (user.role === 'admin' || p.uploadedBy === user._id) && (
                <button type="button" onClick={() => remove.mutate(p._id)} className="absolute top-1.5 right-1.5 rounded bg-white/90 p-1.5 text-zinc-700 shadow hover:text-red-700" aria-label="Remove photo">
                  <Trash2 className="size-4" />
                </button>
              )}
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-sm text-zinc-500">No photos yet.</p>
      )}
      {staff && !['closed', 'cancelled'].includes(job.status) && (
        <div className="mt-4 space-y-3 border-t border-zinc-200 pt-4">
          {error && <Alert>{error}</Alert>}
          <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
            <Field label="Photos" hint={files.length ? `${files.length} selected` : `JPEG, PNG or WebP · max ${MAX_MB} MB each`}>
              {(p) => <input {...p} ref={input} type="file" accept={TYPES.join(',')} multiple capture="environment" onChange={(e) => pick(e.target.files)} className="block w-full text-sm text-zinc-700 file:mr-3 file:h-10 file:rounded-md file:border file:border-zinc-300 file:bg-white file:px-3 file:text-sm file:font-semibold hover:file:bg-zinc-50" />}
            </Field>
            <Field label="Caption">
              {(p) => <Input {...p} maxLength={140} value={caption} onChange={(e) => setCaption(e.target.value)} placeholder="e.g. Front-left pad at 2 mm" />}
            </Field>
          </div>
          <Button size="sm" icon={<ImagePlus className="size-4" />} disabled={!files.length} loading={upload.isPending} onClick={() => upload.mutate()}>
            Upload
          </Button>
        </div>
      )}
    </Panel>
  );
}
