// Shared music player. The server owns the playback state {track, playing, position, serverTimestamp};
// each client only mirrors it. Volume is local to each listener.
// Two engines: a plain <audio> element for files (mp3/wav/https links) and YouTube's official embedded player
// (IFrame API) for YouTube links. Nothing is downloaded or re-hosted: YouTube streams to each player directly.
import { ls } from './ui.js';

const a = new Audio();
a.preload = 'auto';

export const ytIdOf = (url) => {
  const m = /^https:\/\/www\.youtube\.com\/watch\?v=([A-Za-z0-9_-]{11})$/.exec(url || '');
  return m ? m[1] : null;
};

// ---- YouTube engine -------------------------------------------------------------------------------------------
let yt = null;            // YT.Player
let ytReady = false;
let ytApi = null;         // Promise
let box = null;
let ytTimer = null;
let ytCurrent = null;     // video id loaded in the player

function loadApi() {
  if (ytApi) return ytApi;
  ytApi = new Promise((resolve, reject) => {
    if (window.YT && window.YT.Player) return resolve();
    const prev = window.onYouTubeIframeAPIReady;
    window.onYouTubeIframeAPIReady = () => { if (prev) prev(); resolve(); };
    const s = document.createElement('script');
    s.src = 'https://www.youtube.com/iframe_api';
    s.onerror = () => { ytApi = null; reject(new Error('YouTube blocked or offline')); };
    document.head.append(s);
  });
  return ytApi;
}

function ensureBox() {
  if (box) return box;
  box = document.createElement('div');
  box.id = 'ytbox';
  box.className = 'ytbox mini';
  box.hidden = true;
  box.setAttribute('aria-label', 'YouTube player');
  const inner = document.createElement('div');
  inner.id = 'ytplayer';
  box.append(inner);
  document.body.append(box);
  box.addEventListener('click', () => { if (box.classList.contains('mini')) { music.setMini(false); } });
  return box;
}

const layout = () => {
  if (!box) return;
  const showing = music.engine === 'yt';
  const hidden = music.audioOnly && !music.blocked; // if the browser needs a tap on the player, show it
  box.hidden = !showing;
  if (!showing) return;
  const slot = music.slot;
  if (hidden) {
    box.className = 'ytbox tiny';
    Object.assign(box.style, { left: '', top: '', width: '', height: '' });
  } else if (slot && slot.isConnected) {
    const r = slot.getBoundingClientRect();
    box.className = 'ytbox inpanel';
    Object.assign(box.style, { left: r.left + 'px', top: r.top + 'px', width: r.width + 'px', height: r.height + 'px' });
  } else {
    box.className = 'ytbox ' + (music.miniOn ? 'mini' : 'tiny');
    Object.assign(box.style, { left: '', top: '', width: '', height: '' });
  }
};

