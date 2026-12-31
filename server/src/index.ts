import { createApp } from './app.js';

const port = Number(process.env.PORT ?? 8787);
if (process.argv.includes('--local') || !process.env.WAX_PROVIDER) process.env.WAX_PROVIDER='codex';
const { app } = createApp();

const host = process.env.WAX_PROVIDER==='codex' ? '127.0.0.1' : (process.env.HOST || '127.0.0.1');
app.listen(port, host, () => {
  console.log(`Wax Museum server listening on http://${host}:${port}`);
});
