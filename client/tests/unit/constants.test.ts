import { describe, expect, it } from 'vitest';
import { JOB_FLOW as SERVER_FLOW, JOB_STATUSES as SERVER_STATUSES } from '../../../server/src/utils/constants';
import { APPOINTMENT_STATUS_LABEL, APPOINTMENT_TONE, JOB_FLOW, PAYMENT_STATUS_LABEL, PAYMENT_STATUS_TONE, STATUS_HINT, STATUS_LABEL, STATUS_TONE } from '../../src/lib/constants';

describe('workflow constants', () => {
  it('uses exactly the same 8-stage order as the server', () => {
    expect(JOB_FLOW).toEqual([...SERVER_FLOW]);
  });

  it('has a label, a plain-language hint and a tone for every server status', () => {
    for (const s of SERVER_STATUSES) {
      expect(STATUS_LABEL[s], s).toBeTruthy();
      expect(STATUS_HINT[s], s).toMatch(/\.$/);
      expect(STATUS_TONE[s], s).toBeTruthy();
    }
  });

  it('pairs every appointment and payment state with a label and a tone (never colour alone)', () => {
    expect(Object.keys(APPOINTMENT_STATUS_LABEL).sort()).toEqual(Object.keys(APPOINTMENT_TONE).sort());
    expect(Object.keys(PAYMENT_STATUS_LABEL).sort()).toEqual(Object.keys(PAYMENT_STATUS_TONE).sort());
  });
});
