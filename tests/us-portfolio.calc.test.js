import { describe, it, expect } from 'vitest';
import {
  calculateUsLotPL,
  calculateUsPortfolio,
} from '../src/js/services/us-portfolio.calc.js';
import {
  ASSET_TYPES,
  ASSET_TYPE_LABELS,
  calculateOverviewPortfolio,
} from '../src/js/services/overview.calc.js';
import { calculatePortfolio } from '../src/js/services/portfolio.calc.js';

describe('us-portfolio.calc — calculateUsLotPL', () => {
  it('computes USD P/L, THB P/L, and FX impact accurately for BUY lot', () => {
    // Bought $100 @ $200 = 0.5 shares, fxRate = 34.0 -> amountThb = 3400
    // Current price = $240, currentFxRate = 35.0
    // currentValueUsd = 0.5 * 240 = 120 -> plUsd = +20 (+20%)
    // currentValueThb = 120 * 35 = 4200 -> plThb = 4200 - 3400 = +800 (+23.5294%)
    // fxImpactThb = plThb - (plUsd * currentFxRate) = 800 - (20 * 35) = +100
    const tx = {
      type: 'BUY',
      priceUsd: 200,
      amountUsd: 100,
      shares: 0.5,
      fxRate: 34.0,
      amountThb: 3400,
    };

    const res = calculateUsLotPL(tx, 240, 35.0);
    expect(res.isSell).toBe(false);
    expect(res.currentValueUsd).toBeCloseTo(120, 6);
    expect(res.plUsd).toBeCloseTo(20, 6);
    expect(res.plUsdPercent).toBeCloseTo(20, 6);
    expect(res.currentValueThb).toBeCloseTo(4200, 6);
    expect(res.plThb).toBeCloseTo(800, 6);
    expect(res.plThbPercent).toBeCloseTo((800 / 3400) * 100, 4);
    expect(res.fxImpactThb).toBeCloseTo(100, 6);
  });

  it('returns zero unrealized P/L and isSell=true for SELL lots', () => {
    const res = calculateUsLotPL(
      {
        type: 'SELL',
        amountUsd: 500,
        amountThb: 17000,
        shares: 2,
        fxRate: 34,
      },
      300,
      35,
    );
    expect(res).toEqual({
      currentValueUsd: 500,
      plUsd: 0,
      plUsdPercent: 0,
      currentValueThb: 17000,
      plThb: 0,
      plThbPercent: 0,
      fxImpactThb: 0,
      isSell: true,
    });
  });
});

