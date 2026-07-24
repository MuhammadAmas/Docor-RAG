import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { NestExpressApplication } from '@nestjs/platform-express';
import { join } from 'path';
import { AppModule } from './app.module';

async function bootstrap() {
  const app = await NestFactory.create<NestExpressApplication>(AppModule);
  app.enableCors();
  app.useStaticAssets(join(process.cwd(), 'public'));

  const port = process.env.PORT || 3000;
  await app.listen(port);
  console.log(`\n  Docor is ready → http://localhost:${port}\n`);
}
bootstrap();
