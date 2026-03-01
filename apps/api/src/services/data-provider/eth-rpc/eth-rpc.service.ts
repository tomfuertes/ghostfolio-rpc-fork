import {
  DataProviderInterface,
  GetAssetProfileParams,
  GetDividendsParams,
  GetHistoricalParams,
  GetQuotesParams,
  GetSearchParams
} from '@ghostfolio/api/services/data-provider/interfaces/data-provider.interface';
import { YahooFinanceService } from '@ghostfolio/api/services/data-provider/yahoo-finance/yahoo-finance.service';
import { PrismaService } from '@ghostfolio/api/services/prisma/prisma.service';
import { DATE_FORMAT } from '@ghostfolio/common/helper';
import {
  DataProviderHistoricalResponse,
  DataProviderInfo,
  DataProviderResponse,
  LookupResponse
} from '@ghostfolio/common/interfaces';

import { Injectable, Logger } from '@nestjs/common';
import { DataSource, SymbolProfile } from '@prisma/client';
import { format } from 'date-fns';

import { ethCall, ethGetLogs, getBlockNumber } from './rpc.util';

// Chainlink AnswerUpdated(int256 current, uint256 roundId, uint256 updatedAt) event selector
const ANSWER_UPDATED_TOPIC =
  '0x0559884fd3a460db3073b7fc896cc77986f16e378210ded43186175bf646fc5f';

// latestRoundData() function selector
const LATEST_ROUND_DATA_SELECTOR = '0xfeaf968c';

const DEFAULT_RPC_URL = 'https://ethereum-rpc.publicnode.com';
const MAX_BLOCK_RANGE = 5000;
const ETH_BLOCK_TIME_SECONDS = 12;
const CHAINLINK_DECIMALS = 8;

// Maps symbol -> Chainlink aggregator proxy address on Ethereum mainnet
export const CHAINLINK_FEEDS: Record<string, string> = {
  BTCUSD: '0xF4030086522a5bEEa4988F8cA5B36dbC97BeE88c',
  ETHUSD: '0x5f4eC3Df9cbd43714FE2740f5E3616155c5b8419',
  LINKUSD: '0x2c1d072e956AFFC0D435Cb7AC38EF18d24d9127c',
  AAVEUSD: '0x547a514d5e3769680Ce22B2361c10Ea13619e8a9',
  UNIUSD: '0x553303d460EE0afB37EdFf9bE42922D8FF63220e',
  SOLUSD: '0x4ffC43a60e009B551865A93d232E33Fce9f01507',
  DOTUSD: '0x1C07AFb8E2B827c5A4739C6d59Ae3A5035f28734',
  AVAXUSD: '0xFF3EEb22B5E3dE6e705b44749C2559d704923FD7',
  MATICUSD: '0x7bAC85A8a13A4BcD8abb3eB7d6b4d632c5a57676',
  ADAUSD: '0xAE48c91dF1fE419994FFDa27da09D5aC69c30f55',
  DOGEUSD: '0x2465CefD3b488BE410b941b1d4b2767088e2A028',
  SHIBUSD: '0x8dD1CD88F43aF196ae478e91b9F5E4Ac69A97C61',
  XLMUSD: '0x692AE5510cA9070095A496dbcFBCDA99D4024Cd',
  ATOMUSD: '0xDC4BDB458C6361093069Ca2aD30D74cc152EdC75',
  NEARUSD: '0xC12A6d1D827e23318266Ef16Ba6F397F2F91dA9b',
  FTMUSD: '0xf4766552D15AE4d256Ad41B6cf2933482B0680dc',
  ALGOUSD: '0x03EB28CC6a7fBbA0725Ab38F49c26B1A40596962',
  XMRUSD: '0xFA66458Cce7Dd15D8650015c4fce4D278271618F',
  BNBUSD: '0x14e613AC691a42F21B17e645ee1A25E70223484',
  TRXUSD: '0xacD0D1A29759CC01E8D925371B72cb2b5610EA25',
  LTCUSD: '0x6AF09DF7563C363B5763b9de2B7D7714DEB2bfB2',
  FILUSD: '0x1A31D42149e82Eb99777f903C08A2E41A00085d3',
  ICPUSD: '0x84227A76a04289473057BEF706646199D7C58c34',
  XRPUSD: '0xCed2660c6Dd1Ffd856A5A82C67f3482d88C50b12'
};

