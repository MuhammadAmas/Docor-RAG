import { Body, Controller, Post } from '@nestjs/common';
import { QueryService } from './query.service';
import { AskDto } from './ask.dto';

@Controller('query')
export class QueryController {
  constructor(private readonly queryService: QueryService) {}

  @Post('ask')
  async ask(@Body() body: AskDto) {
    // Leave undefined so QueryService's DEFAULT_TOP_K (7) applies unless
    // the caller explicitly passes topK.
    return this.queryService.ask(body.question, body.topK);
  }
}
