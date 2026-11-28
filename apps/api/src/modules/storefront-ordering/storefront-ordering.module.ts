import { Module } from '@nestjs/common';
import { PrismaModule } from '../prisma/prisma.module';
import { StorefrontOrderingController } from './storefront-ordering.controller';
import { StorefrontOrderingService } from './storefront-ordering.service';
import { StorefrontListCache } from './storefront-list-cache';

@Module({
  imports: [PrismaModule],
  controllers: [StorefrontOrderingController],
  providers: [StorefrontOrderingService, StorefrontListCache],
  exports: [StorefrontOrderingService, StorefrontListCache],
})
export class StorefrontOrderingModule {}
