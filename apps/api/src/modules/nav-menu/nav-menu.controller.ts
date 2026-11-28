import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import type { Request } from 'express';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { RolesGuard } from '../../common/guards/roles.guard';
import { Roles, Role } from '../../common/decorators/roles.decorator';
import { NavMenuService } from './nav-menu.service';
import {
  CreateNavMenuItemDto,
  ReorderNavMenuItemDto,
  UpdateNavMenuItemDto,
} from './nav-menu.dto';

interface AuthedActor {
  id: string;
  email: string;
  role: string;
}

interface AuthedRequest extends Request {
  user?: AuthedActor;
}

function actor(req: AuthedRequest): AuthedActor {
  // JwtAuthGuard guarantees `user` is attached when guards pass.
  return req.user as AuthedActor;
}

@Controller('nav-menu')
export class NavMenuController {
  constructor(private readonly service: NavMenuService) {}

  // -------- public storefront read (the ONLY public endpoint) --------
  @Get('tree')
  getTree() {
    return this.service.getActiveTree();
  }

  // -------- admin list --------
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.SUPER_ADMIN, Role.ADMIN)
  @Get('items')
  listForAdmin(@Query('includeDeleted') includeDeleted?: string) {
    return this.service.listForAdmin({
      includeDeleted: includeDeleted === 'true',
    });
  }

  // -------- create --------
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.SUPER_ADMIN, Role.ADMIN)
  @Post('items')
  create(@Body() dto: CreateNavMenuItemDto, @Req() req: AuthedRequest) {
    return this.service.create(dto, actor(req));
  }

  // -------- update --------
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.SUPER_ADMIN, Role.ADMIN)
  @Patch('items/:id')
  update(
    @Param('id') id: string,
    @Body() dto: UpdateNavMenuItemDto,
    @Req() req: AuthedRequest,
  ) {
    return this.service.update(id, dto, actor(req));
  }

  // -------- soft delete --------
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.SUPER_ADMIN, Role.ADMIN)
  @Delete('items/:id')
  @HttpCode(HttpStatus.NO_CONTENT)
  async softDelete(@Param('id') id: string, @Req() req: AuthedRequest) {
    await this.service.softDelete(id, actor(req));
  }

  // -------- restore --------
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.SUPER_ADMIN, Role.ADMIN)
  @Post('items/:id/restore')
  restore(@Param('id') id: string, @Req() req: AuthedRequest) {
    return this.service.restore(id, actor(req));
  }

  // -------- reorder (Serializable + bounded retry) --------
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.SUPER_ADMIN, Role.ADMIN)
  @Post('items/reorder')
  reorder(@Body() dto: ReorderNavMenuItemDto, @Req() req: AuthedRequest) {
    return this.service.reorder(dto, actor(req));
  }
}
