import { Module } from '@nestjs/common';
import { ProductsController } from './products.controller';
import { ProductsService } from './products.service';
import { StorefrontOrderingModule } from '../storefront-ordering/storefront-ordering.module';

@Module({
  imports: [StorefrontOrderingModule],
  controllers: [ProductsController],
  providers: [ProductsService],
  exports: [ProductsService],
})
export class ProductsModule {}
