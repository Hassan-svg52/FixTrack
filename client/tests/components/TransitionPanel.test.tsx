import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { TransitionPanel } from '../../src/components/job/TransitionPanel';
import type { JobDetail, JobStatus, Role } from '../../src/lib/types';
import { jsonResponse, renderWithProviders, stubFetch } from '../test-utils';

const detail = (status: JobStatus, allowedTransitions: JobStatus[]) => ({ job: { _id: 'job-1', status }, allowedTransitions }) as unknown as JobDetail;
const renderPanel = (status: JobStatus, allowed: JobStatus[], role: Role = 'admin') => renderWithProviders(<TransitionPanel detail={detail(status, allowed)} role={role} />);

describe('TransitionPanel (FR-4.2 / FR-4.4 in the UI)', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('offers only the moves the server says this user may make', () => {
    renderPanel('received', ['diagnosed', 'cancelled']);
    expect(screen.getByRole('button', { name: /Move to Diagnosed/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Cancel job' })).toBeInTheDocument();
    expect(screen.getAllByRole('button')).toHaveLength(2);
  });

  it('labels the QC failure path and the closing step clearly', () => {
    renderPanel('quality_check', ['ready_for_pickup', 'in_repair']);
    expect(screen.getByRole('button', { name: /Failed QC — back to repair/ })).toBeInTheDocument();
    renderPanel('ready_for_pickup', ['closed']);
    expect(screen.getByRole('button', { name: /Deliver & close \(generate invoice\)/ })).toBeInTheDocument();
  });

  it('explains what happens next when no manual step is available', () => {
    renderPanel('estimate_sent', [], 'mechanic');
    expect(screen.getByText(/Waiting for the customer to approve the estimate/)).toBeInTheDocument();
    renderPanel('ready_for_pickup', [], 'mechanic');
    expect(screen.getByText('The next step is performed by an admin.')).toBeInTheDocument();
  });

  it.each(['closed', 'cancelled'] as const)('renders nothing for a %s job', (status) => {
    renderPanel(status, []);
    expect(screen.queryByText('Workflow')).not.toBeInTheDocument();
    expect(screen.queryAllByRole('button')).toHaveLength(0);
  });

  it('requires a reason before cancelling', async () => {
    const f = stubFetch();
    renderPanel('received', ['diagnosed', 'cancelled']);
    await userEvent.click(screen.getByRole('button', { name: 'Cancel job' }));
    expect(screen.getByRole('dialog', { name: 'Cancel this job?' })).toBeInTheDocument();
    await userEvent.type(screen.getByLabelText(/Reason/), 'no');
    await userEvent.click(screen.getByRole('button', { name: 'Confirm' }));
    expect(screen.getByText('Give a reason for cancelling')).toBeInTheDocument();
    expect(f).not.toHaveBeenCalled();
  });

  it('posts the transition with the note and confirms with a toast', async () => {
    const f = stubFetch(jsonResponse(200, { job: {} }));
    renderPanel('received', ['diagnosed', 'cancelled']);
    await userEvent.click(screen.getByRole('button', { name: /Move to Diagnosed/ }));
    await userEvent.type(screen.getByLabelText(/Note/), '  Brake pads worn  ');
    await userEvent.click(screen.getByRole('button', { name: 'Confirm' }));
    expect(await screen.findByText('Moved to Diagnosed')).toBeInTheDocument();
    const [url, init] = f.mock.calls[0]!;
    expect(url).toBe('/api/jobs/job-1/transition');
    expect(JSON.parse(String(init!.body))).toEqual({ to: 'diagnosed', note: 'Brake pads worn' });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('shows the server reason when a move is refused', async () => {
    stubFetch(jsonResponse(409, { error: { message: 'Confirm all approved parts before quality check.', code: 'PARTS_PENDING' } }));
    renderPanel('in_repair', ['quality_check'], 'mechanic');
    await userEvent.click(screen.getByRole('button', { name: /Move to Quality Check/ }));
    await userEvent.click(screen.getByRole('button', { name: 'Confirm' }));
    expect(await screen.findByText('That step is not possible yet')).toBeInTheDocument();
    expect(screen.getByText('Confirm all approved parts before quality check.')).toBeInTheDocument();
  });
});
