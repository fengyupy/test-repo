import {
  Body,
  Controller,
  Get,
  HttpCode,
  Inject,
  Param,
  Patch,
  Post,
  Put,
  Query,
} from '@nestjs/common';
import {
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Length,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';
import { Type } from 'class-transformer';
import { UsersService } from './users.service.js';
import { Actor, CurrentUser, RequestId } from '../../common/http/request-context.js';
import { pagination } from '../../common/http/query.js';

class CreateUserDto {
  @IsString() @Length(1, 64) username!: string;
  @IsString() @Length(1, 120) displayName!: string;
  @IsString() @MinLength(12) @MaxLength(128) initialPassword!: string;
  @IsIn(['member', 'admin']) platformRole!: 'member' | 'admin';
}

class UpdateUserDto {
  @IsOptional() @IsString() @Length(1, 120) displayName?: string;
  @IsOptional() @IsIn(['active', 'disabled']) status?: 'active' | 'disabled';
  @IsOptional() @IsIn(['member', 'admin']) platformRole?: 'member' | 'admin';
  @Type(() => Number) @IsInt() @Min(1) lockVersion!: number;
}

class PasswordDto {
  @IsString() @MinLength(12) @MaxLength(128) newPassword!: string;
}

@Controller('users')
export class UsersController {
  constructor(@Inject(UsersService) private readonly users: UsersService) {}

  @Get('options')
  options() {
    return this.users.options();
  }

  @Get()
  list(
    @Actor() actor: CurrentUser,
    @Query('keyword') keyword?: string,
    @Query('page') page?: string,
    @Query('pageSize') pageSize?: string,
  ) {
    return this.users.list(actor, keyword, pagination(page, pageSize));
  }

  @Post()
  create(@Actor() actor: CurrentUser, @Body() body: CreateUserDto, @RequestId() requestId: string) {
    return this.users.create(actor, body, requestId);
  }

  @Patch(':id')
  update(
    @Actor() actor: CurrentUser,
    @Param('id') id: string,
    @Body() body: UpdateUserDto,
    @RequestId() requestId: string,
  ) {
    return this.users.update(actor, id, body, requestId);
  }

  @Put(':id/password')
  @HttpCode(204)
  resetPassword(
    @Actor() actor: CurrentUser,
    @Param('id') id: string,
    @Body() body: PasswordDto,
    @RequestId() requestId: string,
  ) {
    return this.users.resetPassword(actor, id, body.newPassword, requestId);
  }
}
