import { normalizeTicker } from '../dto/fund.dto.js';
import { TRANSACTION_TYPES, FUNDING_SOURCES } from '../dto/transaction.dto.js';

export function calculateLotPL(tx, currentNav) {
  const nav = Number(currentNav) || 0;
  const units = Number(tx?.units) || 0;
  const amount = Number(tx?.amount) || 0;
  const type = String(tx?.type || TRANSACTION_TYPES.BUY).toUpperCase();

  if (type === TRANSACTION_TYPES.SELL) {
    return {
      currentValue: amount,
      pl: 0,
      plPercent: 0,
      isSell: true,
    };
  }

  const currentValue = units * nav;
  const pl = currentValue - amount;
  const plPercent = amount > 0 ? (pl / amount) * 100 : 0;

  return {
    currentValue,
    pl,
    plPercent,
    isSell: false,
  };
}

export function calculatePortfolio(funds = [], transactions = []) {
  const fundById = new Map();
  const fundByTicker = new Map();
  const stateByKey = new Map();

  let lastNavUpdatedAt = null;
  const platformSet = new Set();

  for (const fund of funds) {
    if (!fund) continue;
    const key = fund.id || normalizeTicker(fund.ticker);
    if (!key) continue;

    if (fund.id) fundById.set(fund.id, key);
    if (fund.ticker) fundByTicker.set(normalizeTicker(fund.ticker), key);
    if (fund.platform) platformSet.add(fund.platform);

    if (fund.navUpdatedAt) {
      if (!lastNavUpdatedAt || String(fund.navUpdatedAt) > String(lastNavUpdatedAt)) {
        lastNavUpdatedAt = fund.navUpdatedAt;
      }
    }

    stateByKey.set(key, {
      fundId: fund.id ?? key,
      ticker: normalizeTicker(fund.ticker),
      name: fund.name || '',
      platform: fund.platform || '',
      priceSource: fund.priceSource || 'settrade',
      currentNav: Number(fund.currentNav) || 0,
      navUpdatedAt: fund.navUpdatedAt || null,
      units: 0,
      costBasis: 0,
      principal: 0,
      dividendReinvested: 0,
      realizedPL: 0,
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
    let key =
      (tx.fundId && fundById.get(tx.fundId)) ||
      (ticker && fundByTicker.get(ticker)) ||
      tx.fundId ||
      ticker;

    if (!key) continue;

    if (!stateByKey.has(key)) {
      stateByKey.set(key, {
        fundId: tx.fundId || key,
        ticker,
        name: '',
        platform: '',
        priceSource: 'settrade',
        currentNav: Number(tx.navPrice) || 0,
        navUpdatedAt: null,
        units: 0,
        costBasis: 0,
        principal: 0,
        dividendReinvested: 0,
        realizedPL: 0,
        txCount: 0,
      });
    }

    const acc = stateByKey.get(key);
    const type = String(tx.type || TRANSACTION_TYPES.BUY).toUpperCase();
    const amount = Number(tx.amount) || 0;
    const navPrice = Number(tx.navPrice) || 0;
    const units =
      Number(tx.units) > 0
        ? Number(tx.units)
        : navPrice > 0
          ? amount / navPrice
          : 0;
    const isDividend = tx.fundingSource === FUNDING_SOURCES.DIVIDEND_REINVEST;

    acc.txCount += 1;

    const month = String(tx.date || '').slice(0, 7);
    if (/^\d{4}-\d{2}$/.test(month)) {
      if (!monthlyMap.has(month)) {
        monthlyMap.set(month, {
          month,
          principal: 0,
          dividendReinvested: 0,
          bought: 0,
          sold: 0,
          netInvested: 0,
          cumulativeInvested: 0,
        });
      }
      const m = monthlyMap.get(month);
      if (type === TRANSACTION_TYPES.SELL) {
        m.sold += amount;
        m.netInvested -= amount;
      } else {
        m.bought += amount;
        m.netInvested += amount;
        if (isDividend) {
          m.dividendReinvested += amount;
        } else {
          m.principal += amount;
        }
      }
    }

    if (type === TRANSACTION_TYPES.SELL) {
      if (acc.units > 0 && units > 0) {
        const avgCost = acc.costBasis / acc.units;
        const sellUnits = Math.min(units, acc.units);
        const costRemoved = avgCost * sellUnits;
        const remainingRatio =
          acc.units > 0 ? Math.max(0, (acc.units - sellUnits) / acc.units) : 0;

        acc.realizedPL += amount - costRemoved;
        acc.units = Math.max(0, acc.units - sellUnits);
        acc.costBasis = Math.max(0, acc.costBasis - costRemoved);
        acc.principal *= remainingRatio;
        acc.dividendReinvested *= remainingRatio;
      } else {
        acc.realizedPL += amount;
      }
    } else {
      acc.units += units;
      acc.costBasis += amount;
      if (isDividend) {
        acc.dividendReinvested += amount;
      } else {
        acc.principal += amount;
      }
    }
  }

  let totalMarketValue = 0;
  let totalPrincipal = 0;
  let totalDividendReinvested = 0;
  let totalCostBasis = 0;
  let totalUnrealizedPL = 0;
  let totalRealizedPL = 0;

  const holdings = [];

  for (const acc of stateByKey.values()) {
    const avgCost = acc.units > 0 ? acc.costBasis / acc.units : 0;
    const marketValue = acc.units * acc.currentNav;
    const unrealizedPL = marketValue - acc.costBasis;
    const netPL = unrealizedPL + acc.realizedPL;
    const unrealizedPLPercent =
      acc.costBasis > 0 ? (unrealizedPL / acc.costBasis) * 100 : 0;
    const netPLPercent = acc.costBasis > 0 ? (netPL / acc.costBasis) * 100 : 0;

    totalMarketValue += marketValue;
    totalPrincipal += acc.principal;
    totalDividendReinvested += acc.dividendReinvested;
    totalCostBasis += acc.costBasis;
    totalUnrealizedPL += unrealizedPL;
    totalRealizedPL += acc.realizedPL;

    holdings.push({
      ...acc,
      avgCost,
      totalInvested: acc.costBasis,
      marketValue,
      unrealizedPL,
      unrealizedPLPercent,
      netPL,
      netPLPercent,
      allocationPercent: 0,
    });
  }

  for (const h of holdings) {
    h.allocationPercent =
      totalMarketValue > 0 ? (h.marketValue / totalMarketValue) * 100 : 0;
  }

  holdings.sort((a, b) => b.marketValue - a.marketValue || a.ticker.localeCompare(b.ticker));

  const monthlySeries = [...monthlyMap.values()].sort((a, b) =>
    a.month.localeCompare(b.month),
  );
  let runningCumulative = 0;
  for (const point of monthlySeries) {
    runningCumulative += point.netInvested;
    point.cumulativeInvested = runningCumulative;
  }

  const netPL = totalUnrealizedPL + totalRealizedPL;
  const netPLPercent =
    totalCostBasis > 0 ? (netPL / totalCostBasis) * 100 : 0;
  const principalRatio =
    totalCostBasis > 0 ? (totalPrincipal / totalCostBasis) * 100 : 0;
  const activeFundCount = holdings.filter((h) => h.units > 0).length;

  const summary = {
    fundCount: activeFundCount,
    totalFunds: funds.length,
    totalMarketValue,
    totalPrincipal,
    totalDividendReinvested,
    totalInvested: totalCostBasis,
    totalCostBasis,
    unrealizedPL: totalUnrealizedPL,
    realizedPL: totalRealizedPL,
    netPL,
    netPLPercent,
    principalRatio,
    lastNavUpdatedAt,
  };

  const platforms = [...platformSet].sort((a, b) => a.localeCompare(b));

  return {
    summary,
    holdings,
    monthlySeries,
    platforms,
  };
}