export const ONDO_CHAINLINK_FEEDS: Record<string, string> = {
  OUSGon: '0x0502c1583c33FB393F26e3F72D88eC0B3BfBbBF0',
  USDYon: '0x4c3bBfCC4e92e8c50b8cE087CF4B5e349187B174',
  TSLAon: '0xC29F24297a03B560aFFe9Bee1cF6D2c52a90DDe3',
  USDCon: '0x8fFfFfd4AfB6115b954Bd326cbe7B4BA576818f6'
};

@Injectable()
export class EthRpcService implements DataProviderInterface {
  private readonly rpcUrl: string;

  public constructor(
    private readonly prismaService: PrismaService,
    private readonly yahooFinanceService: YahooFinanceService
  ) {
    this.rpcUrl = process.env.ETH_RPC_URL ?? DEFAULT_RPC_URL;
  }

  public canHandle(symbol: string): boolean {
    return (
      symbol in CHAINLINK_FEEDS ||
      symbol in ONDO_CHAINLINK_FEEDS ||
      this.isOndoToken(symbol)
    );
  }

  public async getAssetProfile({
    symbol
  }: GetAssetProfileParams): Promise<Partial<SymbolProfile>> {
    const symbolProfile = await this.prismaService.symbolProfile.findFirst({
      where: {
        dataSource: this.getName(),
        symbol
      }
    });

    if (!symbolProfile) {
      return undefined;
    }

    return {
      symbol,
      currency: symbolProfile.currency,
      dataSource: this.getName(),
      name: symbolProfile.name
    };
  }

  public getDataProviderInfo(): DataProviderInfo {
    return {
      dataSource: DataSource.ETH_RPC,
      isPremium: false,
      name: 'Ethereum RPC',
      url: 'https://ethereum.org'
    };
  }

  public async getDividends({}: GetDividendsParams) {
    return {};
  }

  public async getHistorical({
    from,
    symbol,
    to
  }: GetHistoricalParams): Promise<{
    [symbol: string]: { [date: string]: DataProviderHistoricalResponse };
  }> {
    const feedAddress = CHAINLINK_FEEDS[symbol] ?? ONDO_CHAINLINK_FEEDS[symbol];

    // Yahoo fallback for Ondo tokens without Chainlink feeds
    if (!feedAddress && this.isOndoToken(symbol)) {
      const underlying = this.getUnderlyingTicker(symbol);

      if (!underlying) {
        return { [symbol]: {} };
      }

      try {
        const yahooResult = await this.yahooFinanceService.getHistorical({
          from,
          symbol: underlying,
          to
        });

        return { [symbol]: yahooResult[underlying] ?? {} };
      } catch (error) {
        Logger.warn(
          `Yahoo historical fallback failed for ${symbol}: ${error.message}`,
          'EthRpcService'
        );
        return { [symbol]: {} };
      }
    }

    if (!feedAddress) {
      return { [symbol]: {} };
    }

    try {
      const currentBlock = await getBlockNumber(this.rpcUrl);
      const now = Date.now() / 1000;
      const fromTimestamp = from.getTime() / 1000;
      const toTimestamp = to.getTime() / 1000;

      const fromBlock = Math.max(
        0,
        currentBlock - Math.ceil((now - fromTimestamp) / ETH_BLOCK_TIME_SECONDS)
      );
      const toBlock = Math.max(
        0,
        currentBlock - Math.ceil((now - toTimestamp) / ETH_BLOCK_TIME_SECONDS)
      );

      if (fromBlock >= toBlock) {
        return { [symbol]: {} };
      }

      // Chunk into MAX_BLOCK_RANGE segments
      const allLogs: {
        topics: string[];
        data: string;
        blockNumber: string;
      }[] = [];

      for (let start = fromBlock; start < toBlock; start += MAX_BLOCK_RANGE) {
        const end = Math.min(start + MAX_BLOCK_RANGE - 1, toBlock);

        const logs = await ethGetLogs(this.rpcUrl, {
          address: feedAddress,
          topics: [ANSWER_UPDATED_TOPIC],
          fromBlock: '0x' + start.toString(16),
          toBlock: '0x' + end.toString(16)
        });

        allLogs.push(...logs);
      }

      // Parse logs into daily prices
      const dailyPrices: Record<string, DataProviderHistoricalResponse> = {};

      for (const log of allLogs) {
        // topics[1] = answer (int256), data = updatedAt (uint256)
        const answerHex = log.topics[1];
        const answer = Number(BigInt(answerHex));
        const marketPrice = answer / Math.pow(10, CHAINLINK_DECIMALS);

        // updatedAt is the first 32 bytes of data
        const updatedAtHex = '0x' + log.data.slice(2, 66);
        const updatedAt = Number(BigInt(updatedAtHex));
        const dateKey = format(new Date(updatedAt * 1000), DATE_FORMAT);

        // Keep latest per day (overwrite)
        dailyPrices[dateKey] = { marketPrice };
      }

      return { [symbol]: dailyPrices };
    } catch (error) {
      Logger.error(
        `Could not get historical data for ${symbol}: ${error.message}`,
        'EthRpcService'
      );
      return { [symbol]: {} };
    }
  }

