import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import {
  createAnnualSnapshotDTO,
  validateAnnualSnapshotInput,
  fromFirestoreAnnualSnapshot,
  toFirestoreAnnualSnapshot,
} from '../src/js/dto/annual-snapshot.dto.js';
import { calculateAnnualGrowth } from '../src/js/services/annual-growth.calc.js';
import { exportAnnualGrowthReport } from '../src/js/services/report.service.js';

describe('annual-snapshot.dto', () => {
  it('auto-sums breakdown fields into totalValueThb when totalValueThb is omitted or 0', () => {
    const dto = createAnnualSnapshotDTO({
      id: 'snap-2026',
      year: 2026,
      fundsValueThb: 120000.5,
      usStocksValueThb: 145851.57,
      otherValueThb: 10000,
      fxRate: 34.25,
      note: ' Snapshot ปลายปี ',
    });

    expect(dto.year).toBe(2026);
    expect(dto.totalValueThb).toBe(275852.07);
    expect(dto.fundsValueThb).toBe(120000.5);
    expect(dto.usStocksValueThb).toBe(145851.57);
    expect(dto.otherValueThb).toBe(10000);
    expect(dto.fxRate).toBe(34.25);
    expect(dto.note).toBe('Snapshot ปลายปี');
  });

  it('preserves explicit totalValueThb for historical years without breakdown', () => {
    const dto = createAnnualSnapshotDTO({
      year: 2023,
      totalValueThb: 70146.62,
      note: 'Historical',
    });

    expect(dto.year).toBe(2023);
    expect(dto.totalValueThb).toBe(70146.62);
    expect(dto.fundsValueThb).toBe(0);
    expect(dto.usStocksValueThb).toBe(0);
    expect(dto.otherValueThb).toBe(0);
  });

  it('validates annual snapshot inputs for valid and invalid cases', () => {
    expect(
      validateAnnualSnapshotInput({ year: 2023, totalValueThb: 70146.62 }),
    ).toEqual({ valid: true, errors: [] });

    // Valid when totalValueThb omitted but breakdown sum > 0
    expect(
      validateAnnualSnapshotInput({
        year: 2026,
        fundsValueThb: 50000,
        usStocksValueThb: 25000,
      }),
    ).toEqual({ valid: true, errors: [] });

    const invalid = validateAnnualSnapshotInput({
      year: 1999,
      totalValueThb: -100,
      fundsValueThb: -5,
      usStocksValueThb: -1,
      otherValueThb: -2,
      fxRate: -3,
    });
    expect(invalid.valid).toBe(false);
    expect(invalid.errors).toHaveLength(6);

    const missingTotal = validateAnnualSnapshotInput({ year: 2025 });
    expect(missingTotal.valid).toBe(false);
    expect(missingTotal.errors).toHaveLength(1);
  });

  it('maps to and from Firestore annual snapshot documents', () => {
    const snap = {
      id: 'doc-2024',
      data: () => ({
        year: 2024,
        totalValueThb: 170759.65,
        fundsValueThb: 170759.65,
        usStocksValueThb: 0,
        otherValueThb: 0,
        fxRate: 34.0,
        note: 'ปี 2024',
      }),
    };

    const dto = fromFirestoreAnnualSnapshot(snap);
    expect(dto.id).toBe('doc-2024');
    expect(dto.year).toBe(2024);
    expect(dto.totalValueThb).toBe(170759.65);

    const fsData = toFirestoreAnnualSnapshot(dto);
    expect(fsData).toEqual({
      year: 2024,
      totalValueThb: 170759.65,
      fundsValueThb: 170759.65,
      usStocksValueThb: 0,
      otherValueThb: 0,
      fxRate: 34.0,
      note: 'ปี 2024',
    });
  });
});

