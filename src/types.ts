export interface Env {
  DB: D1Database;
  GAME_ROOM: DurableObjectNamespace;
  ASSETS: Fetcher;
  ADMIN_USERNAME?: string;
  ADMIN_PASSWORD?: string;
  SESSION_SECRET?: string;
  /** R2 bucket for uploaded MP3 files (optional: without it the admin upload shows a setup message). */
  MUSIC?: R2Bucket;
  /** Optional: Google API key (YouTube Data API v3). Enables search for embeddable songs in the admin panel. */
  YOUTUBE_API_KEY?: string;
}
