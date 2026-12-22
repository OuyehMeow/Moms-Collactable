import { clamp, computeLayout, wrapDelta } from './layoutEngine.js';

const VELVET_TILE_SIZE = 256;

/**
 * Generates a subtle 256x256 organic black velvet fiber tile once offscreen.
 * Zero external image requests — fully self-contained and NAS/offline safe.
 */
function createVelvetNapDataUrl() {
  const size = VELVET_TILE_SIZE;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';

  const imgData = ctx.createImageData(size, size);
  const data = imgData.data;

  let seed = 133742;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };

  for (let y = 0; y < size; y += 1) {
    const wave = Math.sin((y / size) * Math.PI * 2) * 1.4;
    for (let x = 0; x < size; x += 1) {
      const idx = (y * size + x) * 4;
      const micro = (rand() - 0.5) * 10;
      const diagonal = Math.sin(((x + y) / size) * Math.PI * 4) * 1.2;
      const v = clamp(Math.round(13 + micro + wave + diagonal), 4, 24);
      data[idx] = v;
      data[idx + 1] = Math.max(0, v - 1);
      data[idx + 2] = v + 1;
      data[idx + 3] = 255;
    }
  }
  ctx.putImageData(imgData, 0, 0);

  ctx.lineWidth = 0.7;
  for (let i = 0; i < 650; i += 1) {
    const x = rand() * size;
    const y = rand() * size;
    const len = 1.5 + rand() * 3.5;
    const ang = -0.35 + (rand() - 0.5) * 0.6;
    const alpha = 0.025 + rand() * 0.035;
    ctx.strokeStyle =
      rand() > 0.45
        ? `rgba(210, 200, 185, ${alpha})`
        : `rgba(0, 0, 0, ${alpha * 2.4})`;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + Math.cos(ang) * len, y + Math.sin(ang) * len);
    ctx.stroke();
  }

  return canvas.toDataURL('image/png');
}

export class InfiniteTable {
  constructor({ layerEl, napEl, hintEl, edgeCues, onSelect, getPxPerMm }) {
    this.layerEl = layerEl;
    this.napEl = napEl;
    this.hintEl = hintEl;
    this.edgeCues = edgeCues;
    this.onSelect = onSelect;
    this.getPxPerMm = typeof getPxPerMm === 'function' ? getPxPerMm : null;

    this.items = [];
    this.layout = null;
    this.slots = [];

    this.viewportW = window.innerWidth;
    this.viewportH = window.innerHeight;
    this.lastBuildW = this.viewportW;
    this.lastBuildH = this.viewportH;

    this.camX = 0;
    this.camY = 0;
    this.velX = 0;
    this.velY = 0;

    this.pointerInside = false;
    this.pointerX = this.viewportW / 2;
    this.pointerY = this.viewportH / 2;
    this.hoveredSlot = null;

    this.keys = new Set();

    // Unified single-pointer drag state (touch, mouse, pen) with coalesced rAF rendering
    this.drag = {
      active: false,
      pointerId: null,
      pointerType: '',
      startX: 0,
      startY: 0,
      lastX: 0,
      lastY: 0,
      moved: false,
      pendingDx: 0,
      pendingDy: 0,
      samples: [],
    };
    this.suppressNextClick = false;
    this._suppressTimer = null;

    this.paused = false;
    this.hintDismissed = false;
    this.totalPanDist = 0;
    this.lastFrameTime = 0;
    this.rafId = null;

    this._initVelvetTexture();
    this._bindEvents();
  }

  _initVelvetTexture() {
    if (!this.napEl) return;
    const url = createVelvetNapDataUrl();
    if (url) {
      this.napEl.style.backgroundImage = `url("${url}")`;
    }
  }

