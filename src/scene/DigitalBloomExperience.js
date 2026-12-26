import * as THREE from 'three';
import { createGlyphAtlas } from '../atlas/GlyphAtlas.js';
import { detectQualityProfile, GOVERNOR_CONFIG } from '../config/quality.js';
import { TouchController } from '../interaction/TouchController.js';
import { showWebGLFallback } from '../utils/webglFallback.js';
import { AmbientDustSystem } from './AmbientDustSystem.js';
import { BouquetSystem } from './BouquetSystem.js';

const REVEAL_DELAY_SECONDS = 0.1;
const REVEAL_DURATION_SECONDS = 1.4;

const TARGET_WIDTH = 2.55;
const TARGET_HEIGHT = 4.95;
const CAMERA_FOV = 40;
const FIXED_POLAR = 0.15;

/**
 * Main scene orchestrator for Digital Bloom Phase 01 (Pure 360° Standalone Rotation).
 * Rotates bouquet.group around Y on a clean elevated turntable while keeping camera fixed.
 */
export class DigitalBloomExperience {
  constructor(canvas) {
    this.canvas = canvas;
    this.profile = detectQualityProfile();
    this.currentDpr = this.profile.dpr;

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x000000);

    this.camera = new THREE.PerspectiveCamera(CAMERA_FOV, 1, 0.1, 40);
    this.baseCameraDistance = 7.2;

    this.renderer = new THREE.WebGLRenderer({
      canvas: this.canvas,
      antialias: false,
      alpha: false,
      stencil: false,
      depth: true,
      powerPreference: 'default',
    });
    this.renderer.setClearColor(0x000000, 1);
    this.renderer.setPixelRatio(this.currentDpr);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;

    this.atlas = createGlyphAtlas(this.profile.atlasSize);

    this.bouquet = new BouquetSystem(this.profile, this.atlas);
    this.dust = new AmbientDustSystem(this.profile.ambientDustCount, this.atlas);
    this.scene.add(this.dust.mesh);
    this.scene.add(this.bouquet.group);

    this.elapsedTime = 0;
    this.revealProgress = 0;

    this.controls = new TouchController(this.canvas);

    this.govTimeAcc = 0;
    this.govFrameCount = 0;
    this.lastFrameMs = 0;
    this.lastGovernorCheckTime = 0;
    this.governorStage = 0;
    this.lastStatsPublishTime = -1;
    this.currentFps = 60;
    this.rafId = null;
    this.disposed = false;
    this.contextLost = false;

    this._onResize = this._onResize.bind(this);
    this._onVisibilityChange = this._onVisibilityChange.bind(this);
    this._onContextLost = this._onContextLost.bind(this);
    this._onContextRestored = this._onContextRestored.bind(this);
    this._tick = this._tick.bind(this);

    window.addEventListener('resize', this._onResize);
    document.addEventListener('visibilitychange', this._onVisibilityChange);
    this.canvas.addEventListener('webglcontextlost', this._onContextLost, false);
    this.canvas.addEventListener('webglcontextrestored', this._onContextRestored, false);

