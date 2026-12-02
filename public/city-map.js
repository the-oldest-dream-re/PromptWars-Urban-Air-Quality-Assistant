/**
 * Self-contained Slippy Tile City Map renderer using OpenStreetMap open-source tiles
 * with smooth zoom fly-in transition, drag-to-pan, wheel zoom, dark/light themes,
 * per-tile offscreen filter caching, demand-driven render loop, and offline grid fallback.
 */

const DEG = Math.PI / 180;
const TILE_SIZE = 256;

function clamp(v, min, max) {
  return Math.min(max, Math.max(min, v));
}

function easeOutCubic(t) {
  return 1 - Math.pow(1 - t, 3);
}

function aqiColor(aqi) {
  const v = Number(aqi) || 0;
  if (v <= 50) return '#22c55e';
  if (v <= 100) return '#eab308';
  if (v <= 150) return '#f97316';
  if (v <= 200) return '#ef4444';
  if (v <= 300) return '#c084fc';
  return '#fb7185';
}

export function latLonToTile(lat, lon, zoom) {
  const n = Math.pow(2, zoom);
  const clampedLat = clamp(lat, -85.0511, 85.0511);
  const phi = clampedLat * DEG;
  const x = ((lon + 180) / 360) * n;
  const y = ((1 - Math.log(Math.tan(phi) + 1 / Math.cos(phi)) / Math.PI) / 2) * n;
  return { x, y };
}

export function tileToLatLon(tx, ty, zoom) {
  const n = Math.pow(2, zoom);
  const lon = (tx / n) * 360 - 180;
  const nPi = Math.PI - (2 * Math.PI * ty) / n;
  const lat = (180 / Math.PI) * Math.atan(0.5 * (Math.exp(nPi) - Math.exp(-nPi)));
  return { lat, lon };
}

function buildDarkTileCanvas(img) {
  try {
    const off = document.createElement('canvas');
    off.width = TILE_SIZE;
    off.height = TILE_SIZE;
    const octx = off.getContext('2d');
    octx.filter = 'invert(90%) hue-rotate(180deg) brightness(94%) contrast(88%)';
    octx.drawImage(img, 0, 0, TILE_SIZE, TILE_SIZE);
    return off;
  } catch {
    return null;
  }
}

export class CityMap {
  constructor(canvas, { theme = 'dark' } = {}) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d', { alpha: false });
    this.theme = theme;
    this.active = false;
    this.viewportPaused = false;
    this.lat = 28.6139;
    this.lon = 77.209;
    this.targetInfo = null;
    this.zoom = 12.2;
    this.anim = null;
    this.tileCache = new Map();
    this.dragging = false;
    this.lastPointer = null;
    this.width = 800;
    this.height = 540;
    this.dpr = 1;

    this.dirty = false;
    this._rafId = null;
    this._lastRenderTs = 0;

