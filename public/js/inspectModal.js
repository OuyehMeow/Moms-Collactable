import { clamp } from './layoutEngine.js';

function formatDimensions(item) {
  const dim = item.dimensionsMm || {};
  const thick = Number(dim.thickness) > 0 ? ` · 厚\u00A0${dim.thickness}\u00A0mm` : '';
  if (typeof dim.diameter === 'number' && dim.diameter > 0) {
    return `直径\u00A0${dim.diameter}\u00A0mm${thick}`;
  }
  if (Number(dim.width) > 0 && Number(dim.height) > 0) {
    return `${Number(dim.width).toFixed(1)}\u00A0×\u00A0${Number(dim.height).toFixed(1)}\u00A0mm${thick}`;
  }
  return '实物尺寸待测';
}

function isMeaningful(val) {
  if (!val) return false;
  const s = String(val).trim();
  return Boolean(s && s !== '无' && s !== '—' && s !== '无邮戳' && s !== '无收件地址');
}

export class InspectModal {
  constructor({ viewportEl, table, getDesktopPxPerMm, onStateChange }) {
    this.viewportEl = viewportEl;
    this.table = table;
    this.getDesktopPxPerMm = typeof getDesktopPxPerMm === 'function' ? getDesktopPxPerMm : null;
    this.onStateChange = onStateChange;

    this.modalEl = document.getElementById('inspect-modal');
    this.scrimEl = document.getElementById('inspect-scrim');
    this.closeBtn = document.getElementById('inspect-close-btn');
    this.prevBtn = document.getElementById('inspect-prev-btn');
    this.nextBtn = document.getElementById('inspect-next-btn');

    this.stageEl = document.getElementById('inspect-3d-stage');
    this.objectEl = document.getElementById('inspect-3d-object');
    this.rimStackEl = document.getElementById('inspect-rim-stack');
    this.backFaceEl = document.getElementById('inspect-back-face');
    this.frontImgEl = document.getElementById('inspect-front-img');
    this.specularEl = document.getElementById('inspect-specular');
    this.shadowEl = document.getElementById('inspect-shadow');
    this.captionEl = document.getElementById('inspect-caption');

    // Placard fields
    this.placardEl = document.getElementById('museum-placard');
    this.catalogEl = document.getElementById('placard-catalog');
    this.categoryEl = document.getElementById('placard-category');
    this.nonPostalBadgeEl = document.getElementById('placard-nonpostal');
    this.titleEl = document.getElementById('placard-title');
    this.subtitleEl = document.getElementById('placard-subtitle');
    this.yearEl = document.getElementById('placard-year');
    this.originEl = document.getElementById('placard-origin');
    this.denominationEl = document.getElementById('placard-denomination');
    this.materialEl = document.getElementById('placard-material');
    this.dimensionsEl = document.getElementById('placard-dimensions');
    this.conditionEl = document.getElementById('placard-condition');
    this.descriptionEl = document.getElementById('placard-description');
    this.detailsEl = document.getElementById('placard-details');
    this.confidenceEl = document.getElementById('placard-confidence');
    this.provenanceEl = document.getElementById('placard-provenance');

    this.allItems = [];
    this.items = [];
    this.currentItem = null;
    this.isOpen = false;

    // 3D micro-rotation state
    this.rotX = 0;
    this.rotY = 0;
    this.targetRotX = 0;
    this.targetRotY = 0;

    // Wheel zoom & pan state
    this.zoom = 1;
    this.targetZoom = 1;
    this.panX = 0;
    this.panY = 0;
    this.targetPanX = 0;
    this.targetPanY = 0;
    this.baseWidth = 0;
    this.baseHeight = 0;
    this.isTrueScale = false;

    // Left-button 3D rotate tracking
    this.isPressing = false;
    this.pointerId = null;
    this.pressStartX = 0;
    this.pressStartY = 0;
    this.pressStartTime = 0;
    this.hasDragged = false;
    this.orbitPhase = 0;

    // Right-button pan tracking (useful when zoomed in or viewing oversized 1:1 sheets)
    this.isPanning = false;
    this.panPointerId = null;
    this.panLastX = 0;
    this.panLastY = 0;

    this.rafId = null;
    this.lastFrameTime = 0;
    this.closeTimer = null;

    this._bindEvents();
  }

