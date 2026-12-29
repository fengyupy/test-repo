import {
  Body,
  Controller,
  Delete,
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
  ArrayMinSize,
  IsArray,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Length,
  MaxLength,
  Min,
  ValidateIf,
} from 'class-validator';
import { Type } from 'class-transformer';
import { ApplicationsService } from './applications.service.js';
import { Actor, CurrentUser, RequestId } from '../../common/http/request-context.js';
import { pagination } from '../../common/http/query.js';

class CreateApplicationDto {
  @IsString() @Length(1, 64) appKey!: string;
  @IsString() @Length(1, 120) name!: string;
  @IsOptional() @IsString() @MaxLength(2000) description?: string;
  @IsArray() @ArrayMinSize(1) @IsUUID('4', { each: true }) owners!: string[];
}

class UpdateApplicationDto {
  @IsString() @Length(1, 120) name!: string;
  @IsOptional() @IsString() @MaxLength(2000) description?: string;
  @Type(() => Number) @IsInt() @Min(1) lockVersion!: number;
}

class LockVersionDto {
  @Type(() => Number) @IsInt() @Min(1) lockVersion!: number;
}

class MemberDto {
  @IsIn(['owner', 'maintainer', 'viewer']) role!: 'owner' | 'maintainer' | 'viewer';
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) lockVersion?: number;
}

@Controller('applications')
export class ApplicationsController {
  constructor(@Inject(ApplicationsService) private readonly applications: ApplicationsService) {}

  @Get()
  list(
    @Actor() actor: CurrentUser,
    @Query('keyword') keyword?: string,
    @Query('archived') archived?: string,
    @Query('page') page?: string,
    @Query('pageSize') pageSize?: string,
  ) {
    return this.applications.list(actor, keyword, archived, pagination(page, pageSize));
  }

  @Post()
  create(
    @Actor() actor: CurrentUser,
    @Body() body: CreateApplicationDto,
    @RequestId() requestId: string,
  ) {
    return this.applications.create(actor, body, requestId);
  }

  @Get(':id')
  detail(@Actor() actor: CurrentUser, @Param('id') id: string) {
    return this.applications.detail(actor, id);
  }

  @Patch(':id')
  update(
    @Actor() actor: CurrentUser,
    @Param('id') id: string,
    @Body() body: UpdateApplicationDto,
    @RequestId() requestId: string,
  ) {
    return this.applications.update(actor, id, body, requestId);
  }

  @Post(':id/archive')
  @HttpCode(200)
  archive(
    @Actor() actor: CurrentUser,
    @Param('id') id: string,
    @Body() body: LockVersionDto,
    @RequestId() requestId: string,
  ) {
    return this.applications.setArchived(actor, id, true, body.lockVersion, requestId);
  }

  @Post(':id/unarchive')
  @HttpCode(200)
  unarchive(
    @Actor() actor: CurrentUser,
    @Param('id') id: string,
    @Body() body: LockVersionDto,
    @RequestId() requestId: string,
  ) {
    return this.applications.setArchived(actor, id, false, body.lockVersion, requestId);
  }

  @Get(':id/members')
  members(
    @Actor() actor: CurrentUser,
    @Param('id') id: string,
    @Query('page') page?: string,
    @Query('pageSize') pageSize?: string,
  ) {
    return this.applications.members(actor, id, pagination(page, pageSize));
  }

  @Put(':id/members/:userId')
  putMember(
    @Actor() actor: CurrentUser,
    @Param('id') id: string,
    @Param('userId') userId: string,
    @Body() body: MemberDto,
    @RequestId() requestId: string,
  ) {
    return this.applications.putMember(actor, id, userId, body, requestId);
  }

  @Delete(':id/members/:userId')
  @HttpCode(204)
  removeMember(
    @Actor() actor: CurrentUser,
    @Param('id') id: string,
    @Param('userId') userId: string,
    @Query('lockVersion') lockVersion: string,
    @RequestId() requestId: string,
  ) {
    return this.applications.removeMember(actor, id, userId, Number(lockVersion), requestId);
  }

  @Get(':id/audit')
  audit(
    @Actor() actor: CurrentUser,
    @Param('id') id: string,
    @Query('objectType') objectType?: string,
    @Query('page') page?: string,
    @Query('pageSize') pageSize?: string,
  ) {
    return this.applications.audit(actor, id, objectType, pagination(page, pageSize));
  }
}
