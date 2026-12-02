import { dateOnly, dhakaDateString, dhakaTime, eachDay, monthRange, parseDeviceTime } from '../src/common/dates';
import { percent } from '../src/modules/attendance/attendance.service';

describe('dates (Dhaka time)', () => {
  it('rolls over to the next day at midnight Dhaka time, not UTC', () => {
    // 2026-03-01 19:30 UTC is 2026-03-02 01:30 in Dhaka.
    expect(dhakaDateString(new Date('2026-03-01T19:30:00Z'))).toBe('2026-03-02');
    expect(dhakaTime(new Date('2026-03-01T19:30:00Z'))).toBe('01:30');
  });

  it('reads device times without an offset as Dhaka time', () => {
    expect(parseDeviceTime('2026-03-02T08:05:00')?.toISOString()).toBe('2026-03-02T02:05:00.000Z');
    expect(parseDeviceTime('2026-03-02 08:05:00')?.toISOString()).toBe('2026-03-02T02:05:00.000Z');
    expect(parseDeviceTime('2026-03-02T02:05:00Z')?.toISOString()).toBe('2026-03-02T02:05:00.000Z');
    expect(parseDeviceTime('yesterday')).toBeNull();
  });

  it('rejects impossible dates', () => {
    expect(() => dateOnly('2026-02-30')).toThrow();
    expect(dateOnly('2028-02-29').toISOString()).toBe('2028-02-29T00:00:00.000Z');
  });

  it('builds month ranges, including leap years', () => {
    expect(monthRange('2026-02')).toEqual({ from: '2026-02-01', to: '2026-02-28' });
    expect(monthRange('2028-02').to).toBe('2028-02-29');
    expect(eachDay('2026-12-30', '2027-01-02')).toEqual(['2026-12-30', '2026-12-31', '2027-01-01', '2027-01-02']);
  });

  it('attendance percentage counts late as present', () => {
    expect(percent({ present: 6, late: 2, absent: 1, leave: 1 })).toBe(80);
    expect(percent({ present: 0, late: 0, absent: 0, leave: 0 })).toBeNull();
  });
});
