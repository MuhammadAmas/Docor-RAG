import { Module } from '@nestjs/common';
import { QueryController } from './query.controller';
import { QueryService } from './query.service';
import { EmbeddingsModule } from '../embeddings/embeddings.module';
import { VectorStoreModule } from '../vector-store/vector-store.module';
import { LlmModule } from '../llm/llm.module';

@Module({
  imports: [EmbeddingsModule, VectorStoreModule, LlmModule],
  controllers: [QueryController],
  providers: [QueryService],
})
export class QueryModule {}