describe('us-portfolio.calc — calculateUsPortfolio', () => {
  it('computes Weighted Average Cost, fractional shares, BUY/SELL realized & unrealized P/L in USD and THB, subtypeBreakdown, and monthlySeries', () => {
    const stocks = [
      {
        id: 's1',
        ticker: 'AAPL',
        name: 'Apple Inc.',
        assetSubtype: 'STOCK',
        platform: 'Dime!',
        priceSource: 'yahoo',
        currentPriceUsd: 250,
        priceUpdatedAt: '2025-03-01T10:00:00.000Z',
      },
      {
        id: 's2',
        ticker: 'VOO',
        name: 'Vanguard S&P 500 ETF',
        assetSubtype: 'ETF',
        platform: 'InnovestX',
        priceSource: 'yahoo',
        currentPriceUsd: 500,
        priceUpdatedAt: '2025-03-02T10:00:00.000Z',
      },
    ];

    const transactions = [
      // AAPL Buy 1: 1 share @ $200, fx 34 -> $200 / ฿6,800 (PRINCIPAL)
      {
        id: 't1',
        date: '2025-01-10',
        stockId: 's1',
        ticker: 'AAPL',
        type: 'BUY',
        priceUsd: 200,
        amountUsd: 200,
        shares: 1,
        fxRate: 34,
        amountThb: 6800,
        fundingSource: 'PRINCIPAL',
      },
      // AAPL Buy 2: 1 share @ $220, fx 36 -> $220 / ฿7,920 (DIVIDEND_REINVEST)
      // Combined AAPL: 2 shares, costBasisUsd = 420 (avg 210), costBasisThb = 14720 (avg 7360)
      {
        id: 't2',
        date: '2025-02-10',
        stockId: 's1',
        ticker: 'AAPL',
        type: 'BUY',
        priceUsd: 220,
        amountUsd: 220,
        shares: 1,
        fxRate: 36,
        amountThb: 7920,
        fundingSource: 'DIVIDEND_REINVEST',
      },
      // AAPL Sell: 0.5 share @ $240 = $120, fx 35 -> ฿4,200
      // Cost removed: 0.5 * 210 = $105 -> realizedPLUsd = 120 - 105 = +15
      // Cost removed THB: 0.5 * 7360 = ฿3,680 -> realizedPLThb = 4200 - 3680 = +520
      // Remaining AAPL: 1.5 shares, costBasisUsd = 315, costBasisThb = 11040
      // Remaining principalUsd = 200 * 0.75 = 150, dividendUsd = 220 * 0.75 = 165
      {
        id: 't3',
        date: '2025-03-01',
        stockId: 's1',
        ticker: 'AAPL',
        type: 'SELL',
        priceUsd: 240,
        amountUsd: 120,
        shares: 0.5,
        fxRate: 35,
        amountThb: 4200,
        fundingSource: 'PRINCIPAL',
      },
      // VOO Buy: 0.5 share @ $400 = $200, fx 34 -> ฿6,800 (PRINCIPAL)
      {
        id: 't4',
        date: '2025-01-20',
        stockId: 's2',
        ticker: 'VOO',
        type: 'BUY',
        priceUsd: 400,
        amountUsd: 200,
        shares: 0.5,
        fxRate: 34,
        amountThb: 6800,
        fundingSource: 'PRINCIPAL',
      },
    ];

    const currentFxRate = 35;
    const { summary, holdings, subtypeBreakdown, monthlySeries, platforms } =
      calculateUsPortfolio(stocks, transactions, currentFxRate);

    expect(platforms).toEqual(['Dime!', 'InnovestX']);
    expect(holdings).toHaveLength(2);

    // AAPL: 1.5 * 250 = $375 (฿13,125)
    // VOO: 0.5 * 500 = $250 (฿8,750)
    // Total MV: $625 (฿21,875) -> AAPL is 60%, VOO is 40%
    expect(holdings.map((h) => h.ticker)).toEqual(['AAPL', 'VOO']);

    const aapl = holdings[0];
    expect(aapl.shares).toBeCloseTo(1.5, 6);
    expect(aapl.avgCostUsd).toBeCloseTo(210, 6);
    expect(aapl.costBasisUsd).toBeCloseTo(315, 6);
    expect(aapl.costBasisThb).toBeCloseTo(11040, 6);
    expect(aapl.principalUsd).toBeCloseTo(150, 6);
    expect(aapl.dividendReinvestedUsd).toBeCloseTo(165, 6);
    expect(aapl.realizedPLUsd).toBeCloseTo(15, 6);
    expect(aapl.realizedPLThb).toBeCloseTo(520, 6);
    expect(aapl.marketValueUsd).toBeCloseTo(375, 6);
    expect(aapl.marketValueThb).toBeCloseTo(13125, 6);
    expect(aapl.unrealizedPLUsd).toBeCloseTo(60, 6); // 375 - 315
    expect(aapl.netPLUsd).toBeCloseTo(75, 6); // 60 + 15
    expect(aapl.unrealizedPLThb).toBeCloseTo(2085, 6); // 13125 - 11040
    expect(aapl.netPLThb).toBeCloseTo(2605, 6); // 2085 + 520
    expect(aapl.allocationPercent).toBeCloseTo(60, 6);

    const voo = holdings[1];
    expect(voo.shares).toBeCloseTo(0.5, 6);
    expect(voo.marketValueUsd).toBeCloseTo(250, 6);
    expect(voo.marketValueThb).toBeCloseTo(8750, 6);
    expect(voo.unrealizedPLUsd).toBeCloseTo(50, 6);
    expect(voo.unrealizedPLThb).toBeCloseTo(1950, 6); // 8750 - 6800
    expect(voo.allocationPercent).toBeCloseTo(40, 6);

    // Summary checks
    expect(summary.stockCount).toBe(2);
    expect(summary.totalStocks).toBe(2);
    expect(summary.currentFxRate).toBe(35);
    expect(summary.totalMarketValueUsd).toBeCloseTo(625, 6);
    expect(summary.totalCostBasisUsd).toBeCloseTo(515, 6); // 315 + 200
    expect(summary.realizedPLUsd).toBeCloseTo(15, 6);
    expect(summary.unrealizedPLUsd).toBeCloseTo(110, 6);
    expect(summary.netPLUsd).toBeCloseTo(125, 6);
    expect(summary.totalMarketValueThb).toBeCloseTo(21875, 6);
    expect(summary.totalCostBasisThb).toBeCloseTo(17840, 6); // 11040 + 6800
    expect(summary.realizedPLThb).toBeCloseTo(520, 6);
    expect(summary.unrealizedPLThb).toBeCloseTo(4035, 6);
    expect(summary.netPLThb).toBeCloseTo(4555, 6);
    expect(summary.lastPriceUpdatedAt).toBe('2025-03-02T10:00:00.000Z');

    // Subtype breakdown (STOCK vs ETF)
    expect(subtypeBreakdown).toHaveLength(2);
    const stockBucket = subtypeBreakdown.find((b) => b.subtype === 'STOCK');
    const etfBucket = subtypeBreakdown.find((b) => b.subtype === 'ETF');
    expect(stockBucket.count).toBe(1);
    expect(stockBucket.marketValueUsd).toBeCloseTo(375, 6);
    expect(stockBucket.allocationPercent).toBeCloseTo(60, 6);
    expect(etfBucket.count).toBe(1);
    expect(etfBucket.marketValueUsd).toBeCloseTo(250, 6);
    expect(etfBucket.allocationPercent).toBeCloseTo(40, 6);

    // Monthly series
    expect(monthlySeries).toEqual([
      {
        month: '2025-01',
        principalUsd: 400,
        dividendReinvestedUsd: 0,
        boughtUsd: 400,
        soldUsd: 0,
        netInvestedUsd: 400,
        cumulativeInvestedUsd: 400,
        principalThb: 13600,
        dividendReinvestedThb: 0,
        boughtThb: 13600,
        soldThb: 0,
        netInvestedThb: 13600,
        cumulativeInvestedThb: 13600,
      },
      {
        month: '2025-02',
        principalUsd: 0,
        dividendReinvestedUsd: 220,
        boughtUsd: 220,
        soldUsd: 0,
        netInvestedUsd: 220,
        cumulativeInvestedUsd: 620,
        principalThb: 0,
        dividendReinvestedThb: 7920,
        boughtThb: 7920,
        soldThb: 0,
        netInvestedThb: 7920,
        cumulativeInvestedThb: 21520,
      },
      {
        month: '2025-03',
        principalUsd: 0,
        dividendReinvestedUsd: 0,
        boughtUsd: 0,
        soldUsd: 120,
        netInvestedUsd: -120,
        cumulativeInvestedUsd: 500,
        principalThb: 0,
        dividendReinvestedThb: 0,
        boughtThb: 0,
        soldThb: 4200,
        netInvestedThb: -4200,
        cumulativeInvestedThb: 17320,
      },
    ]);
  });

  it('handles empty inputs gracefully', () => {
    const res = calculateUsPortfolio([], [], 34.5);
    expect(res.holdings).toEqual([]);
    expect(res.monthlySeries).toEqual([]);
    expect(res.platforms).toEqual([]);
    expect(res.summary.stockCount).toBe(0);
    expect(res.summary.totalMarketValueUsd).toBe(0);
    expect(res.summary.totalMarketValueThb).toBe(0);
    expect(res.summary.currentFxRate).toBe(34.5);
    expect(res.subtypeBreakdown).toHaveLength(2);
  });
});

