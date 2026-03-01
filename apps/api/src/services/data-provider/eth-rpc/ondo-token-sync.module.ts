import { PrismaModule } from '@ghostfolio/api/services/prisma/prisma.module';

import { Module } from '@nestjs/common';

import { OndoTokenSyncService } from './ondo-token-sync.service';

@Module({
  imports: [PrismaModule],
  providers: [OndoTokenSyncService],
  exports: [OndoTokenSyncService]
})
export class OndoTokenSyncModule {}