  setAllItems(allItems) {
    this.allItems = Array.isArray(allItems) ? allItems : [];
  }

  setItems(items) {
    this.items = Array.isArray(items) ? items : [];
  }

  _isOverPlacard(target) {
    return Boolean(
      target && typeof target.closest === 'function' && target.closest('#museum-placard')
    );
  }

  _getPanBounds(zoomVal = this.targetZoom) {
    const stageRect = this.stageEl.getBoundingClientRect();
    const sw = stageRect.width || window.innerWidth * 0.6;
    const sh = stageRect.height || window.innerHeight * 0.8;
    const effW = this.baseWidth * zoomVal;
    const effH = this.baseHeight * zoomVal;
    const maxPanX = Math.max(0, (effW - sw * 0.35) / 2);
    const maxPanY = Math.max(0, (effH - sh * 0.35) / 2);
    return { maxPanX, maxPanY };
  }

  _updateCaption() {
    if (!this.captionEl) return;
    const zoomPct = Math.round(this.targetZoom * 100);
    if (this.isPressing) {
      this.captionEl.textContent = '正在转动受光观赏 · 松开后缓缓归位';
      return;
    }
    if (this.isPanning) {
      this.captionEl.textContent = '正在平移检视细节 · 按下滚轮复原大小';
      return;
    }
    const baseLabel = this.isTrueScale ? '1:1 实物尺寸' : '适配屏显';
    if (Math.abs(this.targetZoom - 1) > 0.015) {
      this.captionEl.textContent = `${baseLabel} · 当前 ${zoomPct}% · 按下滚轮复原`;
    } else if (this.isTrueScale) {
      this.captionEl.textContent = '1:1 实物尺寸 · 滚轮缩放 · 按下滚轮复原 · 按住左键微微转动';
    } else {
      this.captionEl.textContent = '滚轮缩放 · 按下滚轮复原 · 按住左键微微转动';
    }
  }

  resetView() {
    this.targetZoom = 1;
    this.targetPanX = 0;
    this.targetPanY = 0;
    this.targetRotX = 0;
    this.targetRotY = 0;
    this._updateCaption();
  }

  refreshScale() {
    if (!this.isOpen || !this.currentItem) return;
    this._sizeObjectForStage(this.currentItem);
    this._applyTransform();
    this._updateCaption();
  }

