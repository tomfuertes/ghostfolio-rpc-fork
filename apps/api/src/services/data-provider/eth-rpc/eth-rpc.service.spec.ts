import { YahooFinanceService } from '@ghostfolio/api/services/data-provider/yahoo-finance/yahoo-finance.service';
import { PrismaService } from '@ghostfolio/api/services/prisma/prisma.service';

import { EthRpcService } from './eth-rpc.service';
import { ethCall, ethGetLogs, getBlockNumber } from './rpc.util';

jest.mock('./rpc.util');

describe('EthRpcService', () => {
  let service: EthRpcService;
  let prismaService: jest.Mocked<Pick<PrismaService, 'symbolProfile'>>;
  let yahooFinanceService: jest.Mocked<
    Pick<YahooFinanceService, 'getQuotes' | 'getHistorical'>
  >;

  beforeEach(() => {
    prismaService = {
      symbolProfile: {
        findFirst: jest.fn(),
        findMany: jest.fn()
      } as any
    };

    yahooFinanceService = {
      getQuotes: jest.fn(),
      getHistorical: jest.fn()
    };

    service = new EthRpcService(
      prismaService as unknown as PrismaService,
      yahooFinanceService as unknown as YahooFinanceService
    );

    jest.clearAllMocks();
  });

  describe('canHandle', () => {
    it('returns true for CHAINLINK_FEEDS keys', () => {
      expect(service.canHandle('ETHUSD')).toBe(true);
      expect(service.canHandle('BTCUSD')).toBe(true);
    });

    it('returns true for ONDO_CHAINLINK_FEEDS keys', () => {
      expect(service.canHandle('OUSGon')).toBe(true);
      expect(service.canHandle('USDYon')).toBe(true);
    });

    it('returns true for Ondo-pattern symbols (AAPLon)', () => {
      expect(service.canHandle('AAPLon')).toBe(true);
      expect(service.canHandle('TSLAon')).toBe(true);
    });

    it('returns false for random symbols', () => {
      expect(service.canHandle('AAPL')).toBe(false);
      expect(service.canHandle('MSFT')).toBe(false);
      expect(service.canHandle('UNKNOWN')).toBe(false);
    });
  });

  describe('getQuotes', () => {
    it('returns Chainlink price for feed symbol', async () => {
      // latestRoundData() returns 5 x 32-byte words: roundId, answer, startedAt, updatedAt, answeredInRound
      // answer at slot 1 (bytes 32-64), offset 66-130 in the hex string
      // Encode answer = 300000000000 (3000.00000000 USD for ETH)
      const answer = BigInt(300000000000);
      const hex = answer.toString(16).padStart(64, '0');
      // Pad slot 0 (roundId) with 64 zeros, then answer
      const mockResult = '0x' + '0'.repeat(64) + hex + '0'.repeat(192);

      (ethCall as jest.Mock).mockResolvedValue(mockResult);

      const result = await service.getQuotes({ symbols: ['ETHUSD'] });

      expect(result['ETHUSD']).toBeDefined();
      expect(result['ETHUSD'].marketPrice).toBeCloseTo(3000, 2);
      expect(result['ETHUSD'].currency).toBe('USD');
      expect(result['ETHUSD'].marketState).toBe('open');
    });

    it('falls back to Yahoo for non-feed Ondo symbols', async () => {
      (yahooFinanceService.getQuotes as jest.Mock).mockResolvedValue({
        AAPL: {
          currency: 'USD',
          dataSource: 'YAHOO' as any,
          marketPrice: 150,
          marketState: 'open' as any
        }
      });

      const result = await service.getQuotes({ symbols: ['AAPLon'] });

      expect(result['AAPLon']).toBeDefined();
      expect(result['AAPLon'].marketPrice).toBe(150);
      expect(yahooFinanceService.getQuotes).toHaveBeenCalledWith({
        symbols: ['AAPL']
      });
    });
  });

  describe('getHistorical', () => {
    const fromDate = new Date('2024-01-01');
    const toDate = new Date('2024-01-10');

    it('returns daily prices from Chainlink logs for feed symbol', async () => {
      (getBlockNumber as jest.Mock).mockResolvedValue(19000000);

      // Encode answer = 200000000000 (2000 USD) for topics[1]
      const answer = BigInt(200000000000);
      const answerHex = '0x' + answer.toString(16).padStart(64, '0');

      // updatedAt = Jan 5 2024 timestamp
      const updatedAt = Math.floor(new Date('2024-01-05').getTime() / 1000);
      const updatedAtHex = updatedAt.toString(16).padStart(64, '0');

      (ethGetLogs as jest.Mock).mockResolvedValue([
        {
          topics: ['0xTOPIC0', answerHex],
          data: '0x' + updatedAtHex,
          blockNumber: '0x1234'
        }
      ]);

      const result = await service.getHistorical({
        from: fromDate,
        symbol: 'ETHUSD',
        to: toDate
      });

      expect(result['ETHUSD']).toBeDefined();
      const dates = Object.keys(result['ETHUSD']);
      expect(dates.length).toBeGreaterThan(0);
      const price = Object.values(result['ETHUSD'])[0];
      expect(price.marketPrice).toBeCloseTo(2000, 2);
    });

    it('falls back to Yahoo for non-feed Ondo symbols', async () => {
      (yahooFinanceService.getHistorical as jest.Mock).mockResolvedValue({
        AAPL: {
          '2024-01-05': { marketPrice: 185 }
        }
      });

      const result = await service.getHistorical({
        from: fromDate,
        symbol: 'AAPLon',
        to: toDate
      });

      expect(result['AAPLon']).toBeDefined();
      expect(result['AAPLon']['2024-01-05']).toEqual({ marketPrice: 185 });
      expect(yahooFinanceService.getHistorical).toHaveBeenCalledWith({
        from: fromDate,
        symbol: 'AAPL',
        to: toDate
      });
    });

    it('returns empty for unknown symbols', async () => {
      const result = await service.getHistorical({
        from: fromDate,
        symbol: 'UNKNOWN',
        to: toDate
      });

      expect(result['UNKNOWN']).toEqual({});
    });

    it('returns empty object for USDon (getUnderlyingTicker returns undefined)', async () => {
      const result = await service.getHistorical({
        from: fromDate,
        symbol: 'USDon',
        to: toDate
      });

      // "USD" underlying is rejected by getUnderlyingTicker
      expect(result['USDon']).toEqual({});
    });
  });
});
