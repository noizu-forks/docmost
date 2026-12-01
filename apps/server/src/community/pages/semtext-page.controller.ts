// SemText mode REST endpoints (phase 1a): raw-source read/write for pages
// whose content_format is 'semtext'. These pages are not Yjs-collaborative —
// saves are last-write-wins over plain REST. The ProseMirror `content` column
// carries a stub so downstream JSON consumers never see a real PM doc.
import {
  BadRequestException,
  Body,
  Controller,
  Get,
  NotFoundException,
  Param,
  Put,
  UseFilters,
  UseGuards,
} from '@nestjs/common';
import { AuthUser } from '../../common/decorators/auth-user.decorator';
import { Page, User } from '@docmost/db/types/entity.types';
import { PageRepo } from '@docmost/db/repos/page/page.repo';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { PageAccessService } from '../../core/page/page-access/page-access.service';
import { PutSemtextSourceDto } from './dto/semtext-page.dto';
import { V1ExceptionFilter } from '../http/error-filter';
import {
  SEMTEXT_STUB,
  validateSemtextSource,
} from '../../core/semtext/semtext-validation';

export const SEMTEXT_CONTENT_FORMAT = 'semtext';

@UseGuards(JwtAuthGuard)
@UseFilters(V1ExceptionFilter)
@Controller('pages')
export class SemtextPageController {
  constructor(
    private readonly pageRepo: PageRepo,
    private readonly pageAccessService: PageAccessService,
  ) {}

  @Get(':pageId/source')
  async getSource(@Param('pageId') pageId: string, @AuthUser() user: User) {
    const page = await this.pageRepo.findById(pageId, {
      includeTextContent: true,
      includeSpace: true,
    });
    if (!page) {
      throw new NotFoundException('Page not found');
    }
    this.assertSemtextPage(page);
    await this.pageAccessService.validateCanView(page, user);
    return this.toSourceResponse(page);
  }

  @Put(':pageId/source')
  async putSource(
    @Param('pageId') pageId: string,
    @Body() dto: PutSemtextSourceDto,
    @AuthUser() user: User,
  ) {
    const page = await this.pageRepo.findById(pageId, {
      includeTextContent: true,
      includeSpace: true,
    });
    if (!page) {
      throw new NotFoundException('Page not found');
    }
    this.assertSemtextPage(page);

    const { hasRestriction } = await this.pageAccessService.validateCanEdit(
      page,
      user,
    );

    const validation = validateSemtextSource(dto.source);
    if (!validation.ok) {
      throw new BadRequestException(validation.reason);
    }

    await this.pageRepo.updatePage(
      {
        textContent: dto.source,
        content: SEMTEXT_STUB,
        // keep ydoc NULL: semtext pages never enter collaboration
        lastUpdatedById: user.id,
      },
      page.id,
    );

    const updated = await this.pageRepo.findById(pageId, {
      includeTextContent: true,
      includeSpace: true,
    });
    return { ...this.toSourceResponse(updated), permissions: { canEdit: true, hasRestriction } };
  }

  private assertSemtextPage(page: Page): void {
    if (page.contentFormat !== SEMTEXT_CONTENT_FORMAT) {
      throw new BadRequestException(
        `Page ${page.slugId} is not a SemText page (content_format=${page.contentFormat ?? 'markdown'})`,
      );
    }
  }

  private toSourceResponse(page: Page) {
    return {
      id: page.id,
      slugId: page.slugId,
      title: page.title,
      contentFormat: page.contentFormat,
      source: page.textContent ?? '',
      updatedAt: page.updatedAt,
    };
  }
}