  _bindEvents() {
    this.closeBtn.addEventListener('click', () => this.close());
    this.scrimEl.addEventListener('click', () => this.close());
    this.prevBtn.addEventListener('click', () => this.step(-1));
    this.nextBtn.addEventListener('click', () => this.step(1));

    this._onKeyDown = (e) => {
      if (!this.isOpen) return;
      if (e.key === 'Escape') {
        e.preventDefault();
        this.close();
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        this.step(-1);
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        this.step(1);
      } else if (e.key === '0') {
        e.preventDefault();
        this.resetView();
      }
    };
    window.addEventListener('keydown', this._onKeyDown);

    // Wheel zoom (cursor-anchored) — ignores events over #museum-placard so placard still scrolls
    this._onWheel = (e) => {
      if (!this.isOpen || this._isOverPlacard(e.target)) return;
      e.preventDefault();

      const dy = e.deltaMode === 1 ? e.deltaY * 28 : e.deltaY;
      const factor = Math.exp(-dy * 0.0014);
      const prevZoom = this.targetZoom;
      const nextZoom = clamp(prevZoom * factor, 0.2, 6.0);
      if (Math.abs(nextZoom - prevZoom) < 1e-4) return;

      const stageRect = this.stageEl.getBoundingClientRect();
      const ox = e.clientX - (stageRect.left + stageRect.width / 2);
      const oy = e.clientY - (stageRect.top + stageRect.height / 2);
      const lx = (ox - this.targetPanX) / prevZoom;
      const ly = (oy - this.targetPanY) / prevZoom;

      let nextPanX = ox - lx * nextZoom;
      let nextPanY = oy - ly * nextZoom;

      const isOversized =
        this.baseWidth > stageRect.width * 0.98 || this.baseHeight > stageRect.height * 0.98;
      if (nextZoom <= 1.0 && !isOversized) {
        const pull = clamp(nextZoom, 0, 1);
        nextPanX *= pull * 0.35;
        nextPanY *= pull * 0.35;
      } else {
        const { maxPanX, maxPanY } = this._getPanBounds(nextZoom);
        nextPanX = clamp(nextPanX, -maxPanX, maxPanX);
        nextPanY = clamp(nextPanY, -maxPanY, maxPanY);
      }

      this.targetZoom = nextZoom;
      this.targetPanX = nextPanX;
      this.targetPanY = nextPanY;
      this._updateCaption();
    };
    this.modalEl.addEventListener('wheel', this._onWheel, { passive: false });

    // Middle-click (wheel button press) resets zoom, pan, and rotation cleanly back to original size
    const handleMiddleReset = (e) => {
      if (!this.isOpen || e.button !== 1 || this._isOverPlacard(e.target)) return;
      e.preventDefault();
      e.stopPropagation();
      this.resetView();
    };
    this.modalEl.addEventListener('mousedown', handleMiddleReset);
    this.modalEl.addEventListener('auxclick', handleMiddleReset);

    // Prevent browser context menu on stage when right-dragging to pan
    this.modalEl.addEventListener('contextmenu', (e) => {
      if (this.isOpen && !this._isOverPlacard(e.target)) {
        e.preventDefault();
      }
    });

    // Right-button drag pans zoomed or oversized 1:1 specimens
    this.modalEl.addEventListener('pointerdown', (e) => {
      if (!this.isOpen || e.button !== 2 || this._isOverPlacard(e.target)) return;
      e.preventDefault();
      this.isPanning = true;
      this.panPointerId = e.pointerId;
      this.panLastX = e.clientX;
      this.panLastY = e.clientY;
      this.objectEl.classList.add('is-rotating');
      this._updateCaption();
      try {
        this.modalEl.setPointerCapture(e.pointerId);
      } catch {}
    });

    this.modalEl.addEventListener('pointermove', (e) => {
      if (!this.isPanning || e.pointerId !== this.panPointerId) return;
      const dx = e.clientX - this.panLastX;
      const dy = e.clientY - this.panLastY;
      this.panLastX = e.clientX;
      this.panLastY = e.clientY;
      const { maxPanX, maxPanY } = this._getPanBounds(this.targetZoom);
      const padX = Math.max(maxPanX, 240);
      const padY = Math.max(maxPanY, 240);
      this.targetPanX = clamp(this.targetPanX + dx, -padX, padX);
      this.targetPanY = clamp(this.targetPanY + dy, -padY, padY);
    });

    const endRightPan = (e) => {
      if (!this.isPanning) return;
      if (e && e.pointerId != null && e.pointerId !== this.panPointerId) return;
      this.isPanning = false;
      try {
        if (this.panPointerId != null) {
          this.modalEl.releasePointerCapture(this.panPointerId);
        }
      } catch {}
      this.panPointerId = null;
      this.objectEl.classList.remove('is-rotating');
      this._updateCaption();
    };
    this.modalEl.addEventListener('pointerup', endRightPan);
    this.modalEl.addEventListener('pointercancel', endRightPan);
    window.addEventListener('pointerup', endRightPan);

    // Left-button press & drag for subtle 3D light-angle rotation
    this.objectEl.addEventListener('pointerdown', (e) => {
      if (e.button !== 0 || !this.isOpen) return;
      e.preventDefault();
      this.isPressing = true;
      this.pointerId = e.pointerId;
      this.pressStartX = e.clientX;
      this.pressStartY = e.clientY;
      this.pressStartTime = performance.now();
      this.hasDragged = false;
      this.objectEl.classList.add('is-rotating');
      this._updateCaption();
      try {
        this.objectEl.setPointerCapture(e.pointerId);
      } catch {}
    });

    this.objectEl.addEventListener('pointermove', (e) => {
      if (!this.isPressing || e.pointerId !== this.pointerId) return;
      const dx = e.clientX - this.pressStartX;
      const dy = e.clientY - this.pressStartY;
      if (Math.hypot(dx, dy) > 6) {
        this.hasDragged = true;
      }
      if (this.hasDragged) {
        this.targetRotY = clamp(dx * 0.24, -32, 32);
        this.targetRotX = clamp(-dy * 0.19, -24, 24);
      }
    });

    const endPress = (e) => {
      if (!this.isPressing) return;
      if (e && e.pointerId != null && this.pointerId != null && e.pointerId !== this.pointerId) {
        return;
      }
      this.isPressing = false;
      try {
        if (this.pointerId != null) {
          this.objectEl.releasePointerCapture(this.pointerId);
        }
      } catch {}
      this.pointerId = null;
      this.hasDragged = false;
      this.targetRotX = 0;
      this.targetRotY = 0;
      this.objectEl.classList.remove('is-rotating');
      this._updateCaption();
    };

    this.objectEl.addEventListener('pointerup', endPress);
    this.objectEl.addEventListener('pointercancel', endPress);
    window.addEventListener('pointerup', endPress);
  }