describe('annual-growth.calc — calculateAnnualGrowth', () => {
  it('matches exact YoY growth and CAGR for user real data (2023, 2024, 2025)', () => {
    // Pass unsorted to also verify sorting by year ascending
    const snapshots = [
      { id: 's3', year: 2025, totalValueThb: 265852.07 },
      { id: 's1', year: 2023, totalValueThb: 70146.62 },
      { id: 's2', year: 2024, totalValueThb: 170759.65 },
    ];

    const { rows, summary } = calculateAnnualGrowth(snapshots);

    expect(rows.map((r) => r.year)).toEqual([2023, 2024, 2025]);

    // 2023: Base year -> 100.00%
    expect(rows[0].isBaseYear).toBe(true);
    expect(rows[0].prevYear).toBeNull();
    expect(rows[0].growthAmountThb).toBeCloseTo(70146.62, 2);
    expect(rows[0].growthPercent).toBeCloseTo(100, 2);

    // 2024: (170759.65 - 70146.62) / 70146.62 * 100 = 143.43247... -> 143.43%
    expect(rows[1].isBaseYear).toBe(false);
    expect(rows[1].prevYear).toBe(2023);
    expect(rows[1].growthAmountThb).toBeCloseTo(100613.03, 2);
    expect(rows[1].growthPercent).toBeCloseTo(143.43, 2);

    // 2025: (265852.07 - 170759.65) / 170759.65 * 100 = 55.68787... -> 55.69%
    expect(rows[2].isBaseYear).toBe(false);
    expect(rows[2].prevYear).toBe(2024);
    expect(rows[2].growthAmountThb).toBeCloseTo(95092.42, 2);
    expect(rows[2].growthPercent).toBeCloseTo(55.69, 2);

    // Summary & CAGR: ((265852.07 / 70146.62) ** (1 / 2) - 1) * 100 = 94.6776...%
    const expectedCagr =
      (Math.pow(265852.07 / 70146.62, 1 / 2) - 1) * 100;
    expect(summary.yearCount).toBe(3);
    expect(summary.firstYear).toBe(2023);
    expect(summary.latestYear).toBe(2025);
    expect(summary.latestValueThb).toBeCloseTo(265852.07, 2);
    expect(summary.latestGrowthAmountThb).toBeCloseTo(95092.42, 2);
    expect(summary.latestGrowthPercent).toBeCloseTo(55.69, 2);
    expect(summary.latestIsBaseYear).toBe(false);
    expect(summary.totalGrowthAmountThb).toBeCloseTo(265852.07 - 70146.62, 2);
    expect(summary.totalGrowthPercent).toBeCloseTo(
      ((265852.07 - 70146.62) / 70146.62) * 100,
      2,
    );
    expect(summary.cagrPercent).toBeCloseTo(expectedCagr, 4);
  });

  it('handles a negative growth year accurately', () => {
    const { rows, summary } = calculateAnnualGrowth([
      { year: 2024, totalValueThb: 200000 },
      { year: 2025, totalValueThb: 150000 },
    ]);

    expect(rows[1].growthAmountThb).toBeCloseTo(-50000, 2);
    expect(rows[1].growthPercent).toBeCloseTo(-25, 2);
    expect(summary.latestGrowthPercent).toBeCloseTo(-25, 2);
    expect(summary.cagrPercent).toBeCloseTo(-25, 2);
  });

  it('handles empty snapshots gracefully', () => {
    const res = calculateAnnualGrowth([]);
    expect(res.rows).toEqual([]);
    expect(res.summary.yearCount).toBe(0);
    expect(res.summary.cagrPercent).toBeNull();
  });
});

describe('report.service — exportAnnualGrowthReport', () => {
  let writtenHtml = '';

  beforeEach(() => {
    writtenHtml = '';
    const mockWin = {
      document: {
        open: vi.fn(),
        write: vi.fn((html) => {
          writtenHtml = html;
        }),
        close: vi.fn(),
      },
      focus: vi.fn(),
    };
    vi.stubGlobal('window', { open: vi.fn(() => mockWin) });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('exports CSV (UTF-8 BOM) and PDF print HTML for annual growth data', () => {
    const growthData = calculateAnnualGrowth([
      { year: 2023, totalValueThb: 70146.62, note: 'เริ่มต้น' },
      { year: 2024, totalValueThb: 170759.65, note: 'DCA ต่อเนื่อง' },
      { year: 2025, totalValueThb: 265852.07, note: 'เพิ่มหุ้นสหรัฐฯ' },
    ]);

    const csv = exportAnnualGrowthReport('csv', { growthData });
    expect(csv.startsWith('\uFEFF')).toBe(true);
    expect(csv).toContain('2023');
    expect(csv).toContain('70146.62');
    expect(csv).toContain('143.43');
    expect(csv).toContain('55.69');

    const opened = exportAnnualGrowthReport('pdf', { growthData });
    expect(opened).toBe(true);
    expect(writtenHtml).toContain('2023');
    expect(writtenHtml).toContain('2025');
    expect(writtenHtml).toContain('265,852.07');
    expect(writtenHtml).toContain('143.43%');
  });
});
