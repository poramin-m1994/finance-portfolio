import {
  normalizeTicker,
  US_ASSET_SUBTYPES,
  US_ASSET_SUBTYPE_LABELS,
} from '../dto/us-stock.dto.js';
import { TRANSACTION_TYPES, FUNDING_SOURCES } from '../dto/us-transaction.dto.js';

export function calculateUsLotPL(tx, currentPriceUsd, currentFxRate) {
  const priceUsd = Number(currentPriceUsd) || 0;
  const txFxRate = Number(tx?.fxRate) || 0;
  const fxRate = Number(currentFxRate) > 0 ? Number(currentFxRate) : txFxRate;

  const amountUsd = Number(tx?.amountUsd) || 0;
  const txPriceUsd = Number(tx?.priceUsd) || 0;
  const shares =
    Number(tx?.shares) > 0
      ? Number(tx.shares)
      : txPriceUsd > 0
        ? amountUsd / txPriceUsd
        : 0;
  const amountThb =
    Number(tx?.amountThb) > 0 ? Number(tx.amountThb) : amountUsd * txFxRate;
  const type = String(tx?.type || TRANSACTION_TYPES.BUY).toUpperCase();

  if (type === TRANSACTION_TYPES.SELL) {
    return {
      currentValueUsd: amountUsd,
      plUsd: 0,
      plUsdPercent: 0,
      currentValueThb: amountThb,
      plThb: 0,
      plThbPercent: 0,
      fxImpactThb: 0,
      isSell: true,
    };
  }

  const currentValueUsd = shares * priceUsd;
  const plUsd = currentValueUsd - amountUsd;
  const plUsdPercent = amountUsd > 0 ? (plUsd / amountUsd) * 100 : 0;

  const currentValueThb = currentValueUsd * fxRate;
  const plThb = currentValueThb - amountThb;
  const plThbPercent = amountThb > 0 ? (plThb / amountThb) * 100 : 0;
  const fxImpactThb = plThb - plUsd * fxRate;

  return {
    currentValueUsd,
    plUsd,
    plUsdPercent,
    currentValueThb,
    plThb,
    plThbPercent,
    fxImpactThb,
    isSell: false,
  };
}