  _endDrag(e, isCancel = false) {
    if (!this.drag.active) return;
    if (e && e.pointerId != null && e.pointerId !== this.drag.pointerId) return;

    const wasMoved = this.drag.moved;
    const samples = this.drag.samples;

    // Reset active drag lock immediately
    this.drag.active = false;
    this.drag.pointerId = null;
    this.drag.pointerType = '';
    this.drag.moved = false;
    this.drag.samples = [];
    this.layerEl.classList.remove('is-dragging');

    if (wasMoved) {
      this.suppressNextClick = true;
      if (this._suppressTimer) clearTimeout(this._suppressTimer);
      this._suppressTimer = setTimeout(() => {
        this.suppressNextClick = false;
        this._suppressTimer = null;
      }, 90);

      // Time-normalized release velocity from the last ~90ms window (zero if held still > 70ms)
      if (!isCancel && samples.length >= 2) {
        const now = performance.now();
        const newest = samples[samples.length - 1];
        const oldest = samples[0];
        const dtSec = (newest.t - oldest.t) / 1000;
        if (now - newest.t <= 70 && dtSec >= 0.008) {
          this.velX = this.layout?.canPanX
            ? clamp(-(newest.x - oldest.x) / dtSec, -2600, 2600)
            : 0;
          this.velY = this.layout?.canPanY
            ? clamp(-(newest.y - oldest.y) / dtSec, -2600, 2600)
            : 0;
        } else {
          this.velX = 0;
          this.velY = 0;
        }
      } else {
        this.velX = 0;
        this.velY = 0;
      }
    } else {
      this.velX = 0;
      this.velY = 0;
    }
  }

  _bindEvents() {
    this._onPointerDown = (e) => {
      if (this.paused || this.drag.active) return;
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      if (e.target && typeof e.target.closest === 'function' && e.target.closest('#gallery-header')) {
        return;
      }

      const now = performance.now();
      this.drag.active = true;
      this.drag.pointerId = e.pointerId;
      this.drag.pointerType = e.pointerType || 'mouse';
      this.drag.startX = e.clientX;
      this.drag.startY = e.clientY;
      this.drag.lastX = e.clientX;
      this.drag.lastY = e.clientY;
      this.drag.moved = false;
      this.drag.pendingDx = 0;
      this.drag.pendingDy = 0;
      this.drag.samples = [{ t: now, x: e.clientX, y: e.clientY }];

      // Cleanly catch coasting table on touch/press
      this.velX = 0;
      this.velY = 0;
    };

    this._onPointerMove = (e) => {
      if (this.drag.active && e.pointerId === this.drag.pointerId) {
        const now = performance.now();
        const dx = e.clientX - this.drag.lastX;
        const dy = e.clientY - this.drag.lastY;
        this.drag.lastX = e.clientX;
        this.drag.lastY = e.clientY;

        this.drag.pendingDx += dx;
        this.drag.pendingDy += dy;

        this.drag.samples.push({ t: now, x: e.clientX, y: e.clientY });
        while (this.drag.samples.length > 2 && now - this.drag.samples[0].t > 90) {
          this.drag.samples.shift();
        }

        if (
          !this.drag.moved &&
          Math.hypot(e.clientX - this.drag.startX, e.clientY - this.drag.startY) > 6
        ) {
          this.drag.moved = true;
          this.layerEl.classList.add('is-dragging');
        }
        return;
      }

      if (e.pointerType === 'mouse') {
        this.pointerInside = true;
        this.pointerX = e.clientX;
        this.pointerY = e.clientY;
      }
    };

    this._onPointerUp = (e) => {
      this._endDrag(e, false);
    };

    this._onPointerCancel = (e) => {
      this._endDrag(e, true);
    };

    this._onPointerLeave = () => {
      this.pointerInside = false;
    };

    this._onBlur = () => {
      this.pointerInside = false;
      this.keys.clear();
      this._endDrag(null, true);
    };

    this._onWheel = (e) => {
      if (this.paused || !this.layout) return;
      e.preventDefault();
      let dx = e.deltaX;
      let dy = e.deltaY;
      if (e.deltaMode === 1) {
        dx *= 28;
        dy *= 28;
      }
      if (this.layout.canPanX) this.camX += dx * 1.15;
      if (this.layout.canPanY) this.camY += dy * 1.15;
      this._recordPan(Math.hypot(dx, dy) * 1.15);
      this._renderPositions();
    };

    this._onKeyDown = (e) => {
      if (this.paused) return;
      if (
        ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'w', 'a', 's', 'd', 'W', 'A', 'S', 'D'].includes(
          e.key
        )
      ) {
        this.keys.add(e.key.toLowerCase());
      }
    };

