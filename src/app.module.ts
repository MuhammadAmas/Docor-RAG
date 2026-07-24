import { Module } from '@nestjs/common';
import { IngestionModule } from './ingestion/ingestion.module';
import { QueryModule } from './query/query.module';
import { VectorStoreModule } from './vector-store/vector-store.module';
import { EmbeddingsModule } from './embeddings/embeddings.module';
import { LlmModule } from './llm/llm.module';
import { HealthController } from './health.controller';

@Module({
  imports: [
    EmbeddingsModule,
    VectorStoreModule,
    LlmModule,
    IngestionModule,
    QueryModule,
  ],
  controllers: [HealthController],
})
export class AppModule {}
