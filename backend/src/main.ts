import { ValidationPipe } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';
import { frontendOrigin } from './frontend-origin';

async function bootstrap() {
  const app = await NestFactory.create(AppModule);

  const production = process.env.NODE_ENV === 'production';
  const origin = frontendOrigin(process.env.FRONTEND_URL, production);
  app.enableCors({ origin });

  // Validasi body & query otomatis berdasarkan DTO.
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
    }),
  );

  const port = process.env.PORT ?? 3000;
  await app.listen(port, production ? '0.0.0.0' : 'localhost');
  console.log(`Warung UMKM API port ${port}, CORS: ${origin || 'nonaktif'}`);
}
void bootstrap();