export const music = {
  volume: Number(ls.get('wd_vol') ?? 0.6),
  blocked: false,
  trackId: null,
  engine: null,           // 'audio' | 'yt' | null
  wantPlay: false,
  target: 0,
  pendingSeek: null,
  slot: null,
  miniOn: ls.get('wd_yt_mini') !== '0',
  audioOnly: ls.get('wd_yt_audio') !== '0', // default: hear the song, do not show the video
  errors: 0,
  status: '',
  onBlockedChange: () => {},
  onEnded: () => {},
  onUnavailable: () => {},
  onStatus: () => {},

  setVolume(v) {
    this.volume = Math.min(1, Math.max(0, v)); a.volume = this.volume; ls.set('wd_vol', String(this.volume));
    if (ytReady && yt) yt.setVolume(Math.round(this.volume * 100));
  },
  setAudioOnly(on) { this.audioOnly = on; ls.set('wd_yt_audio', on ? '1' : '0'); layout(); },
  setMini(on) { this.miniOn = on; ls.set('wd_yt_mini', on ? '1' : '0'); layout(); },
  /** Current playback position and track length in seconds, as heard on this device (0 when unknown). */
  position() {
    if (this.engine === 'yt') return ytReady && yt && yt.getCurrentTime ? Number(yt.getCurrentTime()) || 0 : 0;
    return this.engine === 'audio' ? a.currentTime || 0 : 0;
  },
  duration() {
    if (this.engine === 'yt') return ytReady && yt && yt.getDuration ? Number(yt.getDuration()) || 0 : 0;
    return this.engine === 'audio' && Number.isFinite(a.duration) ? a.duration : 0;
  },
  place(slotEl) { this.slot = slotEl || null; layout(); },

  sync(m, clockOffset, serverNow, enabled) {
    if (!enabled || !m.track) { this.stop(); return; }
    const vid = ytIdOf(m.track.url);
    const engine = vid ? 'yt' : 'audio';
    if (this.trackId !== m.track.id) {
      this.trackId = m.track.id;
      this.stopEngines();
      this.engine = engine;
      if (engine === 'audio') { this.pendingVideo = null; a.src = m.track.url; a.load(); }
      else { ensureBox(); ytCurrent = null; this.pendingVideo = vid; this.openYT(vid); }
      layout();
    }
    this.wantPlay = m.playing;
    // Server position at snapshot time, advanced by the time elapsed since (using our estimate of the server clock).
    this.target = (m.playing ? m.positionMs + (Date.now() + clockOffset - serverNow) : m.positionMs) / 1000;
    this.apply();
  },

  openYT(vid) {
    ensureBox();
    loadApi().then(() => {
      if (this.engine !== 'yt' || this.pendingVideo !== vid) return;
      if (!yt) {
        yt = new window.YT.Player('ytplayer', {
          videoId: vid,
          playerVars: { playsinline: 1, controls: 0, disablekb: 1, rel: 0, modestbranding: 1, fs: 0, origin: location.origin },
          events: {
            onReady: () => { ytReady = true; ytCurrent = vid; yt.setVolume(Math.round(this.volume * 100)); this.apply(); },
            onStateChange: (e) => this.ytState(e.data),
            onError: (e) => this.ytError(e.data),
          },
        });
      } else if (ytReady && ytCurrent !== vid) {
        ytCurrent = vid;
        const start = Math.max(0, this.target || 0);
        if (this.wantPlay) yt.loadVideoById({ videoId: vid, startSeconds: start }); else yt.cueVideoById({ videoId: vid, startSeconds: start });
      }
    }).catch(() => this.onUnavailable(this.trackId, 'offline'));
  },

  ytState(s) {
    const S = window.YT.PlayerState;
    this.status = ({ '-1': 'starting', 0: 'ended', 1: 'playing', 2: 'paused', 3: 'loading', 5: 'ready' })[s] || String(s);
    this.onStatus();
    if (s === S.PLAYING) { this.errors = 0; this.setBlocked(false); clearTimeout(ytTimer); }
    else if (s === S.ENDED && this.trackId) this.onEnded(this.trackId);
  },

  ytError(code) {
    const id = this.trackId;
    this.status = `error ${code}`;
    this.onStatus();
    this.errors += 1;
    this.onUnavailable(id, code);
    if (this.errors <= 3 && id) this.onEnded(id); // ask the server to move on (first report wins)
  },

  seek(t) {
    if (this.engine === 'yt') {
      if (ytReady && yt && ytCurrent && Math.abs((yt.getCurrentTime?.() || 0) - t) > 1.8) yt.seekTo(t, true);
      return;
    }
    if (a.readyState >= 1) { if (Math.abs(a.currentTime - t) > 1.2) a.currentTime = t; }
    else this.pendingSeek = t;
  },

  apply() {
    if (this.engine === 'yt') {
      if (!ytReady || !yt) return;
      if (ytCurrent !== this.pendingVideo && this.pendingVideo) return this.openYT(this.pendingVideo);
      if (!this.wantPlay) { yt.pauseVideo(); this.seek(this.target); return; }
      this.seek(this.target);
      const st = yt.getPlayerState?.();
      if (st !== window.YT.PlayerState.PLAYING && st !== window.YT.PlayerState.BUFFERING) {
        yt.playVideo();
        clearTimeout(ytTimer);
        // Browsers refuse to start media without a tap; if it has not started shortly, ask the user to tap.
        ytTimer = setTimeout(() => {
          const s2 = yt.getPlayerState?.();
          if (this.wantPlay && s2 !== window.YT.PlayerState.PLAYING && s2 !== window.YT.PlayerState.BUFFERING) this.setBlocked(true);
        }, 2500);
      }
      return;
    }
    if (!this.wantPlay) { a.pause(); this.seek(this.target); return; }
    this.seek(this.target);
    const p = a.play();
    if (p && p.catch) p.then(() => this.setBlocked(false)).catch((e) => { if (e && e.name === 'NotAllowedError') this.setBlocked(true); });
  },

  setBlocked(v) { if (this.blocked !== v) { this.blocked = v; layout(); this.onBlockedChange(v); } },
  unlock() { /* called from a user gesture; the next play() is allowed */ if (this.wantPlay) this.apply(); },
  resume() { this.apply(); },

  stopEngines() {
    a.pause(); a.removeAttribute('src'); a.load();
    clearTimeout(ytTimer);
    if (ytReady && yt) { try { yt.pauseVideo(); } catch { /* player gone */ } }
    this.pendingSeek = null;
  },
  stop() { this.trackId = null; this.engine = null; this.wantPlay = false; this.pendingVideo = null; this.stopEngines(); this.setBlocked(false); layout(); },
};

a.volume = music.volume;
a.addEventListener('loadedmetadata', () => { if (music.pendingSeek !== null) { a.currentTime = Math.min(music.pendingSeek, (a.duration || 1e9) - 0.1); music.pendingSeek = null; } });
a.addEventListener('ended', () => { if (music.trackId && music.engine === 'audio') music.onEnded(music.trackId); });
// Any tap is a user gesture: if the browser blocked autoplay, retry on the next interaction.
document.addEventListener('pointerdown', () => { if (music.blocked) music.resume(); }, { passive: true });
window.addEventListener('resize', layout);
setInterval(() => { if (music.engine === 'yt') layout(); }, 300);
