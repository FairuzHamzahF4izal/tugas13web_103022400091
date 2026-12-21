import { Test, TestingModule } from '@nestjs/testing';
import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { App } from 'supertest/types';
import { AppModule } from './../src/app.module';
import { frontendOrigin } from '../src/frontend-origin';

describe('AppController (e2e)', () => {
  let app: INestApplication<App>;

  beforeEach(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleFixture.createNestApplication();
    app.enableCors({ origin: frontendOrigin('https://warung.example/', true) });
    await app.init();
  });

  it('/ (GET)', () => {
    return request(app.getHttpServer())
      .get('/')
      .expect(200)
      .expect('Hello World!');
  });

  it('preflight AI mengizinkan origin frontend dan header JWT', async () => {
    await request(app.getHttpServer())
      .options('/ai/menu-draft')
      .set('Origin', 'https://warung.example')
      .set('Access-Control-Request-Method', 'POST')
      .set('Access-Control-Request-Headers', 'authorization,content-type')
      .expect(204)
      .expect('Access-Control-Allow-Origin', 'https://warung.example')
      .expect('Access-Control-Allow-Headers', /authorization,content-type/i);
  });

  it('tanpa domain produksi CORS nonaktif', () => {
    expect(frontendOrigin(undefined, true)).toBe(false);
  });

  afterEach(async () => {
    await app.close();
  });
});