describe('overview.calc — calculateOverviewPortfolio', () => {
  it('combines mutual funds portfolio and US stocks portfolio into Asset Types, combinedMonthlySeries, and topHoldings', () => {
    const fundsPortfolio = calculatePortfolio(
      [
        {
          id: 'f1',
          ticker: 'SCBNDQ(SSF)',
          name: 'SCB Nasdaq 100',
          platform: 'InnovestX',
          currentNav: 12,
        },
      ],
      [
        {
          date: '2025-01-15',
          fundId: 'f1',
          ticker: 'SCBNDQ(SSF)',
          type: 'BUY',
          navPrice: 10,
          amount: 10000,
          units: 1000,
          fundingSource: 'PRINCIPAL',
        },
      ],
    );
    // Mutual fund: MV = 12,000 THB, Cost = 10,000 THB, NetPL = +2,000 THB

    const usPortfolio = calculateUsPortfolio(
      [
        {
          id: 's1',
          ticker: 'VOO',
          name: 'Vanguard S&P 500 ETF',
          assetSubtype: 'ETF',
          platform: 'Dime!',
          currentPriceUsd: 500,
        },
      ],
      [
        {
          date: '2025-01-20',
          stockId: 's1',
          ticker: 'VOO',
          type: 'BUY',
          priceUsd: 400,
          amountUsd: 400,
          shares: 1,
          fxRate: 35,
          amountThb: 14000,
          fundingSource: 'PRINCIPAL',
        },
        {
          date: '2025-02-10',
          stockId: 's1',
          ticker: 'VOO',
          type: 'BUY',
          priceUsd: 500,
          amountUsd: 200,
          shares: 0.4,
          fxRate: 35,
          amountThb: 7000,
          fundingSource: 'PRINCIPAL',
        },
      ],
      35,
    );
    // US stock: 1.4 shares * $500 = $700 -> ฿24,500; Cost = ฿21,000; NetPL = +฿3,500

    const overview = calculateOverviewPortfolio({
      fundsPortfolio,
      usPortfolio,
      currentFxRate: 35,
    });

    // Total MV = 12,000 + 24,500 = 36,500 THB
    // Total Cost = 10,000 + 21,000 = 31,000 THB
    // Total NetPL = 2,000 + 3,500 = 5,500 THB
    expect(overview.summary.totalMarketValueThb).toBeCloseTo(36500, 2);
    expect(overview.summary.totalCostBasisThb).toBeCloseTo(31000, 2);
    expect(overview.summary.netPLThb).toBeCloseTo(5500, 2);
    expect(overview.summary.netPLPercent).toBeCloseTo((5500 / 31000) * 100, 4);
    expect(overview.summary.totalAssetCount).toBe(2);
    expect(overview.summary.mutualFundCount).toBe(1);
    expect(overview.summary.usStockCount).toBe(1);

    // Asset Types breakdown
    expect(overview.assetTypes).toHaveLength(2);
    const mfType = overview.assetTypes.find(
      (a) => a.key === ASSET_TYPES.MUTUAL_FUND,
    );
    const usType = overview.assetTypes.find(
      (a) => a.key === ASSET_TYPES.US_STOCK,
    );
    expect(mfType.label).toBe(ASSET_TYPE_LABELS.MUTUAL_FUND);
    expect(mfType.marketValueThb).toBeCloseTo(12000, 2);
    expect(mfType.allocationPercent).toBeCloseTo((12000 / 36500) * 100, 4);

    expect(usType.label).toBe(ASSET_TYPE_LABELS.US_STOCK);
    expect(usType.marketValueThb).toBeCloseTo(24500, 2);
    expect(usType.marketValueUsd).toBeCloseTo(700, 2);
    expect(usType.allocationPercent).toBeCloseTo((24500 / 36500) * 100, 4);

    // Combined monthly series
    expect(overview.combinedMonthlySeries).toEqual([
      {
        month: '2025-01',
        mutualFundInvested: 10000,
        usStockInvested: 14000,
        totalNetInvested: 24000,
        cumulativeInvested: 24000,
      },
      {
        month: '2025-02',
        mutualFundInvested: 0,
        usStockInvested: 7000,
        totalNetInvested: 7000,
        cumulativeInvested: 31000,
      },
    ]);

    // Top holdings sorted by marketValueThb desc
    expect(overview.topHoldings).toHaveLength(2);
    expect(overview.topHoldings[0].ticker).toBe('VOO');
    expect(overview.topHoldings[0].assetType).toBe(ASSET_TYPES.US_STOCK);
    expect(overview.topHoldings[1].ticker).toBe('SCBNDQ(SSF)');
    expect(overview.topHoldings[1].assetType).toBe(ASSET_TYPES.MUTUAL_FUND);
  });

  it('handles empty/null portfolios gracefully', () => {
    const overview = calculateOverviewPortfolio({});
    expect(overview.summary.totalMarketValueThb).toBe(0);
    expect(overview.summary.totalAssetCount).toBe(0);
    expect(overview.assetTypes).toHaveLength(2);
    expect(overview.combinedMonthlySeries).toEqual([]);
    expect(overview.topHoldings).toEqual([]);
  });
});
