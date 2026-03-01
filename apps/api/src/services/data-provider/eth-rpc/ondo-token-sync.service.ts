import { PrismaService } from '@ghostfolio/api/services/prisma/prisma.service';

import { Injectable, Logger } from '@nestjs/common';
import { DataSource } from '@prisma/client';

import { classifyOndoToken, fetchOndoTokenList } from './ondo-token.util';

@Injectable()
export class OndoTokenSyncService {
  public constructor(private readonly prismaService: PrismaService) {}

  public async syncTokens(): Promise<{ upserted: number; errors: number }> {
    let upserted = 0;
    let errors = 0;

    try {
      const tokens = await fetchOndoTokenList();

      for (const token of tokens) {
        try {
          const symbol = `${token.symbol}on`; // Ondo convention: append "on"
          const { assetClass, assetSubClass } = classifyOndoToken(symbol);

          await this.prismaService.symbolProfile.upsert({
            where: {
              dataSource_symbol: {
                dataSource: DataSource.ETH_RPC,
                symbol
              }
            },
            create: {
              assetClass,
              assetSubClass,
              currency: 'USD',
              dataSource: DataSource.ETH_RPC,
              name: token.name,
              symbol
            },
            update: {
              assetClass,
              assetSubClass,
              name: token.name
            }
          });

          upserted++;
        } catch (error) {
          Logger.error(
            `Failed to upsert token ${token.symbol}: ${error.message}`,
            'OndoTokenSyncService'
          );
          errors++;
        }
      }
    } catch (error) {
      Logger.error(
        `Failed to fetch Ondo token list: ${error.message}`,
        'OndoTokenSyncService'
      );
    }

    return { upserted, errors };
  }
}