  _sizeObjectForStage(item) {
    const dim = item.dimensionsMm || {};
    const wMm =
      typeof dim.diameter === 'number' && dim.diameter > 0
        ? dim.diameter
        : Number(dim.width) > 0
          ? Number(dim.width)
          : 30;
    const hMm =
      typeof dim.diameter === 'number' && dim.diameter > 0
        ? dim.diameter
        : Number(dim.height) > 0
          ? Number(dim.height)
          : 30;

    const desktopPxPerMm = this.getDesktopPxPerMm ? this.getDesktopPxPerMm() : null;
    const stageRect = this.stageEl.getBoundingClientRect();

    let width;
    let height;
    if (Number.isFinite(desktopPxPerMm) && desktopPxPerMm > 0) {
      // Exact 1:1 physical real-world size on desktop displays
      this.isTrueScale = true;
      width = wMm * desktopPxPerMm;
      height = hMm * desktopPxPerMm;
    } else {
      // Responsive stage fit on mobile/narrow viewports
      this.isTrueScale = false;
      const aspect = wMm / hMm;
      const maxW = Math.max(240, Math.min(540, (stageRect.width || 480) * 0.94));
      const maxH = Math.max(220, Math.min(460, (stageRect.height || 440) * 0.90));
      if (aspect >= 1) {
        width = maxW;
        height = width / aspect;
        if (height > maxH) {
          height = maxH;
          width = height * aspect;
        }
      } else {
        height = maxH;
        width = height * aspect;
        if (width > maxW) {
          width = maxW;
          height = width / aspect;
        }
      }
    }

    this.baseWidth = width;
    this.baseHeight = height;
    this.objectEl.style.width = `${Math.round(width)}px`;
    this.objectEl.style.height = `${Math.round(height)}px`;
    this.objectEl.dataset.trueScale = String(this.isTrueScale);

    // Hide detached floor shadow when an oversized 1:1 sheet exceeds stage bounds
    const isOversized =
      stageRect.height > 0 && height > stageRect.height * 0.92;
    this.shadowEl.style.opacity = isOversized ? '0' : '1';
  }

  _loadFrontImageProgressively(item) {
    const fastUrl = item.thumbUrl || item.imageUrl || '';
    const fullUrl = item.imageUrl || fastUrl;
    this.frontImgEl.src = fastUrl;
    this.frontImgEl.alt = item.title || '';

    if (fullUrl && fullUrl !== fastUrl) {
      const targetId = item.id;
      const hiRes = new Image();
      hiRes.onload = () => {
        if (this.isOpen && this.currentItem?.id === targetId) {
          this.frontImgEl.src = fullUrl;
          this.specularEl.style.maskImage = `url("${fullUrl}")`;
          this.specularEl.style.webkitMaskImage = `url("${fullUrl}")`;
        }
      };
      hiRes.src = fullUrl;
    }
  }