    this._bindEvents();
    this._resize();
  }

  setTheme(theme) {
    this.theme = theme === 'light' ? 'light' : 'dark';
    this.dirty = true;
    this._scheduleNext();
  }

  setViewportPaused(paused) {
    this.viewportPaused = Boolean(paused);
    if (this.viewportPaused) {
      this._stopLoop();
    } else if (this.active) {
      this.dirty = true;
      this._scheduleNext();
    }
  }

  setActive(active) {
    this.active = Boolean(active);
    if (this.active) {
      this._resize();
      this.dirty = true;
      this._scheduleNext();
    } else {
      this.anim = null;
      this._stopLoop();
    }
  }

  /**
   * Smoothly fly/zoom into the target city's actual street/neighborhood map.
   */
  showCity(location, { startZoom = 9.8, endZoom = 12.4, durationMs = 950 } = {}) {
    if (!location || !Number.isFinite(Number(location.lat)) || !Number.isFinite(Number(location.lon))) {
      return;
    }
    this.lat = clamp(Number(location.lat), -85, 85);
    this.lon = Number(location.lon);
    this.targetInfo = { ...location, lat: this.lat, lon: this.lon };
    const reduced = typeof window !== 'undefined' && Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches);
    this.zoom = reduced || durationMs <= 0 ? endZoom : startZoom;
    this.active = true;
    this._resize();
    this.dirty = true;

    this.anim = reduced || durationMs <= 0 ? null : {
      startTs: performance.now(),
      durationMs,
      startZoom,
      endZoom
    };
    this._scheduleNext();
  }

  zoomBy(delta) {
    this.anim = null;
    this.zoom = clamp(this.zoom + delta, 5, 16);
    this.dirty = true;
    this._scheduleNext();
  }

  _bindEvents() {
    window.addEventListener('resize', () => {
      if (this.active) this._resize();
    });
    if (typeof ResizeObserver !== 'undefined' && this.canvas.parentElement) {
      this._ro = new ResizeObserver(() => {
        if (this.active) this._resize();
      });
      this._ro.observe(this.canvas.parentElement);
    }

    document.addEventListener('visibilitychange', () => {
      if (!document.hidden && this.active && !this.viewportPaused) {
        this.dirty = true;
        this._scheduleNext();
      } else if (document.hidden) {
        this._stopLoop();
      }
    });

    this.canvas.addEventListener('pointerdown', (e) => {
      if (!this.active) return;
      this.dragging = true;
      this.anim = null;
      this.lastPointer = { x: e.clientX, y: e.clientY };
      this.canvas.setPointerCapture?.(e.pointerId);
      this._scheduleNext();
    });

    this.canvas.addEventListener('pointermove', (e) => {
      if (!this.dragging || !this.lastPointer || !this.active) return;
      const dx = e.clientX - this.lastPointer.x;
      const dy = e.clientY - this.lastPointer.y;
      this.lastPointer = { x: e.clientX, y: e.clientY };

      const center = latLonToTile(this.lat, this.lon, this.zoom);
      const next = tileToLatLon(center.x - dx / TILE_SIZE, center.y - dy / TILE_SIZE, this.zoom);
      this.lat = clamp(next.lat, -85, 85);
      this.lon = ((next.lon + 180) % 360 + 360) % 360 - 180;
      this.dirty = true;
    });

    const end = () => {
      this.dragging = false;
      this.lastPointer = null;
    };
    this.canvas.addEventListener('pointerup', end);
    this.canvas.addEventListener('pointercancel', end);

    this.canvas.addEventListener(
      'wheel',
      (e) => {
        if (!this.active) return;
        e.preventDefault();
        this.anim = null;
        this.zoom = clamp(this.zoom + (e.deltaY < 0 ? 0.55 : -0.55), 5, 16);
        this.dirty = true;
        this._scheduleNext();
      },
      { passive: false }
    );

    this.canvas.addEventListener('keydown', (e) => {
      if (!this.active) return;
      const panPx = 48;
      const panBy = (dx, dy) => {
        const center = latLonToTile(this.lat, this.lon, this.zoom);
        const next = tileToLatLon(center.x + dx / TILE_SIZE, center.y + dy / TILE_SIZE, this.zoom);
        this.lat = clamp(next.lat, -85, 85);
        this.lon = ((next.lon + 180) % 360 + 360) % 360 - 180;
      };
      const actions = {
        ArrowLeft: () => panBy(-panPx, 0),
        ArrowRight: () => panBy(panPx, 0),
        ArrowUp: () => panBy(0, -panPx),
        ArrowDown: () => panBy(0, panPx),
        '+': () => { this.zoom = clamp(this.zoom + 0.65, 5, 16); },
        '=': () => { this.zoom = clamp(this.zoom + 0.65, 5, 16); },
        '-': () => { this.zoom = clamp(this.zoom - 0.65, 5, 16); }
      };
      if (!actions[e.key]) return;
      e.preventDefault();
      this.anim = null;
      actions[e.key]();
      this.dirty = true;
      this._scheduleNext();
    });
  }

  _resize() {
    const rect = this.canvas.parentElement?.getBoundingClientRect();
    const width = Math.max(300, Math.floor(rect?.width || 800));
    const height = Math.max(300, Math.floor(rect?.height || 540));
    const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
    this.canvas.width = Math.floor(width * dpr);
    this.canvas.height = Math.floor(height * dpr);
    this.width = width;
    this.height = height;
    this.dpr = dpr;
    this.dirty = true;
  }

  _getTile(z, x, y) {
    const n = Math.pow(2, z);
    if (y < 0 || y >= n) return null;
    const wrappedX = ((x % n) + n) % n;
    const key = `osm/${z}/${wrappedX}/${y}`;

    if (this.tileCache.has(key)) {
      return this.tileCache.get(key);
    }

    const directUrl = `https://tile.openstreetmap.org/${z}/${wrappedX}/${y}.png`;
    const proxyUrl = `/api/tiles/${z}/${wrappedX}/${y}.png`;
    const entry = { status: 'loading', img: new Image(), darkCanvas: null, retriedProxy: false };
    entry.img.referrerPolicy = 'strict-origin-when-cross-origin';
    entry.img.onload = () => {
      entry.status = 'loaded';
      this.dirty = true;
      if (this.active && !this.viewportPaused) {
        this._scheduleNext();
      }
    };
    entry.img.onerror = () => {
      if (!entry.retriedProxy) {
        entry.retriedProxy = true;
        entry.img.src = proxyUrl;
        return;
      }
      entry.status = 'error';
    };
    entry.img.src = directUrl;

    if (this.tileCache.size > 220) {
      const oldestKey = this.tileCache.keys().next().value;
      this.tileCache.delete(oldestKey);
    }
    this.tileCache.set(key, entry);
    return entry;
  }

  _stopLoop() {
    if (this._rafId !== null) {
      cancelAnimationFrame(this._rafId);
      this._rafId = null;
    }
  }

  _scheduleNext() {
    if (this._rafId !== null || !this.active || this.viewportPaused || document.hidden) return;
    this._rafId = requestAnimationFrame((t) => {
      this._rafId = null;
      this._tick(t);
    });
  }

  _tick(now) {
    if (!this.active || this.viewportPaused || document.hidden) return;

    const isInteractive = Boolean(this.anim || this.dragging);

    if (this.anim) {
      const t = clamp((now - this.anim.startTs) / this.anim.durationMs, 0, 1);
      this.zoom = this.anim.startZoom + (this.anim.endZoom - this.anim.startZoom) * easeOutCubic(t);
      this.dirty = true;
      if (t >= 1) this.anim = null;
    } else if (this.targetInfo && now - this._lastRenderTs >= 90) {
      // Gentle target beacon pulse (~11fps) when map is idle so GPU stays cool
      this.dirty = true;
    }

    if (this.dirty || isInteractive) {
      this._render(now);
      this._lastRenderTs = now;
      this.dirty = false;
    }

    this._scheduleNext();
  }

  _render(now) {
    const ctx = this.ctx;
    const w = this.width;
    const h = this.height;
    if (!w || !h) return;

    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.scale(this.dpr, this.dpr);

    const isDark = this.theme !== 'light';
    ctx.fillStyle = isDark ? '#09151e' : '#e6ecef';
    ctx.fillRect(0, 0, w, h);

    const intZ = clamp(Math.floor(this.zoom), 3, 16);
    const scale = Math.pow(2, this.zoom - intZ);
    const tilePx = TILE_SIZE * scale;

    const centerTile = latLonToTile(this.lat, this.lon, intZ);
    const halfCols = Math.ceil(w / 2 / tilePx) + 1;
    const halfRows = Math.ceil(h / 2 / tilePx) + 1;
    const startCol = Math.floor(centerTile.x) - halfCols;
    const endCol = Math.floor(centerTile.x) + halfCols;
    const startRow = Math.floor(centerTile.y) - halfRows;
    const endRow = Math.floor(centerTile.y) + halfRows;

    let anyTileLoaded = false;
    let fallbackFilterActive = false;

    for (let tx = startCol; tx <= endCol; tx++) {
      for (let ty = startRow; ty <= endRow; ty++) {
        const px = w * 0.5 + (tx - centerTile.x) * tilePx;
        const py = h * 0.5 + (ty - centerTile.y) * tilePx;
        const tile = this._getTile(intZ, tx, ty);

        if (tile && tile.status === 'loaded') {
          anyTileLoaded = true;
          if (isDark) {
            if (!tile.darkCanvas) {
              tile.darkCanvas = buildDarkTileCanvas(tile.img);
            }
            if (tile.darkCanvas) {
              if (fallbackFilterActive) {
                ctx.filter = 'none';
                fallbackFilterActive = false;
              }
              ctx.drawImage(tile.darkCanvas, px, py, tilePx + 0.6, tilePx + 0.6);
            } else {
              if (!fallbackFilterActive) {
                ctx.filter = 'invert(90%) hue-rotate(180deg) brightness(94%) contrast(88%)';
                fallbackFilterActive = true;
              }
              ctx.drawImage(tile.img, px, py, tilePx + 0.6, tilePx + 0.6);
            }
          } else {
            ctx.drawImage(tile.img, px, py, tilePx + 0.6, tilePx + 0.6);
          }
        } else {
          if (fallbackFilterActive) {
            ctx.filter = 'none';
            fallbackFilterActive = false;
          }
          ctx.strokeStyle = isDark ? 'rgba(94, 234, 212, 0.08)' : 'rgba(15, 118, 110, 0.1)';
          ctx.lineWidth = 1;
          ctx.strokeRect(px, py, tilePx, tilePx);
        }
      }
    }

    if (fallbackFilterActive) {
      ctx.filter = 'none';
    }

    // Fallback subtle grid lines if offline
    if (!anyTileLoaded) {
      ctx.strokeStyle = isDark ? 'rgba(94, 234, 212, 0.12)' : 'rgba(15, 118, 110, 0.12)';
      ctx.lineWidth = 0.8;
      ctx.beginPath();
      for (let x = 0; x < w; x += 48) {
        ctx.moveTo(x, 0);
        ctx.lineTo(x, h);
      }
      for (let y = 0; y < h; y += 48) {
        ctx.moveTo(0, y);
        ctx.lineTo(w, y);
      }
      ctx.stroke();
    }

    // Target city smog plume & marker
    if (this.targetInfo) {
      const targetTile = latLonToTile(this.targetInfo.lat, this.targetInfo.lon, intZ);
      const sx = w * 0.5 + (targetTile.x - centerTile.x) * tilePx;
      const sy = h * 0.5 + (targetTile.y - centerTile.y) * tilePx;
      const color = aqiColor(this.targetInfo.aqi);
      const pulse = (Math.sin(now / 360) + 1) * 0.5;

      const zoneR = 52 + pulse * 14;
      const grad = ctx.createRadialGradient(sx, sy, 4, sx, sy, zoneR);
      grad.addColorStop(0, `${color}55`);
      grad.addColorStop(0.6, `${color}22`);
      grad.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(sx, sy, zoneR, 0, Math.PI * 2);
      ctx.fill();

      ctx.strokeStyle = color;
      ctx.lineWidth = 2;
      ctx.globalAlpha = 0.78 - pulse * 0.45;
      ctx.beginPath();
      ctx.arc(sx, sy, 14 + pulse * 20, 0, Math.PI * 2);
      ctx.stroke();
      ctx.globalAlpha = 1;

      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(sx, sy, 7, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.arc(sx, sy, 4.4, 0, Math.PI * 2);
      ctx.fill();

      const label = `${this.targetInfo.name} · AQI ${this.targetInfo.aqi ?? '--'}`;
      ctx.font = '700 12px Inter, system-ui, sans-serif';
      const tw = ctx.measureText(label).width;
      const bx = clamp(sx + 14, 14, w - tw - 26);
      const by = clamp(sy - 14, 72, h - 42);

      ctx.fillStyle = isDark ? 'rgba(7, 19, 27, 0.88)' : 'rgba(255, 255, 255, 0.94)';
      ctx.strokeStyle = color;
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.roundRect(bx, by, tw + 18, 26, 999);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = isDark ? '#f8fafc' : '#132229';
      ctx.fillText(label, bx + 9, by + 17);
    }

    ctx.font = '500 10px Inter, system-ui, sans-serif';
    ctx.fillStyle = isDark ? 'rgba(203, 213, 225, 0.65)' : 'rgba(30, 41, 59, 0.65)';
    ctx.textAlign = 'right';
    ctx.fillText('© OpenStreetMap contributors', w - 14, h - 48);
    ctx.textAlign = 'left';

    ctx.restore();
  }
}
