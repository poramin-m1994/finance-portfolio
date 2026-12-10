export const ASSET_TYPES = Object.freeze({
  MUTUAL_FUND: 'MUTUAL_FUND',
  US_STOCK: 'US_STOCK',
});

export const ASSET_TYPE_LABELS = Object.freeze({
  MUTUAL_FUND: 'กองทุนรวม',
  US_STOCK: 'หุ้นสหรัฐฯ',
});

export function calculateOverviewPortfolio({
  fundsPortfolio = null,
  usPortfolio = null,
  currentFxRate = 34.0,
} = {}) {
  const fxRate = Number(currentFxRate) > 0 ? Number(currentFxRate) : 34.0;

  const fundSummary = fundsPortfolio?.summary || {};
  const fundHoldings = Array.isArray(fundsPortfolio?.holdings)
    ? fundsPortfolio.holdings
    : [];
  const fundMonthly = Array.isArray(fundsPortfolio?.monthlySeries)
    ? fundsPortfolio.monthlySeries
    : [];

  const usSummary = usPortfolio?.summary || {};
  const usHoldings = Array.isArray(usPortfolio?.holdings)
    ? usPortfolio.holdings
    : [];
  const usMonthly = Array.isArray(usPortfolio?.monthlySeries)
    ? usPortfolio.monthlySeries
    : [];

  const fundMarketValueThb = Number(fundSummary.totalMarketValue) || 0;
  const fundCostBasisThb = Number(fundSummary.totalCostBasis) || 0;
  const fundUnrealizedPLThb = Number(fundSummary.unrealizedPL) || 0;
  const fundRealizedPLThb = Number(fundSummary.realizedPL) || 0;
  const fundNetPLThb = Number(fundSummary.netPL) || 0;
  const fundNetPLPercent =
    fundCostBasisThb > 0 ? (fundNetPLThb / fundCostBasisThb) * 100 : 0;
  const mutualFundCount = Number(fundSummary.fundCount) || 0;

  const usMarketValueUsd = Number(usSummary.totalMarketValueUsd) || 0;
  const usCostBasisUsd = Number(usSummary.totalCostBasisUsd) || 0;
  const usNetPLUsd = Number(usSummary.netPLUsd) || 0;
  const usMarketValueThb =
    Number(usSummary.totalMarketValueThb) || usMarketValueUsd * fxRate;
  const usCostBasisThb = Number(usSummary.totalCostBasisThb) || 0;
  const usUnrealizedPLThb = Number(usSummary.unrealizedPLThb) || 0;
  const usRealizedPLThb = Number(usSummary.realizedPLThb) || 0;
  const usNetPLThb = Number(usSummary.netPLThb) || 0;
  const usNetPLPercent =
    usCostBasisThb > 0 ? (usNetPLThb / usCostBasisThb) * 100 : 0;
  const usStockCount = Number(usSummary.stockCount) || 0;

  const totalMarketValueThb = fundMarketValueThb + usMarketValueThb;
  const totalCostBasisThb = fundCostBasisThb + usCostBasisThb;
  const totalUnrealizedPLThb = fundUnrealizedPLThb + usUnrealizedPLThb;
  const totalRealizedPLThb = fundRealizedPLThb + usRealizedPLThb;
  const netPLThb = fundNetPLThb + usNetPLThb;
  const netPLPercent =
    totalCostBasisThb > 0 ? (netPLThb / totalCostBasisThb) * 100 : 0;
  const totalAssetCount = mutualFundCount + usStockCount;

  const assetTypes = [
    {
      key: ASSET_TYPES.MUTUAL_FUND,
      label: ASSET_TYPE_LABELS.MUTUAL_FUND,
      href: 'funds-dashboard.html',
      color: '#0ea5e9',
      marketValueThb: fundMarketValueThb,
      costBasisThb: fundCostBasisThb,
      unrealizedPLThb: fundUnrealizedPLThb,
      realizedPLThb: fundRealizedPLThb,
      netPLThb: fundNetPLThb,
      netPLPercent: fundNetPLPercent,
      allocationPercent:
        totalMarketValueThb > 0
          ? (fundMarketValueThb / totalMarketValueThb) * 100
          : 0,
      assetCount: mutualFundCount,
    },
    {
      key: ASSET_TYPES.US_STOCK,
      label: ASSET_TYPE_LABELS.US_STOCK,
      href: 'us-dashboard.html',
      color: '#22c55e',
      marketValueThb: usMarketValueThb,
      costBasisThb: usCostBasisThb,
      unrealizedPLThb: usUnrealizedPLThb,
      realizedPLThb: usRealizedPLThb,
      netPLThb: usNetPLThb,
      netPLPercent: usNetPLPercent,
      allocationPercent:
        totalMarketValueThb > 0
          ? (usMarketValueThb / totalMarketValueThb) * 100
          : 0,
      assetCount: usStockCount,
      marketValueUsd: usMarketValueUsd,
      costBasisUsd: usCostBasisUsd,
      netPLUsd: usNetPLUsd,
    },
  ];

  // Merge monthly series by month
  const monthlyMap = new Map();
  const ensureMonth = (month) => {
    if (!monthlyMap.has(month)) {
      monthlyMap.set(month, {
        month,
        mutualFundInvested: 0,
        usStockInvested: 0,
        totalNetInvested: 0,
        cumulativeInvested: 0,
      });
    }
    return monthlyMap.get(month);
  };

  for (const m of fundMonthly) {
    if (!m?.month) continue;
    const entry = ensureMonth(m.month);
    const val = Number(m.netInvested) || 0;
    entry.mutualFundInvested += val;
    entry.totalNetInvested += val;
  }

  for (const m of usMonthly) {
    if (!m?.month) continue;
    const entry = ensureMonth(m.month);
    const val = Number(m.netInvestedThb) || 0;
    entry.usStockInvested += val;
    entry.totalNetInvested += val;
  }

  const combinedMonthlySeries = [...monthlyMap.values()].sort((a, b) =>
    a.month.localeCompare(b.month),
  );
  let runningCumulative = 0;
  for (const point of combinedMonthlySeries) {
    runningCumulative += point.totalNetInvested;
    point.cumulativeInvested = runningCumulative;
  }

  // Combine top holdings across all asset types (in THB)
  const topHoldings = [];

  for (const h of fundHoldings) {
    const marketValueThb = Number(h?.marketValue) || 0;
    const costBasisThb = Number(h?.costBasis) || 0;
    if (marketValueThb <= 0 && (Number(h?.units) || 0) <= 0) continue;
    const plThb = Number(h?.netPL) || 0;
    topHoldings.push({
      assetType: ASSET_TYPES.MUTUAL_FUND,
      assetTypeLabel: ASSET_TYPE_LABELS.MUTUAL_FUND,
      ticker: h.ticker || '',
      name: h.name || '',
      platform: h.platform || '',
      marketValueThb,
      costBasisThb,
      netPLThb: plThb,
      netPLPercent: costBasisThb > 0 ? (plThb / costBasisThb) * 100 : 0,
      allocationPercent:
        totalMarketValueThb > 0
          ? (marketValueThb / totalMarketValueThb) * 100
          : 0,
    });
  }

  for (const h of usHoldings) {
    const marketValueThb = Number(h?.marketValueThb) || 0;
    const costBasisThb = Number(h?.costBasisThb) || 0;
    if (marketValueThb <= 0 && (Number(h?.shares) || 0) <= 0) continue;
    const plThb = Number(h?.netPLThb) || 0;
    topHoldings.push({
      assetType: ASSET_TYPES.US_STOCK,
      assetTypeLabel: ASSET_TYPE_LABELS.US_STOCK,
      ticker: h.ticker || '',
      name: h.name || '',
      platform: h.platform || '',
      marketValueThb,
      costBasisThb,
      netPLThb: plThb,
      netPLPercent: costBasisThb > 0 ? (plThb / costBasisThb) * 100 : 0,
      allocationPercent:
        totalMarketValueThb > 0
          ? (marketValueThb / totalMarketValueThb) * 100
          : 0,
    });
  }

  topHoldings.sort(
    (a, b) =>
      b.marketValueThb - a.marketValueThb || a.ticker.localeCompare(b.ticker),
  );

  const summary = {
    totalMarketValueThb,
    totalCostBasisThb,
    totalInvestedThb: totalCostBasisThb,
    totalUnrealizedPLThb,
    totalRealizedPLThb,
    netPLThb,
    netPLPercent,
    totalAssetCount,
    mutualFundCount,
    usStockCount,
    currentFxRate: fxRate,
  };

  return {
    summary,
    assetTypes,
    combinedMonthlySeries,
    topHoldings,
  };
}
