import { RedisCacheModule } from '@ghostfolio/api/app/redis-cache/redis-cache.module';
import { PrismaModule } from '@ghostfolio/api/services/prisma/prisma.module';
import { PropertyModule } from '@ghostfolio/api/services/property/property.module';

import { Module } from '@nestjs/common';

import { EthRpcService } from './eth-rpc.service';

@Module({
  imports: [PrismaModule, PropertyModule, RedisCacheModule],
  providers: [EthRpcService],
  exports: [EthRpcService]
})
export class EthRpcModule {}
