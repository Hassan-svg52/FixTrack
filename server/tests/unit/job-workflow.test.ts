import { Types } from 'mongoose';
import { describe, expect, it } from 'vitest';
import { allowedTransitionsFor, jobEventPayload, jobScope } from '../../src/services/jobcard.service.js';
import { JOB_FLOW, JOB_STATUS_LABELS, JOB_STATUSES, JOB_TRANSITIONS, MECHANIC_TRANSITIONS, OPEN_JOB_STATUSES, type JobStatus, type Role } from '../../src/utils/constants.js';

const shopId = new Types.ObjectId();
const actor = (role: Role, id = new Types.ObjectId()) => ({ _id: id, name: role, role, shopId });

describe('job status graph (FR-4.2 / FR-4.4)', () => {
  it('has exactly eight ordered stages ending in closed', () => {
    expect(JOB_FLOW).toEqual(['received', 'diagnosed', 'estimate_sent', 'approved', 'in_repair', 'quality_check', 'ready_for_pickup', 'closed']);
    expect(OPEN_JOB_STATUSES).not.toContain('closed');
  });

  it('only ever moves forward one stage, except failed QC going back to repair', () => {
    for (const from of JOB_FLOW) {
      const i = JOB_FLOW.indexOf(from);
      for (const to of JOB_TRANSITIONS[from]) {
        if (to === 'cancelled') continue;
        const j = JOB_FLOW.indexOf(to);
        const isQcFail = from === 'quality_check' && to === 'in_repair';
        expect(isQcFail || j === i + 1, `${from} -> ${to}`).toBe(true);
      }
    }
  });

  it('allows cancelling only before repair work starts', () => {
    const cancellable = JOB_STATUSES.filter((s) => JOB_TRANSITIONS[s].includes('cancelled'));
    expect(cancellable).toEqual(['received', 'diagnosed', 'estimate_sent', 'approved']);
  });

  it('treats closed and cancelled as terminal', () => {
    expect(JOB_TRANSITIONS.closed).toEqual([]);
    expect(JOB_TRANSITIONS.cancelled).toEqual([]);
  });

  it('gives every status a customer-facing label', () => {
    for (const s of JOB_STATUSES) expect(JOB_STATUS_LABELS[s]).toMatch(/\w/);
  });

  it('never lets a mechanic do something the graph forbids', () => {
    for (const [from, tos] of Object.entries(MECHANIC_TRANSITIONS) as [JobStatus, JobStatus[]][]) {
      for (const to of tos) expect(JOB_TRANSITIONS[from]).toContain(to);
    }
  });
});

describe('allowedTransitionsFor (who may press which button)', () => {
  it('lets an admin make any legal manual move', () => {
    expect(allowedTransitionsFor(actor('admin'), 'received', [])).toEqual(['diagnosed', 'cancelled']);
    expect(allowedTransitionsFor(actor('admin'), 'quality_check', [])).toEqual(['ready_for_pickup', 'in_repair']);
    expect(allowedTransitionsFor(actor('admin'), 'ready_for_pickup', [])).toEqual(['closed']);
  });

  it('never offers Estimate Sent or Approved manually: they come from the estimate flow (FR-6.4)', () => {
    for (const role of ['admin', 'mechanic'] as Role[]) {
      const a = actor(role);
      for (const from of JOB_STATUSES) {
        const allowed = allowedTransitionsFor(a, from, [String(a._id)]);
        expect(allowed).not.toContain('estimate_sent');
        expect(allowed).not.toContain('approved');
      }
    }
  });

  it('lets an assigned mechanic diagnose, start repair, send to QC and pass/fail QC, but never cancel or close', () => {
    const m = actor('mechanic');
    const assigned = [String(m._id)];
    expect(allowedTransitionsFor(m, 'received', assigned)).toEqual(['diagnosed']);
    expect(allowedTransitionsFor(m, 'approved', assigned)).toEqual(['in_repair']);
    expect(allowedTransitionsFor(m, 'in_repair', assigned)).toEqual(['quality_check']);
    expect(allowedTransitionsFor(m, 'quality_check', assigned)).toEqual(['ready_for_pickup', 'in_repair']);
    expect(allowedTransitionsFor(m, 'ready_for_pickup', assigned)).toEqual([]);
    for (const s of JOB_STATUSES) expect(allowedTransitionsFor(m, s, assigned)).not.toContain('cancelled');
  });

  it('gives an unassigned mechanic nothing', () => {
    const m = actor('mechanic');
    for (const s of JOB_STATUSES) expect(allowedTransitionsFor(m, s, [new Types.ObjectId().toString()])).toEqual([]);
  });

  it('gives customers nothing, even on their own job', () => {
    const c = actor('customer');
    for (const s of JOB_STATUSES) expect(allowedTransitionsFor(c, s, [String(c._id)])).toEqual([]);
  });
});

describe('row-level scoping (NFR-2.5)', () => {
  it('limits customers to their own jobs and mechanics to assigned jobs', () => {
    const c = actor('customer');
    const m = actor('mechanic');
    const a = actor('admin');
    expect(jobScope(c)).toEqual({ shopId, customerId: c._id });
    expect(jobScope(m)).toEqual({ shopId, assignedMechanicIds: m._id });
    expect(jobScope(a)).toEqual({ shopId });
  });
});

describe('socket payload (FR-5.1)', () => {
  it('is compact, stringifies ids and carries the readable label', () => {
    const job = {
      _id: new Types.ObjectId(),
      roNumber: 'RO-2026-0001',
      status: 'in_repair',
      statusChangedAt: new Date('2026-01-01T10:00:00Z'),
      vehicleId: new Types.ObjectId(),
      customerId: new Types.ObjectId(),
      assignedMechanicIds: [new Types.ObjectId()],
      updatedAt: new Date('2026-01-01T10:00:00Z'),
    };
    const p = jobEventPayload(job as never, { reason: 'status' });
    expect(p).toMatchObject({ roNumber: 'RO-2026-0001', status: 'in_repair', statusLabel: 'In Repair', reason: 'status' });
    expect(typeof p._id).toBe('string');
    expect(p.assignedMechanicIds).toEqual([String(job.assignedMechanicIds[0])]);
  });
});
