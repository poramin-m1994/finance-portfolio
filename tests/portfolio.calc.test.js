import { describe, it, expect } from 'vitest';
import {
  calculatePortfolio,
  calculateLotPL,
} from '../src/js/services/portfolio.calc.js';

describe('portfolio.calc — calculateLotPL', () => {
  it('matches Image 3 SCBNDQ(SSF) sample lot (1000 THB @ 9.6004 = 104.1623 units, currentNav 13.6406 -> P/L 420.84)', () => {
    const tx = {
      type: 'BUY',
      navPrice: 9.6004,
      amount: 1000,
      units: 104.1623,
      fundingSource: 'PRINCIPAL',
    };
    const result = calculateLotPL(tx, 13.6406);

    expect(result.isSell).toBe(false);
    expect(result.currentValue).toBeCloseTo(1420.84, 2);
    expect(result.pl).toBeCloseTo(420.84, 2);
    expect(result.plPercent).toBeCloseTo(42.08, 2);
  });

  it('returns zero unrealized P/L and isSell=true for SELL transactions', () => {
    const result = calculateLotPL(
      { type: 'SELL', amount: 5000, units: 400 },
      13.6406,
    );
    expect(result).toEqual({
      currentValue: 5000,
      pl: 0,
      plPercent: 0,
      isSell: true,
    });
  });
});

