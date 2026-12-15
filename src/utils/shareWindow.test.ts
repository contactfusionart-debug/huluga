import { describe, it, expect } from 'vitest';
import {
  isShareEnrollmentWindowOpen,
  getShareEnrollmentWindowStatus,
} from './shareWindow';

describe('Share Enrollment Window (Dec 15 – Dec 31)', () => {
  it('is closed on December 14 (Manila time)', () => {
    const dec14 = new Date('2026-12-14T10:00:00+08:00');
    expect(isShareEnrollmentWindowOpen(dec14)).toBe(false);
    const status = getShareEnrollmentWindowStatus(dec14);
    expect(status.isOpen).toBe(false);
    expect(status.daysRemaining).toBe(0);
    expect(status.statusLabel).toContain('Dec 15');
  });

  it('is open on December 15 (start boundary)', () => {
    const dec15 = new Date('2026-12-15T00:05:00+08:00');
    expect(isShareEnrollmentWindowOpen(dec15)).toBe(true);
    const status = getShareEnrollmentWindowStatus(dec15);
    expect(status.isOpen).toBe(true);
    expect(status.daysRemaining).toBe(17);
  });

  it('is open on December 25 and December 31 (end boundary)', () => {
    const dec25 = new Date('2026-12-25T15:00:00+08:00');
    expect(isShareEnrollmentWindowOpen(dec25)).toBe(true);
    expect(getShareEnrollmentWindowStatus(dec25).daysRemaining).toBe(7);

    const dec31 = new Date('2026-12-31T23:55:00+08:00');
    expect(isShareEnrollmentWindowOpen(dec31)).toBe(true);
    expect(getShareEnrollmentWindowStatus(dec31).daysRemaining).toBe(1);
  });

  it('is closed on January 1 and mid-year dates', () => {
    const jan1 = new Date('2027-01-01T00:05:00+08:00');
    expect(isShareEnrollmentWindowOpen(jan1)).toBe(false);

    const jun15 = new Date('2026-06-15T12:00:00+08:00');
    expect(isShareEnrollmentWindowOpen(jun15)).toBe(false);
  });
});
