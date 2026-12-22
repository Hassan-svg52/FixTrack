import { render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { StatusStepper } from '../../src/components/job/StatusStepper';
import type { JobStatus, StatusLog } from '../../src/lib/types';

const log = (toStatus: JobStatus, timestamp: string, note = ''): StatusLog => ({
  _id: `${toStatus}-${timestamp}`,
  fromStatus: null,
  toStatus,
  changedByName: 'Imran',
  changedByRole: 'mechanic',
  note,
  timestamp,
});

const steps = () => within(screen.getByRole('list', { name: 'Repair progress' })).getAllByRole('listitem');

describe('StatusStepper (FR-5.2)', () => {
  it('shows the current stage, its position and a plain-language hint', () => {
    render(<StatusStepper status="in_repair" logs={[log('received', '2026-06-01T08:00:00Z'), log('in_repair', '2026-06-02T09:30:00Z')]} />);
    expect(screen.getByText('Stage 5 of 8')).toBeInTheDocument();
    expect(screen.getAllByText('In Repair')[0]).toBeInTheDocument();
    expect(screen.getByText('Our technicians are working on your vehicle.')).toBeInTheDocument();
    expect(screen.getByText('57%')).toBeInTheDocument();
  });

  it('marks exactly one step as current and announces state to screen readers, not by colour alone', () => {
    render(<StatusStepper status="estimate_sent" logs={[]} />);
    const items = steps();
    expect(items).toHaveLength(8);
    expect(items.filter((li) => li.getAttribute('aria-current') === 'step')).toHaveLength(1);
    expect(items[2]).toHaveAttribute('aria-current', 'step');
    expect(items[0]).toHaveTextContent('(completed)');
    expect(items[2]).toHaveTextContent('(current)');
    expect(items[7]).toHaveTextContent('(upcoming)');
  });

  it('shows when each reached stage happened, using the latest entry after a failed QC', () => {
    render(
      <StatusStepper
        status="quality_check"
        logs={[log('in_repair', '2026-06-02T09:00:00Z'), log('quality_check', '2026-06-02T12:00:00Z'), log('in_repair', '2026-06-02T13:00:00Z'), log('quality_check', '2026-06-03T10:00:00Z')]}
      />,
    );
    const qc = steps()[5]!;
    expect(qc).toHaveAttribute('aria-current', 'step');
    expect(qc.textContent).toMatch(/03/); // the second QC visit
    expect(steps()[7]!.textContent).not.toMatch(/\d{2}:\d{2}/); // future stages have no time
  });

  it('marks every stage complete once the job is closed', () => {
    render(<StatusStepper status="closed" logs={[]} />);
    expect(screen.getByText('Stage 8 of 8')).toBeInTheDocument();
    expect(screen.getByText('100%')).toBeInTheDocument();
    for (const li of steps()) {
      expect(li).toHaveTextContent('(completed)');
      expect(li).not.toHaveAttribute('aria-current');
    }
  });

  it('replaces the stepper with the cancellation reason for cancelled jobs', () => {
    render(<StatusStepper status="cancelled" logs={[log('cancelled', '2026-06-02T09:00:00Z', 'Customer declined the repair')]} />);
    expect(screen.getByText('Job cancelled')).toBeInTheDocument();
    expect(screen.getByText('Customer declined the repair')).toBeInTheDocument();
    expect(screen.queryByRole('list', { name: 'Repair progress' })).not.toBeInTheDocument();
  });
});
