import {
  Controller,
  Post,
  Delete,
  Get,
  UploadedFile,
  UseInterceptors,
  BadRequestException,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { IngestionService } from './ingestion.service';
import { VectorStoreService } from '../vector-store/vector-store.service';

@Controller('ingestion')
export class IngestionController {
  constructor(
    private readonly ingestionService: IngestionService,
    private readonly vectorStore: VectorStoreService,
  ) {}

  @Get('status')
  status() {
    const sources = new Map<string, number>();
    for (const chunk of this.vectorStore.listMeta()) {
      sources.set(chunk.source, (sources.get(chunk.source) || 0) + 1);
    }
    return {
      totalChunks: this.vectorStore.count(),
      documents: [...sources.entries()].map(([source, chunks]) => ({
        source,
        chunks,
      })),
    };
  }

  @Post('upload')
  @UseInterceptors(FileInterceptor('file'))
  async upload(@UploadedFile() file: Express.Multer.File) {
    if (!file) {
      throw new BadRequestException('No file uploaded. Send a multipart form with field name "file".');
    }
    if (file.mimetype !== 'application/pdf') {
      throw new BadRequestException('Only PDF files are supported right now.');
    }

    return this.ingestionService.ingestPdfBuffer(file.buffer, file.originalname);
  }

  @Delete('clear')
  clear() {
    this.vectorStore.clear();
    return { cleared: true, totalChunksInStore: 0 };
  }
}