  public getMaxNumberOfSymbolsPerRequest() {
    return 50;
  }

  public getName(): DataSource {
    return DataSource.ETH_RPC;
  }

  public async getQuotes({
    symbols
  }: GetQuotesParams): Promise<{ [symbol: string]: DataProviderResponse }> {
    const response: { [symbol: string]: DataProviderResponse } = {};

    for (const symbol of symbols) {
      try {
        const feedAddress =
          CHAINLINK_FEEDS[symbol] ?? ONDO_CHAINLINK_FEEDS[symbol];

        if (feedAddress) {
          // Call latestRoundData() on Chainlink aggregator
          const result = await ethCall(this.rpcUrl, {
            to: feedAddress,
            data: LATEST_ROUND_DATA_SELECTOR
          });

          // latestRoundData returns (roundId, answer, startedAt, updatedAt, answeredInRound)
          // answer is at bytes 32-64 (offset 66-130 in hex string with 0x prefix)
          const answerHex = '0x' + result.slice(66, 130);
          const answer = Number(BigInt(answerHex));
          const marketPrice = answer / Math.pow(10, CHAINLINK_DECIMALS);

          response[symbol] = {
            currency: 'USD',
            dataProviderInfo: this.getDataProviderInfo(),
            dataSource: this.getName(),
            marketPrice,
            marketState: 'open'
          };
        } else if (this.isOndoToken(symbol)) {
          // Yahoo fallback for Ondo tokens without Chainlink feeds
          const underlying = this.getUnderlyingTicker(symbol);

          if (!underlying) {
            continue;
          }

          try {
            const yahooResult = await this.yahooFinanceService.getQuotes({
              symbols: [underlying]
            });

            const quote = yahooResult[underlying];

            if (quote) {
              response[symbol] = {
                ...quote,
                dataProviderInfo: this.getDataProviderInfo(),
                dataSource: this.getName()
              };
            }
          } catch (error) {
            Logger.warn(
              `Yahoo fallback failed for ${symbol} (underlying: ${underlying}): ${error.message}`,
              'EthRpcService'
            );
          }
        }
      } catch (error) {
        Logger.error(
          `Could not get quote for ${symbol}: ${error.message}`,
          'EthRpcService'
        );
      }
    }

    return response;
  }

  public getTestSymbol() {
    return 'ETHUSD';
  }

  public async search({ query }: GetSearchParams): Promise<LookupResponse> {
    const items = await this.prismaService.symbolProfile.findMany({
      select: {
        assetClass: true,
        assetSubClass: true,
        currency: true,
        dataSource: true,
        name: true,
        symbol: true
      },
      where: {
        AND: [
          { dataSource: this.getName() },
          {
            OR: [
              { name: { mode: 'insensitive', startsWith: query } },
              { symbol: { mode: 'insensitive', startsWith: query } }
            ]
          }
        ]
      }
    });

    return {
      items: items.map((item) => ({
        ...item,
        dataProviderInfo: this.getDataProviderInfo()
      }))
    };
  }

  private getUnderlyingTicker(symbol: string): string | undefined {
    const underlying = symbol.slice(0, -2); // Strip "on" suffix

    if (!underlying || underlying.length < 2 || underlying === 'USD') {
      return undefined;
    }

    return underlying;
  }

  private isOndoToken(symbol: string): boolean {
    return symbol.endsWith('on') && symbol.length > 2;
  }
}
