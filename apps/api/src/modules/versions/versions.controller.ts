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
  Query,
} from '@nestjs/common';
import {
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Length,
  Matches,
  MaxLength,
  Min,
  ValidateIf,
} from 'class-validator';
import { Type } from 'class-transformer';
import { VersionsService } from './versions.service.js';
import { Actor, CurrentUser, RequestId } from '../../common/http/request-context.js';
import { optionalDate, pagination } from '../../common/http/query.js';

const DATE = /^\d{4}-\d{2}-\d{2}$/;

class CreateVersionDto {
  @IsUUID() applicationId!: string;
  @IsString() @Length(1, 128) versionNumber!: string;
  @IsUUID() ownerId!: string;
  @IsOptional() @IsIn(['unpublished', 'published', 'deprecated']) status?:
    'unpublished' | 'published' | 'deprecated';
  @IsString() @Length(1, 10000) changeSummary!: string;
  @ValidateIf((_o, value) => value !== null && value !== undefined && value !== '')
  @Matches(DATE)
  plannedReleaseDate?: string | null;
  @ValidateIf((_o, value) => value !== null && value !== undefined && value !== '')
  @Matches(DATE)
  actualReleaseDate?: string | null;
}

class UpdateVersionDto {
  @IsString() @Length(1, 128) versionNumber!: string;
  @IsUUID() ownerId!: string;
  @IsIn(['unpublished', 'published', 'deprecated']) status!:
    'unpublished' | 'published' | 'deprecated';
  @IsString() @Length(1, 10000) changeSummary!: string;
  @ValidateIf((_o, value) => value !== null && value !== undefined && value !== '')
  @Matches(DATE)
  plannedReleaseDate?: string | null;
  @ValidateIf((_o, value) => value !== null && value !== undefined && value !== '')
  @Matches(DATE)
  actualReleaseDate?: string | null;
  @Type(() => Number) @IsInt() @Min(1) lockVersion!: number;
}

class LinkDto {
  @IsString() @Length(1, 120) name!: string;
  @IsIn(['code', 'build', 'deployment', 'document', 'other']) type!:
    'code' | 'build' | 'deployment' | 'document' | 'other';
  @IsString() @MaxLength(2048) url!: string;
}

class UpdateLinkDto extends LinkDto {
  @Type(() => Number) @IsInt() @Min(1) lockVersion!: number;
}

@Controller('versions')
export class VersionsController {
  constructor(@Inject(VersionsService) private readonly versions: VersionsService) {}

  @Get()
  list(@Actor() actor: CurrentUser, @Query() query: Record<string, string>) {
    return this.versions.list(actor, {
      ...query,
      actualReleasedFrom: optionalDate(query.actualReleasedFrom, 'actualReleasedFrom'),
      actualReleasedTo: optionalDate(query.actualReleasedTo, 'actualReleasedTo'),
      ...pagination(query.page, query.pageSize),
    });
  }

  @Post()
  create(
    @Actor() actor: CurrentUser,
    @Body() body: CreateVersionDto,
    @RequestId() requestId: string,
  ) {
    return this.versions.create(actor, body, requestId);
  }

  @Get(':id')
  detail(@Actor() actor: CurrentUser, @Param('id') id: string) {
    return this.versions.detail(actor, id);
  }

  @Patch(':id')
  update(
    @Actor() actor: CurrentUser,
    @Param('id') id: string,
    @Body() body: UpdateVersionDto,
    @RequestId() requestId: string,
  ) {
    return this.versions.update(actor, id, body, requestId);
  }

  @Get(':id/audit')
  audit(
    @Actor() actor: CurrentUser,
    @Param('id') id: string,
    @Query('page') page?: string,
    @Query('pageSize') pageSize?: string,
  ) {
    return this.versions.audit(actor, id, pagination(page, pageSize));
  }

  @Post(':id/links')
  addLink(
    @Actor() actor: CurrentUser,
    @Param('id') id: string,
    @Body() body: LinkDto,
    @RequestId() requestId: string,
  ) {
    return this.versions.addLink(actor, id, body, requestId);
  }

  @Patch(':id/links/:linkId')
  updateLink(
    @Actor() actor: CurrentUser,
    @Param('id') id: string,
    @Param('linkId') linkId: string,
    @Body() body: UpdateLinkDto,
    @RequestId() requestId: string,
  ) {
    return this.versions.updateLink(actor, id, linkId, body, requestId);
  }

  @Delete(':id/links/:linkId')
  @HttpCode(204)
  removeLink(
    @Actor() actor: CurrentUser,
    @Param('id') id: string,
    @Param('linkId') linkId: string,
    @Query('lockVersion') lockVersion: string,
    @RequestId() requestId: string,
  ) {
    return this.versions.removeLink(actor, id, linkId, Number(lockVersion), requestId);
  }
}
