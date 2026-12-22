import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { InventoryPart, JobCard, StatusLog, User, Vehicle, Invoice, Appointment } from '../../src/models/index.js';
import { seedDatabase } from '../../src/scripts/seedData.js';
import { startStack, stopStack, type TestContext } from '../helpers.js';

let ctx: TestContext | undefined;
beforeAll(async () => {
  ctx = await startStack();
});
afterAll(async () => stopStack(ctx));

describe('seed + models', () => {
  it('seeds realistic data across every job stage', async () => {
    expect(await User.countDocuments({ role: 'admin' })).toBe(1);
    expect(await User.countDocuments({ role: 'mechanic' })).toBe(3);
    expect(await Vehicle.countDocuments()).toBe(7);
    const statuses = await JobCard.distinct('status');
    expect(statuses.sort()).toEqual(
      ['approved', 'closed', 'diagnosed', 'estimate_sent', 'in_repair', 'quality_check', 'ready_for_pickup', 'received'].sort(),
    );
    expect(await Invoice.countDocuments()).toBe(8);
    expect(await Appointment.countDocuments()).toBe(4);
    expect(await InventoryPart.countDocuments({ stockQty: 0 })).toBeGreaterThan(0);
  });

  it('is idempotent when run again', async () => {
    const before = await JobCard.countDocuments();
    const res = await seedDatabase();
    expect(res.skippedOperational).toBe(true);
    expect(res.created).toEqual({});
    expect(await JobCard.countDocuments()).toBe(before);
  });

  it('never stores plaintext passwords', async () => {
    const u = await User.findOne({ email: 'customer@fixtrack.dev' }).select('+passwordHash').lean();
    expect(u?.passwordHash).toMatch(/^\$2[aby]\$1\d\$/);
  });

  it('keeps the status audit log immutable', async () => {
    const log = await StatusLog.findOne();
    await expect(StatusLog.updateOne({ _id: log!._id }, { $set: { note: 'tampered' } })).rejects.toThrow(/immutable/);
    await expect(StatusLog.deleteOne({ _id: log!._id })).rejects.toThrow(/immutable/);
    log!.note = 'tampered';
    await expect(log!.save()).rejects.toThrow(/immutable/);
  });

  it('rejects duplicate plates regardless of formatting', async () => {
    const v = await Vehicle.findOne().lean();
    await expect(
      Vehicle.create({ ...v, _id: undefined, plateNumber: v!.plateNumber.toLowerCase().replace('-', ' ') }),
    ).rejects.toThrow(/duplicate key/);
  });
});
