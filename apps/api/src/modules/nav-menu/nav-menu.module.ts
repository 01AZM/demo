import { Module } from '@nestjs/common';
import { AuditLogModule } from '../audit-log/audit-log.module';
import { NavMenuController } from './nav-menu.controller';
import { NavMenuService } from './nav-menu.service';

@Module({
  imports: [AuditLogModule],
  controllers: [NavMenuController],
  providers: [NavMenuService],
})
export class NavMenuModule {}
