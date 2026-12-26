import * as THREE from 'three';

const AUTO_ROTATE_SPEED = 0.32; // rad/s (~19.6s per full 360° turn)
const AUTO_RESUME_DELAY = 0.35; // seconds after drag release
const INERTIA_DAMPING = 4.5; // exponential damping factor
const FIXED_POLAR = 0.15; // subtle elevated viewing angle

/**
 * Pure 360-degree Y-axis turntable controller.
 * Runs smooth continuous autonomous rotation by default, with optional
 * horizontal touch/pointer drag + exponential inertia. No pitch tilt,
 * pinch zoom, raycasting, or tap scatter.
 */
export class TouchController {
  constructor(domElement) {
    this.domElement = domElement;

    this.azimuth = 0.35;
    this.polar = FIXED_POLAR;
    this.zoomScale = 1.0;
    this.velAzimuth = 0;

    this.isDragging = false;
    this.activePointerId = null;
    this.lastX = 0;
    this.lastInteractionTime = -10;

    this._onPointerDown = this._onPointerDown.bind(this);
    this._onPointerMove = this._onPointerMove.bind(this);
    this._onPointerUp = this._onPointerUp.bind(this);

    domElement.addEventListener('pointerdown', this._onPointerDown, { passive: true });
    domElement.addEventListener('pointermove', this._onPointerMove, { passive: true });
    domElement.addEventListener('pointerup', this._onPointerUp, { passive: true });
    domElement.addEventListener('pointercancel', this._onPointerUp, { passive: true });
    domElement.addEventListener('pointerleave', this._onPointerUp, { passive: true });
  }

  _onPointerDown(e) {
    if (this.activePointerId !== null) return;
    this.activePointerId = e.pointerId;
    this.isDragging = true;
    this.lastX = e.clientX;
    this.velAzimuth = 0;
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
    this.lastX = e.clientX;

    const dAz = dx * 0.008;
    this.azimuth += dAz;
    this.velAzimuth = THREE.MathUtils.lerp(this.velAzimuth, dAz * 52, 0.55);
    this.lastInteractionTime = performance.now() * 0.001;
  }

  _onPointerUp(e) {
    if (e.pointerId !== undefined && e.pointerId !== this.activePointerId) return;
    this.isDragging = false;
    this.activePointerId = null;
    this.lastInteractionTime = performance.now() * 0.001;
  }

  update(dt) {
    if (this.isDragging) return;

    const nowSec = performance.now() * 0.001;
    const damp = Math.exp(-INERTIA_DAMPING * dt);
    this.azimuth += this.velAzimuth * dt;
    this.velAzimuth *= damp;

    const idleElapsed = nowSec - this.lastInteractionTime;
    const autoRamp =
      idleElapsed > AUTO_RESUME_DELAY
        ? THREE.MathUtils.clamp((idleElapsed - AUTO_RESUME_DELAY) / 0.85, 0, 1)
        : 0;
    this.azimuth += AUTO_ROTATE_SPEED * autoRamp * dt;
  }

  dispose() {
    const el = this.domElement;
    el.removeEventListener('pointerdown', this._onPointerDown);
    el.removeEventListener('pointermove', this._onPointerMove);
    el.removeEventListener('pointerup', this._onPointerUp);
    el.removeEventListener('pointercancel', this._onPointerUp);
    el.removeEventListener('pointerleave', this._onPointerUp);
  }
}
