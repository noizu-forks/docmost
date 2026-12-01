// SemText runtime assets (scoped CSS, semtext.js, themes.json) served as
// static files at /semtext-assets/*. Registered from CommunityModule so the
// fork owns the wiring; assets are copied into apps/server/dist by the
// nest-cli.json assets config and ship in the existing Docker image COPY.
import { Module, OnModuleInit } from '@nestjs/common';
import { HttpAdapterHost } from '@nestjs/core';
import { join } from 'path';
import * as fs from 'node:fs';
import fastifyStatic from '@fastify/static';

@Module({})
export class SemtextAssetsModule implements OnModuleInit {
  constructor(private readonly httpAdapterHost: HttpAdapterHost) {}

  public async onModuleInit() {
    const app = this.httpAdapterHost.httpAdapter.getInstance();

    const candidates = [
      // compiled (docker + nest build): dist/core/semtext/assets
      join(__dirname, 'assets'),
      // running from source
      join(process.cwd(), 'apps/server/src/core/semtext/assets'),
    ];
    const root = candidates.find((p) => fs.existsSync(p));
    if (!root) {
      return; // assets not present (e.g. unit tests) — skip silently
    }

    await app.register(fastifyStatic, {
      root,
      prefix: '/semtext-assets/',
      decorateReply: false, // StaticModule already decorated the reply
      setHeaders: (reply: any, pathName: string) => {
        reply.header('Cache-Control', 'public, max-age=3600');
        reply.header('X-Content-Type-Options', 'nosniff');
      },
    });
  }
}