describe('portfolio.calc — calculatePortfolio', () => {
  it('computes Weighted Average Cost, Principal vs Reinvested Dividend, and P/L across BUY + SELL', () => {
    const funds = [
      {
        id: 'f1',
        ticker: 'SCBNDQ(SSF)',
        name: 'SCB Nasdaq 100 SSF',
        platform: 'InnovestX',
        priceSource: 'settrade',
        currentNav: 13.6406,
        navUpdatedAt: '2025-03-01T10:00:00.000Z',
      },
    ];

    const transactions = [
      // Buy 1: 1,000 THB @ 10.00 = 100 units (Principal)
      {
        id: 't1',
        date: '2025-01-10',
        fundId: 'f1',
        ticker: 'SCBNDQ(SSF)',
        type: 'BUY',
        navPrice: 10,
        amount: 1000,
        units: 100,
        fundingSource: 'PRINCIPAL',
      },
      // Buy 2: 1,500 THB @ 15.00 = 100 units (Dividend Reinvest)
      // Combined: 200 units, costBasis = 2,500, avgCost = 12.50, principal = 1,000, dividend = 1,500
      {
        id: 't2',
        date: '2025-02-10',
        fundId: 'f1',
        ticker: 'SCBNDQ(SSF)',
        type: 'BUY',
        navPrice: 15,
        amount: 1500,
        units: 100,
        fundingSource: 'DIVIDEND_REINVEST',
      },
      // Sell 50 units (25% of 200) @ 14.00 = 700 THB
      // Cost removed = 50 * 12.50 = 625 -> realizedPL = 700 - 625 = 75
      // Remaining: 150 units, costBasis = 1,875, avgCost = 12.50
      // Remaining principal = 1,000 * 0.75 = 750; remaining dividend = 1,500 * 0.75 = 1,125
      {
        id: 't3',
        date: '2025-03-01',
        fundId: 'f1',
        ticker: 'SCBNDQ(SSF)',
        type: 'SELL',
        navPrice: 14,
        amount: 700,
        units: 50,
        fundingSource: 'PRINCIPAL',
      },
    ];

    const { summary, holdings, monthlySeries, platforms } = calculatePortfolio(
      funds,
      transactions,
    );

    expect(platforms).toEqual(['InnovestX']);
    expect(holdings).toHaveLength(1);

    const h = holdings[0];
    expect(h.units).toBeCloseTo(150, 6);
    expect(h.avgCost).toBeCloseTo(12.5, 6);
    expect(h.costBasis).toBeCloseTo(1875, 6);
    expect(h.principal).toBeCloseTo(750, 6);
    expect(h.dividendReinvested).toBeCloseTo(1125, 6);
    expect(h.realizedPL).toBeCloseTo(75, 6);

    const expectedMarketValue = 150 * 13.6406; // 2046.09
    const expectedUnrealizedPL = expectedMarketValue - 1875; // 171.09
    const expectedNetPL = expectedUnrealizedPL + 75; // 246.09

    expect(h.marketValue).toBeCloseTo(expectedMarketValue, 2);
    expect(h.unrealizedPL).toBeCloseTo(expectedUnrealizedPL, 2);
    expect(h.netPL).toBeCloseTo(expectedNetPL, 2);
    expect(h.allocationPercent).toBeCloseTo(100, 6);

    // Summary checks
    expect(summary.fundCount).toBe(1);
    expect(summary.totalMarketValue).toBeCloseTo(expectedMarketValue, 2);
    expect(summary.totalPrincipal).toBeCloseTo(750, 6);
    expect(summary.totalDividendReinvested).toBeCloseTo(1125, 6);
    expect(summary.totalInvested).toBeCloseTo(1875, 6);
    expect(summary.realizedPL).toBeCloseTo(75, 6);
    expect(summary.unrealizedPL).toBeCloseTo(expectedUnrealizedPL, 2);
    expect(summary.netPL).toBeCloseTo(expectedNetPL, 2);
    expect(summary.principalRatio).toBeCloseTo((750 / 1875) * 100, 6);
    expect(summary.lastNavUpdatedAt).toBe('2025-03-01T10:00:00.000Z');

    // Monthly series checks
    expect(monthlySeries).toEqual([
      {
        month: '2025-01',
        principal: 1000,
        dividendReinvested: 0,
        bought: 1000,
        sold: 0,
        netInvested: 1000,
        cumulativeInvested: 1000,
      },
      {
        month: '2025-02',
        principal: 0,
        dividendReinvested: 1500,
        bought: 1500,
        sold: 0,
        netInvested: 1500,
        cumulativeInvested: 2500,
      },
      {
        month: '2025-03',
        principal: 0,
        dividendReinvested: 0,
        bought: 0,
        sold: 700,
        netInvested: -700,
        cumulativeInvested: 1800,
      },
    ]);
  });

  it('computes allocation percentages across multiple funds and sorts by marketValue desc', () => {
    const funds = [
      { id: 'f1', ticker: 'FUND_A', platform: 'InnovestX', currentNav: 10 },
      { id: 'f2', ticker: 'FUND_B', platform: 'Finnomena', currentNav: 20 },
    ];
    const transactions = [
      { date: '2025-01-05', fundId: 'f1', ticker: 'FUND_A', type: 'BUY', navPrice: 10, amount: 1000, units: 100, fundingSource: 'PRINCIPAL' },
      { date: '2025-01-06', fundId: 'f2', ticker: 'FUND_B', type: 'BUY', navPrice: 20, amount: 3000, units: 150, fundingSource: 'PRINCIPAL' },
    ];

    const { summary, holdings, platforms } = calculatePortfolio(funds, transactions);
    expect(platforms).toEqual(['Finnomena', 'InnovestX']);
    expect(holdings.map((h) => h.ticker)).toEqual(['FUND_B', 'FUND_A']);
    expect(holdings[0].allocationPercent).toBeCloseTo(75, 6);
    expect(holdings[1].allocationPercent).toBeCloseTo(25, 6);
    expect(summary.totalMarketValue).toBeCloseTo(4000, 6);
  });

  it('handles empty inputs gracefully', () => {
    const { summary, holdings, monthlySeries, platforms } = calculatePortfolio([], []);
    expect(holdings).toEqual([]);
    expect(monthlySeries).toEqual([]);
    expect(platforms).toEqual([]);
    expect(summary.totalMarketValue).toBe(0);
    expect(summary.totalInvested).toBe(0);
    expect(summary.netPL).toBe(0);
    expect(summary.fundCount).toBe(0);
  });
});
