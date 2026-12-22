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
  constructor({
    viewportEl,
    table,
    getDesktopPxPerMm,
    onOpenCalibration,
    isSubDialogOpen,
    onStateChange,
  }) {
    this.viewportEl = viewportEl;
    this.table = table;
    this.getDesktopPxPerMm = typeof getDesktopPxPerMm === 'function' ? getDesktopPxPerMm : null;
    this.onOpenCalibration = typeof onOpenCalibration === 'function' ? onOpenCalibration : null;
    this.isSubDialogOpen = typeof isSubDialogOpen === 'function' ? isSubDialogOpen : null;
    this.onStateChange = onStateChange;

    this.modalEl = document.getElementById('inspect-modal');
    this.scrimEl = document.getElementById('inspect-scrim');
    this.closeBtn = document.getElementById('inspect-close-btn');
    this.prevBtn = document.getElementById('inspect-prev-btn');
    this.nextBtn = document.getElementById('inspect-next-btn');

    // Modal-only desktop 1:1 scale toggle & calibration trigger
    this.scaleControlsEl = document.getElementById('inspect-scale-controls');
    this.modeTrueBtn = document.getElementById('inspect-mode-true');
    this.modeFitBtn = document.getElementById('inspect-mode-fit');
    this.calBtn = document.getElementById('inspect-cal-btn');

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

    // Wheel zoom, pan & scale mode state
    this.zoom = 1;
    this.targetZoom = 1;
    this.panX = 0;
    this.panY = 0;
    this.targetPanX = 0;
    this.targetPanY = 0;
    this.baseWidth = 0;
    this.baseHeight = 0;
    this.scaleMode = 'true';
    this.isTrueScale = false;

    // Left-button drag pan tracking
    this.isPanning = false;
    this.panPointerId = null;
    this.panStartedOnObject = false;
    this.panStartX = 0;
    this.panStartY = 0;
    this.panLastX = 0;
    this.panLastY = 0;
    this.panMoved = false;
    this.panCaptured = false;
    this.suppressNextScrimClick = false;
    this._suppressTimer = null;

    // Middle-button (wheel press) tracking: short click resets, hold/drag tilts 3D angle
    this.isMiddlePressing = false;
    this.middlePointerId = null;
    this.middleStartX = 0;
    this.middleStartY = 0;
    this.middleStartTime = 0;
    this.middleHasDragged = false;
    this.middleDidRotate = false;
    this.orbitPhase = 0;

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

  _isOverInteractiveChrome(target) {
    return Boolean(
      target &&
        typeof target.closest === 'function' &&
        target.closest('#museum-placard, #inspect-close-btn, #inspect-scale-controls')
    );
  }

  _getPanBounds(zoomVal = this.targetZoom) {
    const stageRect = this.stageEl.getBoundingClientRect();
    const sw = stageRect.width || window.innerWidth * 0.6;
    const sh = stageRect.height || window.innerHeight * 0.8;
    const effW = this.baseWidth * zoomVal;
    const effH = this.baseHeight * zoomVal;
    const maxPanX = Math.max(sw * 0.42, (effW + sw * 0.45) / 2 - 60);
    const maxPanY = Math.max(sh * 0.42, (effH + sh * 0.45) / 2 - 60);
    return { maxPanX, maxPanY };
  }

  syncScaleControls() {
    if (!this.scaleControlsEl) return;
    const desktopPxPerMm = this.getDesktopPxPerMm ? this.getDesktopPxPerMm() : null;
    const available = Number.isFinite(desktopPxPerMm) && desktopPxPerMm > 0;
    this.scaleControlsEl.hidden = !available;
    const trueActive = available && this.scaleMode === 'true';
    if (this.modeTrueBtn) {
      this.modeTrueBtn.classList.toggle('is-active', trueActive);
      this.modeTrueBtn.setAttribute('aria-pressed', String(trueActive));
    }
    if (this.modeFitBtn) {
      this.modeFitBtn.classList.toggle('is-active', !trueActive);
      this.modeFitBtn.setAttribute('aria-pressed', String(!trueActive));
    }
  }

  setScaleMode(mode, { preserveView = false } = {}) {
    this.scaleMode = mode === 'fit' ? 'fit' : 'true';
    if (!preserveView) {
      this.targetZoom = 1;
      this.targetPanX = 0;
      this.targetPanY = 0;
      this.targetRotX = 0;
      this.targetRotY = 0;
    }
    this.syncScaleControls();
    if (this.isOpen && this.currentItem) {
      this._sizeObjectForStage(this.currentItem);
      this._applyTransform();
      this._updateCaption();
    }
  }

  _updateCaption() {
    if (!this.captionEl) return;
    const zoomPct = Math.round(this.targetZoom * 100);
    if (this.isMiddlePressing && this.middleDidRotate) {
      this.captionEl.textContent = '正在微调受光角度 · 松开滚轮键回正';
      return;
    }
    if (this.isPanning && this.panMoved) {
      this.captionEl.textContent = '正在拖动展品 · 短按滚轮键复原';
      return;
    }
    const baseLabel = this.isTrueScale ? '1:1 实物尺寸' : '适配画面';
    if (Math.abs(this.targetZoom - 1) > 0.015) {
      this.captionEl.textContent = `${baseLabel} · 当前 ${zoomPct}% · 左键拖动 · 短按滚轮复原 · 按住滚轮微调角度`;
    } else {
      this.captionEl.textContent = `${baseLabel} · 左键拖动 · 滚轮缩放 · 短按滚轮复原 · 按住滚轮微调角度`;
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
    this.syncScaleControls();
    if (!this.isOpen || !this.currentItem) return;
    this._sizeObjectForStage(this.currentItem);
    this._applyTransform();
    this._updateCaption();
  }

  _bindEvents() {
    this.closeBtn.addEventListener('click', () => this.close());
    this.scrimEl.addEventListener('click', () => {
      if (this.suppressNextScrimClick) return;
      this.close();
    });
    this.prevBtn.addEventListener('click', () => this.step(-1));
    this.nextBtn.addEventListener('click', () => this.step(1));

    this.modeTrueBtn?.addEventListener('click', () => this.setScaleMode('true'));
    this.modeFitBtn?.addEventListener('click', () => this.setScaleMode('fit'));
    this.calBtn?.addEventListener('click', () => {
      this.onOpenCalibration?.();
    });

    this._onKeyDown = (e) => {
      if (!this.isOpen || this.isSubDialogOpen?.()) return;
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

    // Wheel zoom (cursor-anchored) — ignores placard & interactive header controls
    this._onWheel = (e) => {
      if (!this.isOpen || this.isSubDialogOpen?.() || this._isOverInteractiveChrome(e.target)) return;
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

      const { maxPanX, maxPanY } = this._getPanBounds(nextZoom);
      this.targetZoom = nextZoom;
      this.targetPanX = clamp(ox - lx * nextZoom, -maxPanX, maxPanX);
      this.targetPanY = clamp(oy - ly * nextZoom, -maxPanY, maxPanY);
      this._updateCaption();
    };
    this.modalEl.addEventListener('wheel', this._onWheel, { passive: false });

    // Prevent browser middle-button autoscroll outside placard/chrome (do not reset on mousedown/auxclick)
    const suppressMiddleDefault = (e) => {
      if (!this.isOpen || this.isSubDialogOpen?.() || e.button !== 1 || this._isOverInteractiveChrome(e.target)) {
        return;
      }
      e.preventDefault();
      e.stopPropagation();
    };
    this.modalEl.addEventListener('mousedown', suppressMiddleDefault);
    this.modalEl.addEventListener('auxclick', suppressMiddleDefault);

    // Unified pointerdown: left-button pans exhibit; middle-button short-click resets or hold/drag tilts 3D angle
    this.modalEl.addEventListener('pointerdown', (e) => {
      if (!this.isOpen || this.isSubDialogOpen?.() || this._isOverInteractiveChrome(e.target)) return;

      if (e.button === 0) {
        const startedOnObject = Boolean(
          e.target && typeof e.target.closest === 'function' && e.target.closest('#inspect-3d-object')
        );
        this.isPanning = true;
        this.panPointerId = e.pointerId;
        this.panStartedOnObject = startedOnObject;
        this.panStartX = e.clientX;
        this.panStartY = e.clientY;
        this.panLastX = e.clientX;
        this.panLastY = e.clientY;
        this.panMoved = false;
        this.panCaptured = false;

        if (startedOnObject) {
          e.preventDefault();
          try {
            this.modalEl.setPointerCapture(e.pointerId);
            this.panCaptured = true;
          } catch {}
        }
        return;
      }

      if (e.button === 1) {
        e.preventDefault();
        this.isMiddlePressing = true;
        this.middlePointerId = e.pointerId;
        this.middleStartX = e.clientX;
        this.middleStartY = e.clientY;
        this.middleStartTime = performance.now();
        this.middleHasDragged = false;
        this.middleDidRotate = false;
        this.orbitPhase = 0;
        try {
          this.modalEl.setPointerCapture(e.pointerId);
        } catch {}
      }
    });

    this.modalEl.addEventListener('pointermove', (e) => {
      if (this.isPanning && e.pointerId === this.panPointerId) {
        const dist = Math.hypot(e.clientX - this.panStartX, e.clientY - this.panStartY);
        if (!this.panMoved && (this.panStartedOnObject || dist > 5)) {
          if (dist > 5) {
            this.panMoved = true;
            if (!this.panCaptured) {
              try {
                this.modalEl.setPointerCapture(e.pointerId);
                this.panCaptured = true;
              } catch {}
            }
            this.objectEl.classList.add('is-panning');
            this._updateCaption();
          }
        }

        const dx = e.clientX - this.panLastX;
        const dy = e.clientY - this.panLastY;
        this.panLastX = e.clientX;
        this.panLastY = e.clientY;

        if (this.panMoved) {
          const { maxPanX, maxPanY } = this._getPanBounds(this.targetZoom);
          this.targetPanX = clamp(this.targetPanX + dx, -maxPanX, maxPanX);
          this.targetPanY = clamp(this.targetPanY + dy, -maxPanY, maxPanY);
          this.panX = this.targetPanX;
          this.panY = this.targetPanY;
          this._applyTransform();
        }
        return;
      }

      if (this.isMiddlePressing && e.pointerId === this.middlePointerId) {
        const dx = e.clientX - this.middleStartX;
        const dy = e.clientY - this.middleStartY;
        if (!this.middleHasDragged && Math.hypot(dx, dy) > 5) {
          this.middleHasDragged = true;
          this.middleDidRotate = true;
          this.objectEl.classList.add('is-rotating');
          this._updateCaption();
        }
        if (this.middleHasDragged) {
          this.targetRotY = clamp(dx * 0.24, -32, 32);
          this.targetRotX = clamp(-dy * 0.19, -24, 24);
        }
      }
    });

    const endPointer = (e, wasCancel = false) => {
      if (this.isPanning && (!e || e.pointerId == null || e.pointerId === this.panPointerId)) {
        const didMove = this.panMoved;
        this.isPanning = false;
        if (this.panCaptured && this.panPointerId != null) {
          try {
            this.modalEl.releasePointerCapture(this.panPointerId);
          } catch {}
        }
        this.panPointerId = null;
        this.panStartedOnObject = false;
        this.panMoved = false;
        this.panCaptured = false;
        this.objectEl.classList.remove('is-panning');
        this._updateCaption();

        if (didMove) {
          this.suppressNextScrimClick = true;
          if (this._suppressTimer) clearTimeout(this._suppressTimer);
          this._suppressTimer = setTimeout(() => {
            this.suppressNextScrimClick = false;
            this._suppressTimer = null;
          }, 100);
        }
      }

      if (this.isMiddlePressing && (!e || e.pointerId == null || e.pointerId === this.middlePointerId)) {
        const didRotate = this.middleDidRotate;
        this.isMiddlePressing = false;
        try {
          if (this.middlePointerId != null) {
            this.modalEl.releasePointerCapture(this.middlePointerId);
          }
        } catch {}
        this.middlePointerId = null;
        this.middleHasDragged = false;
        this.middleDidRotate = false;
        this.objectEl.classList.remove('is-rotating');
        this.targetRotX = 0;
        this.targetRotY = 0;

        if (!wasCancel && !didRotate) {
          this.resetView();
        } else {
          this._updateCaption();
        }
      }
    };

    this.modalEl.addEventListener('pointerup', (e) => endPointer(e, false));
    this.modalEl.addEventListener('pointercancel', (e) => endPointer(e, true));
    window.addEventListener('pointerup', (e) => endPointer(e, false));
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
    if (Number.isFinite(desktopPxPerMm) && desktopPxPerMm > 0 && this.scaleMode === 'true') {
      // Exact 1:1 physical real-world size inside inspection modal on desktop
      this.isTrueScale = true;
      width = wMm * desktopPxPerMm;
      height = hMm * desktopPxPerMm;
    } else {
      // Responsive stage fit (or explicit "适配画面" mode)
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
    this.objectEl.dataset.scaleMode = this.isTrueScale ? 'true' : 'fit';

    // Hide detached floor shadow when an oversized 1:1 sheet exceeds stage bounds
    const isOversized =
      (stageRect.height > 0 && height > stageRect.height * 0.92) ||
      (stageRect.width > 0 && width > stageRect.width * 0.92);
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
          const paperSlices = this.rimStackEl.querySelectorAll('.rim-slice--paper');
          for (const slice of paperSlices) {
            slice.style.maskImage = `url("${fullUrl}")`;
            slice.style.webkitMaskImage = `url("${fullUrl}")`;
          }
          if (this.backFaceEl.style.maskImage) {
            this.backFaceEl.style.maskImage = `url("${fullUrl}")`;
            this.backFaceEl.style.webkitMaskImage = `url("${fullUrl}")`;
          }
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
          slice.style.maskSize = 'contain';
          slice.style.webkitMaskSize = 'contain';
          slice.style.maskRepeat = 'no-repeat';
          slice.style.webkitMaskRepeat = 'no-repeat';
          slice.style.maskPosition = 'center';
          slice.style.webkitMaskPosition = 'center';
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
          this.backFaceEl.style.maskSize = 'contain';
          this.backFaceEl.style.webkitMaskSize = 'contain';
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
        this.backFaceEl.style.maskSize = 'contain';
        this.backFaceEl.style.webkitMaskSize = 'contain';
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
      for (const st of item.stampsContained) {
        const li = document.createElement('li');
        const qty = Number(st.quantity_in_item) > 1 ? ` ×${st.quantity_in_item}` : '';
        const meta = [st.denomination, st.catalog_ref].filter(Boolean).join(' · ');
        li.textContent = `${st.stamp_name || st.stamp_key}${qty}${meta ? `（${meta}）` : ''}`;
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

      if (this.isMiddlePressing && !this.middleHasDragged) {
        const heldMs = now - this.middleStartTime;
        if (heldMs > 220) {
          if (!this.middleDidRotate) {
            this.middleDidRotate = true;
            this.objectEl.classList.add('is-rotating');
            this._updateCaption();
          }
          this.orbitPhase += dt * 1.9;
          this.targetRotY = Math.sin(this.orbitPhase) * 18.5;
          this.targetRotX = Math.cos(this.orbitPhase * 0.72) * 10.5;
        }
      }

      const rotRate = this.isMiddlePressing ? 12.0 : 6.8;
      const rotAlpha = 1 - Math.exp(-rotRate * dt);
      this.rotX += (this.targetRotX - this.rotX) * rotAlpha;
      this.rotY += (this.targetRotY - this.rotY) * rotAlpha;

      const viewAlpha = 1 - Math.exp(-14.0 * dt);
      this.zoom += (this.targetZoom - this.zoom) * viewAlpha;
      this.panX += (this.targetPanX - this.panX) * viewAlpha;
      this.panY += (this.targetPanY - this.panY) * viewAlpha;

      if (!this.isMiddlePressing && Math.abs(this.rotX) < 0.03 && Math.abs(this.rotY) < 0.03) {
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
    this.isPanning = false;
    this.panStartedOnObject = false;
    this.panMoved = false;
    this.panCaptured = false;
    this.isMiddlePressing = false;
    this.middleHasDragged = false;
    this.middleDidRotate = false;
    this.objectEl.classList.remove('is-panning', 'is-rotating');

    this._populatePlacard(item);
    this.modalEl.hidden = false;
    this.viewportEl.classList.add('is-inspecting');
    this.table?.setPaused(true);
    this.table?.setOriginHidden(item.id);
    if (this.onStateChange) this.onStateChange(true, item);

    this.syncScaleControls();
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
    this.syncScaleControls();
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
    this.isPanning = false;
    this.panStartedOnObject = false;
    this.panMoved = false;
    this.panCaptured = false;
    this.isMiddlePressing = false;
    this.middleHasDragged = false;
    this.middleDidRotate = false;
    this.objectEl.classList.remove('is-panning', 'is-rotating');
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
