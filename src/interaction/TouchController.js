import * as THREE from 'three';

const AUTO_ROTATE_SPEED = 0.085; // rad/s (~74s per serene 360° revolution)
const IDLE_SETTLE_DELAY = 1.4; // seconds after user release
const INERTIA_DAMPING = 3.6; // smooth exponential velocity decay
const DEFAULT_POLAR = 0.17; // ideal elevated gallery viewing angle
const MIN_POLAR = -0.52;
const MAX_POLAR = 0.85;
const MIN_ZOOM = 0.80;
const MAX_ZOOM = 1.25;
const TAP_MAX_DIST_PX = 12;
const TAP_MAX_DURATION_MS = 300;

/**
 * Refined multi-angle touch controller for Phase 02:
 * - Very slow autonomous 360° rotation
 * - Smooth azimuth + polar drag inspection with settling inertia
 * - Gentle return of elevation toward ideal gallery angle after stillness
 * - Two-finger pinch / wheel zoom
 * - Clean tap detection to trigger subtle character scattering/reconstruction
 */
export class TouchController {
  constructor(domElement, camera, onTapScatter) {
    this.domElement = domElement;
    this.camera = camera;
    this.onTapScatter = onTapScatter;

    this.azimuth = 0.18;
    this.polar = DEFAULT_POLAR;
    this.velAzimuth = 0;
    this.velPolar = 0;
    this.zoomScale = 1.0;
    this.targetZoomScale = 1.0;

    this.isDragging = false;
    this.activePointerId = null;
    this.lastX = 0;
    this.lastY = 0;
    this.downTime = 0;
    this.totalTravel = 0;
    this.lastInteractionTime = -10;

    // Cached viewport rect updated only on init / resize (zero pointermove reflow)
    this.viewportLeft = 0;
    this.viewportTop = 0;
    this.viewportWidth = window.innerWidth || 360;
    this.viewportHeight = window.innerHeight || 800;

    this.pinchStartDist = 0;
    this.pinchStartZoom = 1.0;

    this.raycaster = new THREE.Raycaster();
    this.ndc = new THREE.Vector2(0, 0);
    this.bouquetSphere = new THREE.Sphere(new THREE.Vector3(0, 0.05, 0), 1.55);
    this.hitPoint = new THREE.Vector3();

    this._onPointerDown = this._onPointerDown.bind(this);
    this._onPointerMove = this._onPointerMove.bind(this);
    this._onPointerUp = this._onPointerUp.bind(this);
    this._onTouchStart = this._onTouchStart.bind(this);
    this._onTouchMove = this._onTouchMove.bind(this);
    this._onTouchEnd = this._onTouchEnd.bind(this);
    this._onWheel = this._onWheel.bind(this);

    domElement.addEventListener('pointerdown', this._onPointerDown, { passive: true });
    domElement.addEventListener('pointermove', this._onPointerMove, { passive: true });
    domElement.addEventListener('pointerup', this._onPointerUp, { passive: true });
    domElement.addEventListener('pointercancel', this._onPointerUp, { passive: true });
    domElement.addEventListener('pointerleave', this._onPointerUp, { passive: true });
    domElement.addEventListener('touchstart', this._onTouchStart, { passive: false });
    domElement.addEventListener('touchmove', this._onTouchMove, { passive: false });
    domElement.addEventListener('touchend', this._onTouchEnd, { passive: true });
    domElement.addEventListener('wheel', this._onWheel, { passive: false });
  }

  setViewportRect(rect) {
    this.viewportLeft = rect.left;
    this.viewportTop = rect.top;
    this.viewportWidth = Math.max(1, rect.width);
    this.viewportHeight = Math.max(1, rect.height);
  }

  _onPointerDown(e) {
    if (this.activePointerId !== null) return;
    this.activePointerId = e.pointerId;
    this.isDragging = true;
    this.lastX = e.clientX;
    this.lastY = e.clientY;
    this.downTime = performance.now();
    this.totalTravel = 0;
    this.velAzimuth = 0;
    this.velPolar = 0;
    this.lastInteractionTime = performance.now() * 0.001;

    try {
      this.domElement.setPointerCapture(e.pointerId);
    } catch {
      // Ignore synthetic events without active pointer capture
    }
  }

