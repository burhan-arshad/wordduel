import type { Env } from './types';
import { handleAdmin } from './admin';
import { handlePublic, handleWebSocket } from './api/public';
import { normalizeRoomCode } from './utils/validate';
import { apiError } from './utils/http';
import { serveMedia } from './api/media';

export { GameRoom } from './durable-objects/GameRoom';

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    try {
      const ws = url.pathname.match(/^\/ws\/([A-Za-z0-9]{4,10})$/);
      if (ws) {
        const code = normalizeRoomCode(ws[1]);
        return code ? await handleWebSocket(request, env, code) : new Response('Bad room code', { status: 400 });
      }
      if (url.pathname.startsWith('/api/media/')) return await serveMedia(request, env, url);
      if (url.pathname.startsWith('/api/admin/')) return await handleAdmin(request, env, url);
      if (url.pathname.startsWith('/api/')) {
        return (await handlePublic(request, env, url)) ?? apiError(404, 'not_found', 'Unknown endpoint.');
      }
      return env.ASSETS.fetch(request);
    } catch (e) {
      console.error('Unhandled error', e);
      return apiError(500, 'server_error', 'Something went wrong on our side.');
    }
  },
} satisfies ExportedHandler<Env>;