  _buildRimStack(item) {
    this.rimStackEl.innerHTML = '';
    this.backFaceEl.className = 'inspect-back-face';
    this.backFaceEl.style.backgroundImage = '';
    this.backFaceEl.style.backgroundColor = '';
    this.backFaceEl.style.maskImage = '';
    this.backFaceEl.style.webkitMaskImage = '';
    this.backFaceEl.style.borderRadius = '';

    const imgUrl = item.thumbUrl || item.imageUrl || '';
    const isCoin = item.category === 'coin';
    const isCash = item.shape === 'cash-coin';
    const tone = item.tone || (isCoin ? 'silver' : 'paper');
    const thicknessMm = Number(item.dimensionsMm?.thickness) || (isCoin ? 2.0 : 0.14);

    if (isCoin) {
      const depthTotal = clamp(thicknessMm * 3.4, 5.5, 12.5);
      const count = 8;
      for (let i = 1; i <= count; i += 1) {
        const z = -((i / count) * depthTotal);
        const slice = document.createElement('div');
        slice.className = `rim-slice rim-slice--coin rim-slice--tone-${tone}`;
        slice.style.transform = `translateZ(${z.toFixed(2)}px)`;
        if (isCash && imgUrl) {
          slice.style.maskImage = `url("${imgUrl}")`;
          slice.style.webkitMaskImage = `url("${imgUrl}")`;
          slice.style.maskSize = '100% 100%';
          slice.style.webkitMaskSize = '100% 100%';
          slice.style.borderRadius = '0';
        }
        this.rimStackEl.appendChild(slice);
      }

      if (item.backImageUrl) {
        this.backFaceEl.style.backgroundImage = `url("${item.backImageUrl}")`;
        this.backFaceEl.style.backgroundSize = 'contain';
        this.backFaceEl.style.backgroundPosition = 'center';
        this.backFaceEl.style.backgroundRepeat = 'no-repeat';
      } else {
        this.backFaceEl.classList.add('inspect-back-face--coin');
        if (isCash && imgUrl) {
          this.backFaceEl.style.maskImage = `url("${imgUrl}")`;
          this.backFaceEl.style.webkitMaskImage = `url("${imgUrl}")`;
          this.backFaceEl.style.maskSize = '100% 100%';
          this.backFaceEl.style.webkitMaskSize = '100% 100%';
          this.backFaceEl.style.borderRadius = '0';
        }
      }
      this.backFaceEl.style.transform = `translateZ(-${(depthTotal + 0.5).toFixed(2)}px) rotateY(180deg)`;
    } else {
      const layerCount = item.category === 'cover' ? 4 : 3;
      const stepZ = item.category === 'cover' ? 1.25 : 1.05;
      for (let i = 1; i <= layerCount; i += 1) {
        const z = -i * stepZ;
        const slice = document.createElement('div');
        slice.className = 'rim-slice rim-slice--paper';
        slice.style.transform = `translateZ(${z.toFixed(2)}px)`;
        if (imgUrl) {
          slice.style.maskImage = `url("${imgUrl}")`;
          slice.style.webkitMaskImage = `url("${imgUrl}")`;
        }
        this.rimStackEl.appendChild(slice);
      }
      this.backFaceEl.style.transform = `translateZ(-${(layerCount * stepZ + 0.6).toFixed(2)}px) rotateY(180deg)`;
      this.backFaceEl.style.backgroundColor = '#dfd5be';
      if (imgUrl) {
        this.backFaceEl.style.maskImage = `url("${imgUrl}")`;
        this.backFaceEl.style.webkitMaskImage = `url("${imgUrl}")`;
        this.backFaceEl.style.maskSize = '100% 100%';
        this.backFaceEl.style.webkitMaskSize = '100% 100%';
      }
    }

    if (imgUrl) {
      this.specularEl.style.maskImage = `url("${imgUrl}")`;
      this.specularEl.style.webkitMaskImage = `url("${imgUrl}")`;
    } else {
      this.specularEl.style.maskImage = '';
      this.specularEl.style.webkitMaskImage = '';
    }
  }

  _buildRichDetails(item) {
    if (!this.detailsEl) return;
    this.detailsEl.innerHTML = '';

    if (item.multiViewGroup && Array.isArray(item.multiViewGroup.members) && item.multiViewGroup.members.length > 1) {
      const sec = document.createElement('div');
      sec.className = 'placard-section';
      const label = document.createElement('h3');
      label.className = 'placard-section-label';
      label.textContent = `同实物多视角（${item.multiViewGroup.groupId}）`;
      sec.appendChild(label);

      const row = document.createElement('div');
      row.className = 'placard-chip-row';
      for (const member of item.multiViewGroup.members) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'placard-chip';
        if (member.id === item.id) btn.classList.add('is-active');
        btn.textContent = member.label;
        btn.title = member.title;
        btn.addEventListener('click', () => this.jumpToItemId(member.id));
        row.appendChild(btn);
      }
      sec.appendChild(row);
      this.detailsEl.appendChild(sec);
    }