export function calculateUsPortfolio(
  stocks = [],
  transactions = [],
  currentFxRate = 34.0,
) {
  const fxRate = Number(currentFxRate) > 0 ? Number(currentFxRate) : 34.0;

  const stockById = new Map();
  const stockByTicker = new Map();
  const stateByKey = new Map();

  let lastPriceUpdatedAt = null;
  const platformSet = new Set();

  for (const stock of stocks) {
    if (!stock) continue;
    const key = stock.id || normalizeTicker(stock.ticker);
    if (!key) continue;

    if (stock.id) stockById.set(stock.id, key);
    if (stock.ticker) stockByTicker.set(normalizeTicker(stock.ticker), key);
    if (stock.platform) platformSet.add(stock.platform);

    if (stock.priceUpdatedAt) {
      if (
        !lastPriceUpdatedAt ||
        String(stock.priceUpdatedAt) > String(lastPriceUpdatedAt)
      ) {
        lastPriceUpdatedAt = stock.priceUpdatedAt;
      }
    }

    const subtype =
      String(stock.assetSubtype || US_ASSET_SUBTYPES.STOCK).toUpperCase() ===
      US_ASSET_SUBTYPES.ETF
        ? US_ASSET_SUBTYPES.ETF
        : US_ASSET_SUBTYPES.STOCK;

    stateByKey.set(key, {
      stockId: stock.id ?? key,
      ticker: normalizeTicker(stock.ticker),
      name: stock.name || '',
      assetSubtype: subtype,
      platform: stock.platform || '',
      priceSource: stock.priceSource || 'yahoo',
      currentPriceUsd: Number(stock.currentPriceUsd) || 0,
      priceUpdatedAt: stock.priceUpdatedAt || null,
      shares: 0,
      costBasisUsd: 0,
      principalUsd: 0,
      dividendReinvestedUsd: 0,
      realizedPLUsd: 0,
      costBasisThb: 0,
      principalThb: 0,
      dividendReinvestedThb: 0,
      realizedPLThb: 0,
      txCount: 0,
    });
  }

  // Sort chronologically (BUY before SELL on the same date)
  const sortedTx = [...transactions].sort((a, b) => {
    const dateA = String(a?.date || '');
    const dateB = String(b?.date || '');
    if (dateA !== dateB) return dateA.localeCompare(dateB);
    const typeA = String(a?.type || 'BUY').toUpperCase();
    const typeB = String(b?.type || 'BUY').toUpperCase();
    if (typeA !== typeB) return typeA === 'BUY' ? -1 : 1;
    return String(a?.createdAt || '').localeCompare(String(b?.createdAt || ''));
  });

  const monthlyMap = new Map();

  for (const tx of sortedTx) {
    if (!tx) continue;

    const ticker = normalizeTicker(tx.ticker);
    const key =
      (tx.stockId && stockById.get(tx.stockId)) ||
      (ticker && stockByTicker.get(ticker)) ||
      tx.stockId ||
      ticker;

    if (!key) continue;

    if (!stateByKey.has(key)) {
      stateByKey.set(key, {
        stockId: tx.stockId || key,
        ticker,
        name: '',
        assetSubtype: US_ASSET_SUBTYPES.STOCK,
        platform: '',
        priceSource: 'yahoo',
        currentPriceUsd: Number(tx.priceUsd) || 0,
        priceUpdatedAt: null,
        shares: 0,
        costBasisUsd: 0,
        principalUsd: 0,
        dividendReinvestedUsd: 0,
        realizedPLUsd: 0,
        costBasisThb: 0,
        principalThb: 0,
        dividendReinvestedThb: 0,
        realizedPLThb: 0,
        txCount: 0,
      });
    }

    const acc = stateByKey.get(key);
    const type = String(tx.type || TRANSACTION_TYPES.BUY).toUpperCase();
    const priceUsd = Number(tx.priceUsd) || 0;
    const txFx = Number(tx.fxRate) > 0 ? Number(tx.fxRate) : fxRate;
    const amountUsd =
      Number(tx.amountUsd) > 0
        ? Number(tx.amountUsd)
        : Number(tx.amountThb) > 0 && txFx > 0
          ? Number(tx.amountThb) / txFx
          : 0;
    const amountThb =
      Number(tx.amountThb) > 0 ? Number(tx.amountThb) : amountUsd * txFx;
    const shares =
      Number(tx.shares) > 0
        ? Number(tx.shares)
        : priceUsd > 0
          ? amountUsd / priceUsd
          : 0;
    const isDividend = tx.fundingSource === FUNDING_SOURCES.DIVIDEND_REINVEST;

    acc.txCount += 1;

    const month = String(tx.date || '').slice(0, 7);
    if (/^\d{4}-\d{2}$/.test(month)) {
      if (!monthlyMap.has(month)) {
        monthlyMap.set(month, {
          month,
          principalUsd: 0,
          dividendReinvestedUsd: 0,
          boughtUsd: 0,
          soldUsd: 0,
          netInvestedUsd: 0,
          cumulativeInvestedUsd: 0,
          principalThb: 0,
          dividendReinvestedThb: 0,
          boughtThb: 0,
          soldThb: 0,
          netInvestedThb: 0,
          cumulativeInvestedThb: 0,
        });
      }
      const m = monthlyMap.get(month);
      if (type === TRANSACTION_TYPES.SELL) {
        m.soldUsd += amountUsd;
        m.netInvestedUsd -= amountUsd;
        m.soldThb += amountThb;
        m.netInvestedThb -= amountThb;
      } else {
        m.boughtUsd += amountUsd;
        m.netInvestedUsd += amountUsd;
        m.boughtThb += amountThb;
        m.netInvestedThb += amountThb;
        if (isDividend) {
          m.dividendReinvestedUsd += amountUsd;
          m.dividendReinvestedThb += amountThb;
        } else {
          m.principalUsd += amountUsd;
          m.principalThb += amountThb;
        }
      }
    }

    if (type === TRANSACTION_TYPES.SELL) {
      if (acc.shares > 0 && shares > 0) {
        const sellShares = Math.min(shares, acc.shares);
        const avgCostUsd = acc.costBasisUsd / acc.shares;
        const avgCostThb = acc.costBasisThb / acc.shares;
        const costRemovedUsd = avgCostUsd * sellShares;
        const costRemovedThb = avgCostThb * sellShares;
        const remainingRatio = Math.max(0, (acc.shares - sellShares) / acc.shares);

        acc.realizedPLUsd += amountUsd - costRemovedUsd;
        acc.realizedPLThb += amountThb - costRemovedThb;
        acc.shares = Math.max(0, acc.shares - sellShares);
        acc.costBasisUsd = Math.max(0, acc.costBasisUsd - costRemovedUsd);
        acc.costBasisThb = Math.max(0, acc.costBasisThb - costRemovedThb);
        acc.principalUsd *= remainingRatio;
        acc.dividendReinvestedUsd *= remainingRatio;
        acc.principalThb *= remainingRatio;
        acc.dividendReinvestedThb *= remainingRatio;
      } else {
        acc.realizedPLUsd += amountUsd;
        acc.realizedPLThb += amountThb;
      }
    } else {
      acc.shares += shares;
      acc.costBasisUsd += amountUsd;
      acc.costBasisThb += amountThb;
      if (isDividend) {
        acc.dividendReinvestedUsd += amountUsd;
        acc.dividendReinvestedThb += amountThb;
      } else {
        acc.principalUsd += amountUsd;
        acc.principalThb += amountThb;
      }
    }
  }

  let totalMarketValueUsd = 0;
  let totalPrincipalUsd = 0;
  let totalDividendReinvestedUsd = 0;
  let totalCostBasisUsd = 0;
  let totalUnrealizedPLUsd = 0;
  let totalRealizedPLUsd = 0;

  let totalMarketValueThb = 0;
  let totalPrincipalThb = 0;
  let totalDividendReinvestedThb = 0;
  let totalCostBasisThb = 0;
  let totalUnrealizedPLThb = 0;
  let totalRealizedPLThb = 0;

  const holdings = [];

  for (const acc of stateByKey.values()) {
    const avgCostUsd = acc.shares > 0 ? acc.costBasisUsd / acc.shares : 0;
    const avgCostThb = acc.shares > 0 ? acc.costBasisThb / acc.shares : 0;

    const marketValueUsd = acc.shares * acc.currentPriceUsd;
    const unrealizedPLUsd = marketValueUsd - acc.costBasisUsd;
    const netPLUsd = unrealizedPLUsd + acc.realizedPLUsd;
    const unrealizedPLUsdPercent =
      acc.costBasisUsd > 0 ? (unrealizedPLUsd / acc.costBasisUsd) * 100 : 0;
    const netPLUsdPercent =
      acc.costBasisUsd > 0 ? (netPLUsd / acc.costBasisUsd) * 100 : 0;

    const marketValueThb = marketValueUsd * fxRate;
    const unrealizedPLThb = marketValueThb - acc.costBasisThb;
    const netPLThb = unrealizedPLThb + acc.realizedPLThb;
    const unrealizedPLThbPercent =
      acc.costBasisThb > 0 ? (unrealizedPLThb / acc.costBasisThb) * 100 : 0;
    const netPLThbPercent =
      acc.costBasisThb > 0 ? (netPLThb / acc.costBasisThb) * 100 : 0;

    totalMarketValueUsd += marketValueUsd;
    totalPrincipalUsd += acc.principalUsd;
    totalDividendReinvestedUsd += acc.dividendReinvestedUsd;
    totalCostBasisUsd += acc.costBasisUsd;
    totalUnrealizedPLUsd += unrealizedPLUsd;
    totalRealizedPLUsd += acc.realizedPLUsd;

    totalMarketValueThb += marketValueThb;
    totalPrincipalThb += acc.principalThb;
    totalDividendReinvestedThb += acc.dividendReinvestedThb;
    totalCostBasisThb += acc.costBasisThb;
    totalUnrealizedPLThb += unrealizedPLThb;
    totalRealizedPLThb += acc.realizedPLThb;

    holdings.push({
      ...acc,
      avgCostUsd,
      avgCostThb,
      totalInvestedUsd: acc.costBasisUsd,
      totalInvestedThb: acc.costBasisThb,
      marketValueUsd,
      unrealizedPLUsd,
      unrealizedPLUsdPercent,
      netPLUsd,
      netPLUsdPercent,
      marketValueThb,
      unrealizedPLThb,
      unrealizedPLThbPercent,
      netPLThb,
      netPLThbPercent,
      allocationPercent: 0,
    });
  }

  for (const h of holdings) {
    h.allocationPercent =
      totalMarketValueUsd > 0 ? (h.marketValueUsd / totalMarketValueUsd) * 100 : 0;
  }

  holdings.sort(
    (a, b) => b.marketValueUsd - a.marketValueUsd || a.ticker.localeCompare(b.ticker),
  );

  // Build subtype breakdown (STOCK vs ETF)
  const subtypeMap = new Map([
    [
      US_ASSET_SUBTYPES.STOCK,
      {
        subtype: US_ASSET_SUBTYPES.STOCK,
        label: US_ASSET_SUBTYPE_LABELS.STOCK,
        count: 0,
        marketValueUsd: 0,
        marketValueThb: 0,
        costBasisUsd: 0,
        costBasisThb: 0,
        netPLUsd: 0,
        netPLThb: 0,
        allocationPercent: 0,
      },
    ],
    [
      US_ASSET_SUBTYPES.ETF,
      {
        subtype: US_ASSET_SUBTYPES.ETF,
        label: US_ASSET_SUBTYPE_LABELS.ETF,
        count: 0,
        marketValueUsd: 0,
        marketValueThb: 0,
        costBasisUsd: 0,
        costBasisThb: 0,
        netPLUsd: 0,
        netPLThb: 0,
        allocationPercent: 0,
      },
    ],
  ]);

  for (const h of holdings) {
    const bucket = subtypeMap.get(h.assetSubtype) || subtypeMap.get(US_ASSET_SUBTYPES.STOCK);
    if (h.shares > 0) bucket.count += 1;
    bucket.marketValueUsd += h.marketValueUsd;
    bucket.marketValueThb += h.marketValueThb;
    bucket.costBasisUsd += h.costBasisUsd;
    bucket.costBasisThb += h.costBasisThb;
    bucket.netPLUsd += h.netPLUsd;
    bucket.netPLThb += h.netPLThb;
  }

  const subtypeBreakdown = [...subtypeMap.values()].map((item) => ({
    ...item,
    allocationPercent:
      totalMarketValueUsd > 0
        ? (item.marketValueUsd / totalMarketValueUsd) * 100
        : 0,
  }));

  const monthlySeries = [...monthlyMap.values()].sort((a, b) =>
    a.month.localeCompare(b.month),
  );
  let runningUsd = 0;
  let runningThb = 0;
  for (const point of monthlySeries) {
    runningUsd += point.netInvestedUsd;
    runningThb += point.netInvestedThb;
    point.cumulativeInvestedUsd = runningUsd;
    point.cumulativeInvestedThb = runningThb;
  }

  const netPLUsd = totalUnrealizedPLUsd + totalRealizedPLUsd;
  const netPLUsdPercent =
    totalCostBasisUsd > 0 ? (netPLUsd / totalCostBasisUsd) * 100 : 0;

  const netPLThb = totalUnrealizedPLThb + totalRealizedPLThb;
  const netPLThbPercent =
    totalCostBasisThb > 0 ? (netPLThb / totalCostBasisThb) * 100 : 0;

  const principalRatio =
    totalCostBasisUsd > 0 ? (totalPrincipalUsd / totalCostBasisUsd) * 100 : 0;
  const activeStockCount = holdings.filter((h) => h.shares > 0).length;

  const summary = {
    stockCount: activeStockCount,
    totalStocks: stocks.length,
    currentFxRate: fxRate,
    totalMarketValueUsd,
    totalPrincipalUsd,
    totalDividendReinvestedUsd,
    totalInvestedUsd: totalCostBasisUsd,
    totalCostBasisUsd,
    unrealizedPLUsd: totalUnrealizedPLUsd,
    realizedPLUsd: totalRealizedPLUsd,
    netPLUsd,
    netPLUsdPercent,
    totalMarketValueThb,
    totalPrincipalThb,
    totalDividendReinvestedThb,
    totalInvestedThb: totalCostBasisThb,
    totalCostBasisThb,
    unrealizedPLThb: totalUnrealizedPLThb,
    realizedPLThb: totalRealizedPLThb,
    netPLThb,
    netPLThbPercent,
    principalRatio,
    lastPriceUpdatedAt,
  };

  const platforms = [...platformSet].sort((a, b) => a.localeCompare(b));

  return {
    summary,
    holdings,
    subtypeBreakdown,
    monthlySeries,
    platforms,
  };
}