    this._onResize();
    this._publishStats();
    this._startLoop();
  }

  _onResize() {
    const width = Math.max(1, window.innerWidth);
    const height = Math.max(1, window.innerHeight);
    const aspect = width / height;

    this.camera.aspect = aspect;
    this.camera.updateProjectionMatrix();

    const vFovRad = THREE.MathUtils.degToRad(CAMERA_FOV);
    const tanHalfVFov = Math.tan(vFovRad * 0.5);
    const distForHeight = (TARGET_HEIGHT * 0.5) / tanHalfVFov;
    const distForWidth = (TARGET_WIDTH * 0.5) / (tanHalfVFov * aspect);
    this.baseCameraDistance = Math.max(distForHeight, distForWidth);

    this.renderer.setSize(width, height, false);
    this.camera.position.set(
      0,
      Math.sin(FIXED_POLAR) * this.baseCameraDistance + 0.08,
      Math.cos(FIXED_POLAR) * this.baseCameraDistance
    );
    this.camera.lookAt(0, 0.04, 0);
  }

  _onVisibilityChange() {
    if (document.hidden) {
      this._stopLoop();
    } else if (!this.disposed && !this.contextLost) {
      this.lastFrameMs = 0;
      this._startLoop();
    }
  }

  _onContextLost(event) {
    event.preventDefault();
    this.contextLost = true;
    this._stopLoop();
    showWebGLFallback();
  }

  _onContextRestored() {
    this.contextLost = false;
    const fallback = document.getElementById('webgl-fallback');
    if (fallback) fallback.hidden = true;
    this.canvas.style.display = 'block';
    this.lastFrameMs = 0;
    this._startLoop();
  }

  _updateGovernor(rawDt) {
    if (this.elapsedTime < GOVERNOR_CONFIG.warmupSeconds) return;

    this.govTimeAcc += rawDt;
    this.govFrameCount += 1;

    if (this.govTimeAcc < GOVERNOR_CONFIG.sampleWindowSeconds) return;

    const avgFps = this.govFrameCount / Math.max(0.001, this.govTimeAcc);
    this.currentFps = Math.round(avgFps);
    this.govTimeAcc = 0;
    this.govFrameCount = 0;

    const sinceLast = this.elapsedTime - this.lastGovernorCheckTime;
    if (sinceLast < GOVERNOR_CONFIG.cooldownSeconds) return;

    if (avgFps < GOVERNOR_CONFIG.minComfortFps) {
      this.lastGovernorCheckTime = this.elapsedTime;

      if (this.governorStage === 0 && this.currentDpr > GOVERNOR_CONFIG.fallbackDpr) {
        this.governorStage = 1;
        this.currentDpr = GOVERNOR_CONFIG.fallbackDpr;
        this.renderer.setPixelRatio(this.currentDpr);
        this._onResize();
      } else if (this.governorStage <= 1 && this.bouquet.densityRatio > GOVERNOR_CONFIG.stage2Density) {
        this.governorStage = 2;
        this.bouquet.setDensityRatio(GOVERNOR_CONFIG.stage2Density);
      } else if (
        avgFps < GOVERNOR_CONFIG.criticalFps &&
        this.governorStage <= 2 &&
        this.bouquet.densityRatio > GOVERNOR_CONFIG.stage3Density
      ) {
        this.governorStage = 3;
        this.bouquet.setDensityRatio(GOVERNOR_CONFIG.stage3Density);
      }
    }
  }

  _publishStats() {
    window.__DIGITAL_BLOOM_STATS__ = {
      fps: this.currentFps,
      tier: this.profile.tier,
      dpr: Number(this.currentDpr.toFixed(2)),
      solidGlyphs: this.bouquet.solidCount,
      auraGlyphs: this.bouquet.auraCount,
      ambientGlyphs: this.dust.count,
      governorStage: this.governorStage,
      reveal: Number(this.revealProgress.toFixed(3)),
      azimuth: Number(this.controls.azimuth.toFixed(3)),
      webgl: this.renderer.capabilities.isWebGL2 ? 'webgl2' : 'webgl1',
    };
  }

  _startLoop() {
    if (this.rafId !== null) return;
    this.rafId = requestAnimationFrame(this._tick);
  }

  _stopLoop() {
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
  }

  _tick(nowMs) {
    if (this.disposed || this.contextLost) return;
    this.rafId = requestAnimationFrame(this._tick);

    if (this.lastFrameMs === 0) {
      this.lastFrameMs = nowMs;
      this.renderer.render(this.scene, this.camera);
      return;
    }

    const rawDt = (nowMs - this.lastFrameMs) * 0.001;
    this.lastFrameMs = nowMs;
    const dt = Math.min(rawDt, 0.05);
    this.elapsedTime += dt;

    if (rawDt > 0.001) {
      this.currentFps = Math.round(THREE.MathUtils.lerp(this.currentFps, 1 / rawDt, 0.14));
    }

    if (this.elapsedTime > REVEAL_DELAY_SECONDS) {
      const linearT = Math.min(1, (this.elapsedTime - REVEAL_DELAY_SECONDS) / REVEAL_DURATION_SECONDS);
      this.revealProgress = linearT * linearT * (3 - 2 * linearT);
    }

    this.controls.update(dt);
    this.bouquet.group.rotation.y = this.controls.azimuth;
    this.dust.mesh.rotation.y = this.controls.azimuth * 0.45;

    this.bouquet.setReveal(this.revealProgress);
    this.dust.setReveal(this.revealProgress);

    this.renderer.render(this.scene, this.camera);

    this._updateGovernor(rawDt);

    if (this.elapsedTime - this.lastStatsPublishTime >= 0.25) {
      this.lastStatsPublishTime = this.elapsedTime;
      this._publishStats();
    }
  }

  dispose() {
    this.disposed = true;
    this._stopLoop();
    window.removeEventListener('resize', this._onResize);
    document.removeEventListener('visibilitychange', this._onVisibilityChange);
    this.canvas.removeEventListener('webglcontextlost', this._onContextLost);
    this.canvas.removeEventListener('webglcontextrestored', this._onContextRestored);
    this.controls.dispose();
    this.bouquet.dispose();
    this.dust.dispose();
    this.atlas.dispose();
    this.renderer.dispose();
  }
}