  _onPointerMove(e) {
    if (!this.isDragging || e.pointerId !== this.activePointerId) return;
    const dx = e.clientX - this.lastX;
    const dy = e.clientY - this.lastY;
    this.lastX = e.clientX;
    this.lastY = e.clientY;
    this.totalTravel += Math.hypot(dx, dy);

    const sens = 0.0072;
    const dAz = dx * sens;
    const dPol = dy * sens;

    this.azimuth += dAz;
    this.polar = THREE.MathUtils.clamp(this.polar + dPol, MIN_POLAR, MAX_POLAR);

    this.velAzimuth = THREE.MathUtils.lerp(this.velAzimuth, dAz * 48, 0.5);
    this.velPolar = THREE.MathUtils.lerp(this.velPolar, dPol * 48, 0.5);
    this.lastInteractionTime = performance.now() * 0.001;
  }

  _onPointerUp(e) {
    if (e.pointerId !== undefined && e.pointerId !== this.activePointerId) return;

    if (this.isDragging) {
      const duration = performance.now() - this.downTime;
      if (this.totalTravel < TAP_MAX_DIST_PX && duration < TAP_MAX_DURATION_MS && this.onTapScatter) {
        this.ndc.x = ((e.clientX - this.viewportLeft) / this.viewportWidth) * 2 - 1;
        this.ndc.y = -((e.clientY - this.viewportTop) / this.viewportHeight) * 2 + 1;
        this.raycaster.setFromCamera(this.ndc, this.camera);
        if (this.raycaster.ray.intersectSphere(this.bouquetSphere, this.hitPoint)) {
          this.onTapScatter(this.hitPoint.clone());
        }
      }
    }

    this.isDragging = false;
    this.activePointerId = null;
    this.lastInteractionTime = performance.now() * 0.001;
  }

  _onTouchStart(e) {
    if (e.touches.length === 2) {
      e.preventDefault();
      this.isDragging = false;
      this.pinchStartDist = Math.hypot(
        e.touches[1].clientX - e.touches[0].clientX,
        e.touches[1].clientY - e.touches[0].clientY
      );
      this.pinchStartZoom = this.targetZoomScale;
    }
  }

  _onTouchMove(e) {
    if (e.touches.length === 2 && this.pinchStartDist > 0) {
      e.preventDefault();
      const dist = Math.hypot(
        e.touches[1].clientX - e.touches[0].clientX,
        e.touches[1].clientY - e.touches[0].clientY
      );
      const ratio = this.pinchStartDist / Math.max(10, dist);
      this.targetZoomScale = THREE.MathUtils.clamp(this.pinchStartZoom * ratio, MIN_ZOOM, MAX_ZOOM);
      this.lastInteractionTime = performance.now() * 0.001;
    }
  }

  _onTouchEnd(e) {
    if (e.touches.length < 2) {
      this.pinchStartDist = 0;
    }
  }

  _onWheel(e) {
    e.preventDefault();
    const factor = 1 + Math.sign(e.deltaY) * 0.06;
    this.targetZoomScale = THREE.MathUtils.clamp(this.targetZoomScale * factor, MIN_ZOOM, MAX_ZOOM);
    this.lastInteractionTime = performance.now() * 0.001;
  }

  update(dt) {
    if (!this.isDragging) {
      const damp = Math.exp(-INERTIA_DAMPING * dt);
      this.azimuth += this.velAzimuth * dt;
      this.polar = THREE.MathUtils.clamp(this.polar + this.velPolar * dt, MIN_POLAR, MAX_POLAR);
      this.velAzimuth *= damp;
      this.velPolar *= damp;

      const idleElapsed = performance.now() * 0.001 - this.lastInteractionTime;
      if (idleElapsed > IDLE_SETTLE_DELAY) {
        const ramp = THREE.MathUtils.clamp((idleElapsed - IDLE_SETTLE_DELAY) / 1.4, 0, 1);
        this.azimuth += AUTO_ROTATE_SPEED * ramp * dt;
        // Gently settle vertical elevation back toward ideal gallery poise
        this.polar = THREE.MathUtils.lerp(this.polar, DEFAULT_POLAR, Math.min(1, 0.35 * ramp * dt));
      }
    }

    this.zoomScale = THREE.MathUtils.lerp(this.zoomScale, this.targetZoomScale, 1 - Math.exp(-8 * dt));
  }

  dispose() {
    const el = this.domElement;
    el.removeEventListener('pointerdown', this._onPointerDown);
    el.removeEventListener('pointermove', this._onPointerMove);
    el.removeEventListener('pointerup', this._onPointerUp);
    el.removeEventListener('pointercancel', this._onPointerUp);
    el.removeEventListener('pointerleave', this._onPointerUp);
    el.removeEventListener('touchstart', this._onTouchStart);
    el.removeEventListener('touchmove', this._onTouchMove);
    el.removeEventListener('touchend', this._onTouchEnd);
    el.removeEventListener('wheel', this._onWheel);
  }
}