    if (isMeaningful(item.postmarkInfo) || isMeaningful(item.addressee)) {
      const sec = document.createElement('div');
      sec.className = 'placard-section';
      const label = document.createElement('h3');
      label.className = 'placard-section-label';
      label.textContent = '邮戳与收件信息';
      sec.appendChild(label);
      if (isMeaningful(item.postmarkInfo)) {
        const p = document.createElement('p');
        p.className = 'placard-detail-text';
        p.textContent = item.postmarkInfo;
        sec.appendChild(p);
      }
      if (isMeaningful(item.addressee)) {
        const p = document.createElement('p');
        p.className = 'placard-detail-text placard-detail-muted';
        p.textContent = `收件：${item.addressee}`;
        sec.appendChild(p);
      }
      this.detailsEl.appendChild(sec);
    }

    if (isMeaningful(item.cachetDetails)) {
      const sec = document.createElement('div');
      sec.className = 'placard-section';
      const label = document.createElement('h3');
      label.className = 'placard-section-label';
      label.textContent = '封图与边纸铭文';
      const p = document.createElement('p');
      p.className = 'placard-detail-text';
      p.textContent = item.cachetDetails;
      sec.appendChild(label);
      sec.appendChild(p);
      this.detailsEl.appendChild(sec);
    }

    if (Array.isArray(item.stampsContained) && item.stampsContained.length > 0) {
      const sec = document.createElement('div');
      sec.className = 'placard-section';
      const label = document.createElement('h3');
      label.className = 'placard-section-label';
      label.textContent = `所含邮票 / 贴花（${item.stampsContained.length} 种）`;
      sec.appendChild(label);

      const ul = document.createElement('ul');
      ul.className = 'placard-stamp-list';
      for (const st of item.stampsContained.slice(0, 12)) {
        const li = document.createElement('li');
        const qty = Number(st.quantity_in_item) > 1 ? ` ×${st.quantity_in_item}` : '';
        const meta = [st.denomination, st.catalog_ref].filter(Boolean).join(' · ');
        li.textContent = `${st.stamp_name || st.stamp_key}${qty}${meta ? `（${meta}）` : ''}`;
        ul.appendChild(li);
      }
      if (item.stampsContained.length > 12) {
        const li = document.createElement('li');
        li.className = 'placard-detail-muted';
        li.textContent = `……另有 ${item.stampsContained.length - 12} 种`;
        ul.appendChild(li);
      }
      sec.appendChild(ul);
      this.detailsEl.appendChild(sec);
    }