    this._onKeyUp = (e) => {
      this.keys.delete(e.key.toLowerCase());
    };

    this._onResize = () => {
      this.resize();
    };

    document.addEventListener('pointerdown', this._onPointerDown, { passive: true });
    document.addEventListener('pointermove', this._onPointerMove, { passive: true });
    document.addEventListener('pointerup', this._onPointerUp, { passive: true });
    document.addEventListener('pointercancel', this._onPointerCancel, { passive: true });
    document.documentElement.addEventListener('mouseleave', this._onPointerLeave);
    window.addEventListener('blur', this._onBlur);
    window.addEventListener('wheel', this._onWheel, { passive: false });
    window.addEventListener('keydown', this._onKeyDown);
    window.addEventListener('keyup', this._onKeyUp);
    window.addEventListener('resize', this._onResize);
  }

  _recordPan(dist) {
    if (this.hintDismissed || !this.hintEl) return;
    this.totalPanDist += dist;
    if (this.totalPanDist > 90) {
      this.hintDismissed = true;
      this.hintEl.classList.add('is-dismissed');
    }
  }

  setPaused(paused) {
    this.paused = Boolean(paused);
    if (this.paused) {
      this.velX = 0;
      this.velY = 0;
      this.keys.clear();
      this._endDrag(null, true);
      this._updateEdgeCues(0, 0);
    }
  }

  setOriginHidden(itemId) {
    for (const slot of this.slots) {
      slot.el.classList.toggle('is-origin-hidden', Boolean(itemId && slot.item.id === itemId));
    }
  }

  focusItem(itemId) {
    const found = this.slots.find((s) => s.item.id === itemId);
    if (!found || !this.layout) return null;
    if (this.layout.canPanX) this.camX = found.x;
    if (this.layout.canPanY) this.camY = found.y;
    this._renderPositions();
    const body = found.el.querySelector('.specimen-body');
    return (body || found.el).getBoundingClientRect();
  }

  getItemRect(itemId) {
    const found = this.slots.find((s) => s.item.id === itemId);
    if (!found) return null;
    const body = found.el.querySelector('.specimen-body');
    return (body || found.el).getBoundingClientRect();
  }

  setItems(items) {
    this.items = Array.isArray(items) ? items : [];
    this.camX = 0;
    this.camY = 0;
    this.velX = 0;
    this.velY = 0;
    this._rebuild();
  }

  resize() {
    this.viewportW = window.innerWidth;
    this.viewportH = window.innerHeight;
    // Avoid destroying and rebuilding 185 DOM nodes when mobile URL bars collapse/expand slightly
    const dw = Math.abs(this.viewportW - this.lastBuildW);
    const dh = Math.abs(this.viewportH - this.lastBuildH);
    if (dw > 12 || dh > 120) {
      this._rebuild();
    } else {
      this._renderPositions();
    }
  }

  refreshScale() {
    this._rebuild();
  }

  _rebuild() {
    this.lastBuildW = this.viewportW;
    this.lastBuildH = this.viewportH;
    const overridePxPerMm = this.getPxPerMm ? this.getPxPerMm() : null;
    this.layout = computeLayout(this.items, this.viewportW, this.viewportH, {
      pxPerMm: overridePxPerMm,
    });
    this.layerEl.innerHTML = '';
    this.slots = [];
    this.hoveredSlot = null;

    if (!this.layout.canPanX) this.camX = 0;
    if (!this.layout.canPanY) this.camY = 0;

    const frag = document.createDocumentFragment();
    for (const entry of this.layout.positions) {
      const { item, widthPx, heightPx, x, y } = entry;
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'specimen-slot';
      if (item.isNonPostal) {
        btn.classList.add('specimen-slot--nonpostal');
      }
      btn.dataset.id = item.id;
      btn.dataset.catalogNo = item.catalogNo;
      btn.dataset.category = item.category;
      btn.dataset.widthMm = String(entry.widthMm);
      btn.dataset.heightMm = String(entry.heightMm);
      btn.style.width = `${widthPx.toFixed(1)}px`;
      btn.style.height = `${heightPx.toFixed(1)}px`;
      btn.setAttribute('aria-label', `${item.title} (${item.year})`);

      const body = document.createElement('div');
      body.className = 'specimen-body';

      const img = document.createElement('img');
      img.className = 'specimen-img';
      img.src = item.thumbUrl || item.imageUrl || '';
      img.alt = item.title;
      img.draggable = false;
      const nearCenter =
        Math.abs(x - this.camX) < this.viewportW * 0.9 &&
        Math.abs(y - this.camY) < this.viewportH * 0.9;
      img.loading = nearCenter ? 'eager' : 'lazy';
      img.decoding = 'async';

      const tag = document.createElement('span');
      tag.className = 'specimen-hover-tag';
      tag.textContent = item.isNonPostal ? `[非邮政] ${item.title}` : item.title;

      body.appendChild(img);
      body.appendChild(tag);
      btn.appendChild(body);

      const slotObj = {
        item,
        el: btn,
        imgEl: img,
        hiResRequested: false,
        x,
        y,
        widthPx,
        heightPx,
        isVisible: null,
      };

      btn.addEventListener('pointerenter', (e) => {
        if (e.pointerType === 'mouse') {
          this.hoveredSlot = slotObj;
        }
      });
      btn.addEventListener('pointerleave', () => {
        if (this.hoveredSlot === slotObj) this.hoveredSlot = null;
      });
      btn.addEventListener('click', (e) => {
        if (this.suppressNextClick) {
          this.suppressNextClick = false;
          e.preventDefault();
          e.stopPropagation();
          return;
        }
        e.stopPropagation();
        if (typeof this.onSelect === 'function') {
          this.onSelect(item, body.getBoundingClientRect());
        }
      });

      frag.appendChild(btn);
      this.slots.push(slotObj);
    }

    this.layerEl.appendChild(frag);
    this._renderPositions();
  }

  _computeEdgeTargetVelocity() {
    if (!this.layout || this.paused || this.drag.active) {
      return { tx: 0, ty: 0, nx: 0, ny: 0 };
    }

    let nx = 0;
    let ny = 0;

    if (this.keys.has('arrowleft') || this.keys.has('a')) nx -= 0.85;
    if (this.keys.has('arrowright') || this.keys.has('d')) nx += 0.85;
    if (this.keys.has('arrowup') || this.keys.has('w')) ny -= 0.85;
    if (this.keys.has('arrowdown') || this.keys.has('s')) ny += 0.85;

    if (this.pointerInside && nx === 0 && ny === 0) {
      const zoneX = clamp(this.viewportW * 0.14, 72, 148);
      const zoneY = clamp(this.viewportH * 0.14, 72, 148);

      if (this.layout.canPanX) {
        if (this.pointerX < zoneX) {
          const t = clamp(1 - this.pointerX / zoneX, 0, 1);
          nx = -Math.pow(t, 1.35);
        } else if (this.pointerX > this.viewportW - zoneX) {
          const t = clamp(1 - (this.viewportW - this.pointerX) / zoneX, 0, 1);
          nx = Math.pow(t, 1.35);
        }
      }

      if (this.layout.canPanY) {
        if (this.pointerY < zoneY) {
          const t = clamp(1 - this.pointerY / zoneY, 0, 1);
          ny = -Math.pow(t, 1.35);
        } else if (this.pointerY > this.viewportH - zoneY) {
          const t = clamp(1 - (this.viewportH - this.pointerY) / zoneY, 0, 1);
          ny = Math.pow(t, 1.35);
        }
      }

      // Gentle precision dampening only near the inner edge zone when hovering an item
      if (this.hoveredSlot && Math.max(Math.abs(nx), Math.abs(ny)) < 0.35) {
        nx *= 0.85;
        ny *= 0.85;
      }
    }

    if (!this.layout.canPanX) nx = 0;
    if (!this.layout.canPanY) ny = 0;

    // Adaptive max speed scaled smoothly to tabletop dimensions
    const span = Math.max(this.layout.periodX || 0, this.layout.periodY || 0);
    const maxSpeed = clamp(span * 0.32, 900, 1850);
    return { tx: nx * maxSpeed, ty: ny * maxSpeed, nx, ny };
  }

  _updateEdgeCues(nx, ny) {
    if (!this.edgeCues) return;
    if (this.edgeCues.left) {
      this.edgeCues.left.style.opacity = nx < -0.04 ? String(clamp(-nx * 1.15, 0, 0.95)) : '0';
    }
    if (this.edgeCues.right) {
      this.edgeCues.right.style.opacity = nx > 0.04 ? String(clamp(nx * 1.15, 0, 0.95)) : '0';
    }
    if (this.edgeCues.top) {
      this.edgeCues.top.style.opacity = ny < -0.04 ? String(clamp(-ny * 1.15, 0, 0.95)) : '0';
    }
    if (this.edgeCues.bottom) {
      this.edgeCues.bottom.style.opacity = ny > 0.04 ? String(clamp(ny * 1.15, 0, 0.95)) : '0';
    }
  }

  _renderPositions() {
    if (!this.layout) return;
    const cx = this.viewportW / 2;
    const cy = this.viewportH / 2;
    const { periodX, periodY, canPanX, canPanY, mode, pxPerMm } = this.layout;
    const cullBuffer = 180;

    if (canPanX && periodX > 0) {
      this.camX = wrapDelta(this.camX, 0, periodX);
    }
    if (canPanY && periodY > 0) {
      this.camY = wrapDelta(this.camY, 0, periodY);
    }

    // GPU-composited modulo translate3d replaces full-viewport background-position repaints
    if (this.napEl) {
      const tile = VELVET_TILE_SIZE;
      const napX = (((-this.camX * 0.45) % tile) + tile) % tile - tile;
      const napY = (((-this.camY * 0.45) % tile) + tile) % tile - tile;
      this.napEl.style.transform = `translate3d(${napX.toFixed(1)}px, ${napY.toFixed(1)}px, 0)`;
    }

    let visibleCount = 0;
    for (const slot of this.slots) {
      const dx = canPanX ? wrapDelta(slot.x, this.camX, periodX) : slot.x - this.camX;
      const dy = canPanY ? wrapDelta(slot.y, this.camY, periodY) : slot.y - this.camY;
      const left = cx + dx - slot.widthPx / 2;
      const top = cy + dy - slot.heightPx / 2;

      const inView =
        left + slot.widthPx >= -cullBuffer &&
        left <= this.viewportW + cullBuffer &&
        top + slot.heightPx >= -cullBuffer &&
        top <= this.viewportH + cullBuffer;

      if (inView) {
        if (slot.isVisible !== true) {
          slot.el.style.visibility = 'visible';
          slot.isVisible = true;
        }
        slot.el.style.transform = `translate3d(${left.toFixed(1)}px, ${top.toFixed(1)}px, 0)`;

        // Progressively swap large visible 1:1 specimens from 520px thumb to crisp full-res WebP
        if (
          !slot.hiResRequested &&
          Math.max(slot.widthPx, slot.heightPx) > 460 &&
          slot.item.imageUrl &&
          slot.item.imageUrl !== slot.item.thumbUrl
        ) {
          slot.hiResRequested = true;
          const fullUrl = slot.item.imageUrl;
          const hiRes = new Image();
          hiRes.onload = () => {
            if (slot.imgEl) slot.imgEl.src = fullUrl;
          };
          hiRes.src = fullUrl;
        }

        visibleCount += 1;
      } else if (slot.isVisible !== false) {
        slot.el.style.visibility = 'hidden';
        slot.isVisible = false;
      }
    }

    this.layerEl.dataset.camX = this.camX.toFixed(1);
    this.layerEl.dataset.camY = this.camY.toFixed(1);
    this.layerEl.dataset.canPanX = String(canPanX);
    this.layerEl.dataset.canPanY = String(canPanY);
    this.layerEl.dataset.layoutMode = mode;
    this.layerEl.dataset.pxPerMm = pxPerMm.toFixed(4);
    this.layerEl.dataset.visibleCount = String(visibleCount);
  }

  start() {
    if (this.rafId !== null) return;
    this.lastFrameTime = performance.now();

    const tick = (now) => {
      const dt = Math.min(0.05, Math.max(0.001, (now - this.lastFrameTime) / 1000));
      this.lastFrameTime = now;

      if (!this.paused && this.layout) {
        if (this.drag.active) {
          // Strict 1:1 drag displacement — NEVER integrate velocity while pointer is down
          const dx = this.drag.pendingDx;
          const dy = this.drag.pendingDy;
          this.drag.pendingDx = 0;
          this.drag.pendingDy = 0;

          if (dx !== 0 || dy !== 0) {
            if (this.layout.canPanX) this.camX -= dx;
            if (this.layout.canPanY) this.camY -= dy;
            this._recordPan(Math.hypot(dx, dy));
            this._renderPositions();
          }
          this._updateEdgeCues(0, 0);
        } else {
          const { tx, ty, nx, ny } = this._computeEdgeTargetVelocity();
          if (Math.abs(tx) > 0.1 || Math.abs(ty) > 0.1) {
            const blend = 1 - Math.exp(-9.0 * dt);
            this.velX += (tx - this.velX) * blend;
            this.velY += (ty - this.velY) * blend;
          } else {
            // Smooth exponential coasting decay after drag release or leaving edge zone
            const decay = Math.exp(-4.8 * dt);
            this.velX *= decay;
            this.velY *= decay;
          }

          if (Math.abs(this.velX) > 0.4 || Math.abs(this.velY) > 0.4) {
            const stepX = this.velX * dt;
            const stepY = this.velY * dt;
            if (this.layout.canPanX) this.camX += stepX;
            if (this.layout.canPanY) this.camY += stepY;
            this._recordPan(Math.hypot(stepX, stepY));
            this._renderPositions();
          } else {
            this.velX = 0;
            this.velY = 0;
          }
          this._updateEdgeCues(nx, ny);
        }
      }

      this.rafId = requestAnimationFrame(tick);
    };

    this.rafId = requestAnimationFrame(tick);
  }

  destroy() {
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    if (this._suppressTimer) {
      clearTimeout(this._suppressTimer);
      this._suppressTimer = null;
    }
    document.removeEventListener('pointerdown', this._onPointerDown);
    document.removeEventListener('pointermove', this._onPointerMove);
    document.removeEventListener('pointerup', this._onPointerUp);
    document.removeEventListener('pointercancel', this._onPointerCancel);
    document.documentElement.removeEventListener('mouseleave', this._onPointerLeave);
    window.removeEventListener('blur', this._onBlur);
    window.removeEventListener('wheel', this._onWheel);
    window.removeEventListener('keydown', this._onKeyDown);
    window.removeEventListener('keyup', this._onKeyUp);
    window.removeEventListener('resize', this._onResize);
  }
}
