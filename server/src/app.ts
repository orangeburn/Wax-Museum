import cors from 'cors';
import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadEnvFile } from './config/env.js';
import { withLlmRequestConfig } from './config/llm-request-context.js';
import { LocalAiService } from './services/ai.js';
import { createSessionRouter } from './routes/sessions.js';
import { SaveStore, SessionNotFoundError } from './services/save-store.js';
import { SessionService } from './services/session-service.js';
import { roomRouter } from './rooms/router.js';
import type { Model } from './rooms/model.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export interface AppOptions {
  roomModel?: Model;
  saveDir?: string;
  randomSource?: () => number;
}

export function createApp(options: AppOptions = {}) {
  loadEnvFile();
  const saveDir = options.saveDir ?? path.resolve(__dirname, '../data/saves');
  const sessionService = new SessionService(new SaveStore(saveDir), new LocalAiService(), options.randomSource);
  const app = express();

  app.use(express.json());
  app.use('/api/rooms', roomRouter(path.join(saveDir, 'rooms'), options.roomModel, options.randomSource));
  if (process.env.WAX_PROVIDER!=='codex') app.use(cors());
  app.use((request, _response, next) => withLlmRequestConfig(request, next));
  app.get('/health', (_request, response) => {
    response.json({ ok: true, rooms: true });
  });
  if (process.env.WAX_PROVIDER!=='codex') app.use('/api', createSessionRouter(sessionService));
  const client = path.resolve(__dirname, '../../client/dist');
  app.use(express.static(client));
  app.get(/^\/(?!api\/).*/, (_req, res) => { res.sendFile(path.join(client, 'index.html')); });
  app.use((error: unknown, _request: express.Request, response: express.Response, _next: express.NextFunction) => {
    if (error instanceof SessionNotFoundError) {
      response.status(404).json({ message: error.message });
      return;
    }

    if (error instanceof Error) {
      response.status(400).json({ message: error.message });
      return;
    }

    response.status(500).json({ message: '未知错误' });
  });

  return { app, sessionService };
}