    if (Array.isArray(item.relatedStampItems) && item.relatedStampItems.length > 0) {
      const sec = document.createElement('div');
      sec.className = 'placard-section';
      const label = document.createElement('h3');
      label.className = 'placard-section-label';
      label.textContent = '同票关联藏品';
      sec.appendChild(label);

      const row = document.createElement('div');
      row.className = 'placard-chip-row';
      for (const rel of item.relatedStampItems.slice(0, 6)) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'placard-chip placard-chip--link';
        btn.textContent = rel.catalogNo || rel.id;
        btn.title = rel.title || rel.id;
        btn.addEventListener('click', () => this.jumpToItemId(rel.id));
        row.appendChild(btn);
      }
      sec.appendChild(row);
      this.detailsEl.appendChild(sec);
    }

    this.detailsEl.hidden = this.detailsEl.children.length === 0;
  }

  _populatePlacard(item) {
    this.catalogEl.textContent = item.catalogNo || '—';
    this.categoryEl.textContent =
      item.subcategory || (item.category === 'coin' ? '钱币藏品' : item.category === 'cover' ? '封片邮折' : '邮票藏品');
    if (this.nonPostalBadgeEl) {
      this.nonPostalBadgeEl.hidden = !item.isNonPostal;
    }
    this.titleEl.textContent = item.title || '未命名藏品';
    this.subtitleEl.textContent = item.subtitle || '';
    this.subtitleEl.hidden = !item.subtitle;
    this.yearEl.textContent = item.year || '—';
    this.originEl.textContent = item.origin || '—';
    const denomParts = [item.denomination, item.catalogRef].filter((v) => v && v !== '—');
    this.denominationEl.textContent = denomParts.length > 0 ? denomParts.join(' · ') : '—';
    this.materialEl.textContent = item.material || '—';
    this.dimensionsEl.textContent = formatDimensions(item);
    this.conditionEl.textContent = item.condition || '—';
    this.descriptionEl.textContent = item.description || '';
    this.provenanceEl.textContent = item.provenance ? `来源 · ${item.provenance}` : '';

    if (this.confidenceEl) {
      this.confidenceEl.textContent = item.confidenceNotes ? `编目注：${item.confidenceNotes}` : '';
      this.confidenceEl.hidden = !item.confidenceNotes;
    }

    this._buildRichDetails(item);
    this._loadFrontImageProgressively(item);
    if (this.placardEl) this.placardEl.scrollTop = 0;

    const hasMultiple = this.items.length > 1;
    this.prevBtn.hidden = !hasMultiple;
    this.nextBtn.hidden = !hasMultiple;
  }

  _applyTransform() {
    this.objectEl.style.transform =
      `translate3d(${this.panX.toFixed(1)}px, ${this.panY.toFixed(1)}px, 0) ` +
      `scale(${this.zoom.toFixed(4)}) ` +
      `rotateX(${this.rotX.toFixed(2)}deg) rotateY(${this.rotY.toFixed(2)}deg)`;

    this.objectEl.dataset.rotX = this.rotX.toFixed(2);
    this.objectEl.dataset.rotY = this.rotY.toFixed(2);
    this.objectEl.dataset.zoom = this.zoom.toFixed(2);
    this.objectEl.dataset.panX = this.panX.toFixed(1);
    this.objectEl.dataset.panY = this.panY.toFixed(1);

    const shX = -this.rotY * 1.1 + this.panX * 0.4;
    const shY = Math.abs(this.rotX) * 0.45 + this.rotX * 0.35;
    const shScale = (1 + Math.abs(this.rotY) * 0.004) * clamp(this.zoom, 0.5, 1.5);
    this.shadowEl.style.transform = `translate3d(${shX.toFixed(1)}px, ${shY.toFixed(1)}px, 0) scale(${shScale.toFixed(3)})`;

    const mag = Math.min(1, Math.hypot(this.rotX, this.rotY) / 14);
    const angle = 128 + this.rotY * 1.8 - this.rotX * 1.1;
    const pos = clamp(50 + this.rotY * 1.9 - this.rotX * 1.1, 8, 92);
    const isCoin = this.currentItem?.category === 'coin';
    const peakAlpha = isCoin ? 0.65 : 0.30;
    this.specularEl.style.background = `linear-gradient(${angle.toFixed(1)}deg, rgba(255,250,238,0) ${Math.max(0, pos - 24).toFixed(1)}%, rgba(255,250,238,${peakAlpha.toFixed(2)}) ${pos.toFixed(1)}%, rgba(255,250,238,0) ${Math.min(100, pos + 24).toFixed(1)}%)`;
    this.specularEl.style.opacity = String((0.06 + mag * 0.85).toFixed(3));
  }

  _startLoop() {
    if (this.rafId !== null) return;
    this.lastFrameTime = performance.now();

    const tick = (now) => {
      if (!this.isOpen) {
        this.rafId = null;
        return;
      }

      const dt = Math.min(0.05, Math.max(0.001, (now - this.lastFrameTime) / 1000));
      this.lastFrameTime = now;

      if (this.isPressing && !this.hasDragged) {
        const heldMs = now - this.pressStartTime;
        if (heldMs > 120) {
          this.orbitPhase += dt * 1.9;
          this.targetRotY = Math.sin(this.orbitPhase) * 18.5;
          this.targetRotX = Math.cos(this.orbitPhase * 0.72) * 10.5;
        }
      }

      const rotRate = this.isPressing ? 12.0 : 6.8;
      const rotAlpha = 1 - Math.exp(-rotRate * dt);
      this.rotX += (this.targetRotX - this.rotX) * rotAlpha;
      this.rotY += (this.targetRotY - this.rotY) * rotAlpha;

      const viewAlpha = 1 - Math.exp(-14.0 * dt);
      this.zoom += (this.targetZoom - this.zoom) * viewAlpha;
      this.panX += (this.targetPanX - this.panX) * viewAlpha;
      this.panY += (this.targetPanY - this.panY) * viewAlpha;

      if (!this.isPressing && Math.abs(this.rotX) < 0.03 && Math.abs(this.rotY) < 0.03) {
        this.rotX = 0;
        this.rotY = 0;
      }
      if (Math.abs(this.zoom - this.targetZoom) < 0.002) this.zoom = this.targetZoom;
      if (Math.abs(this.panX - this.targetPanX) < 0.25) this.panX = this.targetPanX;
      if (Math.abs(this.panY - this.targetPanY) < 0.25) this.panY = this.targetPanY;

      this._applyTransform();
      this.rafId = requestAnimationFrame(tick);
    };

    this.rafId = requestAnimationFrame(tick);
  }

  open(item, originRect) {
    if (!item) return;
    if (this.closeTimer) {
      clearTimeout(this.closeTimer);
      this.closeTimer = null;
    }

    this.currentItem = item;
    this.isOpen = true;
    this.rotX = 0;
    this.rotY = 0;
    this.targetRotX = 0;
    this.targetRotY = 0;
    this.zoom = 1;
    this.targetZoom = 1;
    this.panX = 0;
    this.panY = 0;
    this.targetPanX = 0;
    this.targetPanY = 0;
    this.orbitPhase = 0;
    this.isPressing = false;
    this.isPanning = false;
    this.hasDragged = false;

    this._populatePlacard(item);
    this.modalEl.hidden = false;
    this.viewportEl.classList.add('is-inspecting');
    this.table?.setPaused(true);
    this.table?.setOriginHidden(item.id);
    if (this.onStateChange) this.onStateChange(true, item);

    this._sizeObjectForStage(item);
    this._buildRimStack(item);
    this._applyTransform();
    this._updateCaption();

    const destRect = this.objectEl.getBoundingClientRect();
    if (originRect && originRect.width > 0 && destRect.width > 0 && typeof this.objectEl.animate === 'function') {
      const dx = originRect.left + originRect.width / 2 - (destRect.left + destRect.width / 2);
      const dy = originRect.top + originRect.height / 2 - (destRect.top + destRect.height / 2);
      const scale = clamp(originRect.width / destRect.width, 0.16, 1.2);
      this.objectEl.animate(
        [
          { transform: `translate3d(${dx.toFixed(1)}px, ${dy.toFixed(1)}px, 0) scale(${scale.toFixed(3)})` },
          { transform: 'translate3d(0, 0, 0) scale(1)' },
        ],
        {
          duration: 460,
          easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
        }
      );
    }

    requestAnimationFrame(() => {
      this.modalEl.classList.add('is-open');
      this.objectEl.focus({ preventScroll: true });
    });

    this._startLoop();
  }

  jumpToItemId(targetId) {
    const found =
      this.items.find((i) => i.id === targetId) ||
      this.allItems.find((i) => i.id === targetId);
    if (!found) return;
    this.currentItem = found;
    this.rotX = 0;
    this.rotY = 0;
    this.targetRotX = 0;
    this.targetRotY = 0;
    this.zoom = 1;
    this.targetZoom = 1;
    this.panX = 0;
    this.panY = 0;
    this.targetPanX = 0;
    this.targetPanY = 0;
    this.table?.setOriginHidden(found.id);
    this._populatePlacard(found);
    this._sizeObjectForStage(found);
    this._buildRimStack(found);
    this._applyTransform();
    this._updateCaption();
  }

  step(delta) {
    if (!this.isOpen || !this.currentItem || this.items.length < 2) return;
    const idx = this.items.findIndex((i) => i.id === this.currentItem.id);
    if (idx < 0) return;
    const nextIdx = (idx + delta + this.items.length) % this.items.length;
    this.jumpToItemId(this.items[nextIdx].id);
  }

  close() {
    if (!this.isOpen) return;
    this.isOpen = false;
    this.isPressing = false;
    this.isPanning = false;
    this.hasDragged = false;
    this.modalEl.classList.remove('is-open');
    this.viewportEl.classList.remove('is-inspecting');
    this.table?.setOriginHidden(null);
    this.table?.setPaused(false);
    if (this.onStateChange) this.onStateChange(false, null);

    this.closeTimer = setTimeout(() => {
      if (!this.isOpen) {
        this.modalEl.hidden = true;
        this.currentItem = null;
      }
      this.closeTimer = null;
    }, 340);
  }
}
