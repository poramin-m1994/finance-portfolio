export function calculateAnnualGrowth(snapshots = []) {
  const validList = (Array.isArray(snapshots) ? snapshots : [])
    .filter((s) => s && Number.isFinite(Number(s.year)))
    .map((s) => ({
      ...s,
      year: Math.trunc(Number(s.year)),
      totalValueThb: Number(s.totalValueThb) || 0,
      fundsValueThb: Number(s.fundsValueThb) || 0,
      usStocksValueThb: Number(s.usStocksValueThb) || 0,
      otherValueThb: Number(s.otherValueThb) || 0,
      fxRate: Number(s.fxRate) || 0,
      note: String(s.note ?? '').trim(),
    }))
    .sort((a, b) => a.year - b.year);

  const rows = validList.map((snapshot, index) => {
    if (index === 0) {
      return {
        ...snapshot,
        prevYear: null,
        prevValueThb: null,
        growthAmountThb: snapshot.totalValueThb,
        growthPercent: 100,
        isBaseYear: true,
      };
    }

    const prev = validList[index - 1];
    const growthAmountThb = snapshot.totalValueThb - prev.totalValueThb;
    const growthPercent =
      prev.totalValueThb > 0
        ? (growthAmountThb / prev.totalValueThb) * 100
        : 0;

    return {
      ...snapshot,
      prevYear: prev.year,
      prevValueThb: prev.totalValueThb,
      growthAmountThb,
      growthPercent,
      isBaseYear: false,
    };
  });

  if (rows.length === 0) {
    return {
      rows: [],
      summary: {
        yearCount: 0,
        firstYear: null,
        firstValueThb: 0,
        latestYear: null,
        latestValueThb: 0,
        latestGrowthAmountThb: 0,
        latestGrowthPercent: 0,
        latestIsBaseYear: false,
        totalGrowthAmountThb: 0,
        totalGrowthPercent: 0,
        cagrPercent: null,
      },
    };
  }

  const first = rows[0];
  const latest = rows[rows.length - 1];
  const yearSpan = latest.year - first.year;

  const totalGrowthAmountThb =
    rows.length > 1
      ? latest.totalValueThb - first.totalValueThb
      : latest.totalValueThb;

  const totalGrowthPercent =
    rows.length > 1
      ? first.totalValueThb > 0
        ? ((latest.totalValueThb - first.totalValueThb) / first.totalValueThb) * 100
        : 0
      : 100;

  const cagrPercent =
    yearSpan > 0 && first.totalValueThb > 0 && latest.totalValueThb > 0
      ? (Math.pow(latest.totalValueThb / first.totalValueThb, 1 / yearSpan) - 1) * 100
      : null;

  return {
    rows,
    summary: {
      yearCount: rows.length,
      firstYear: first.year,
      firstValueThb: first.totalValueThb,
      latestYear: latest.year,
      latestValueThb: latest.totalValueThb,
      latestGrowthAmountThb: latest.growthAmountThb,
      latestGrowthPercent: latest.growthPercent,
      latestIsBaseYear: latest.isBaseYear,
      totalGrowthAmountThb,
      totalGrowthPercent,
      cagrPercent,
    },
  };
}
