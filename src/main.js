import './styles/main.css';
import { DigitalBloomExperience } from './scene/DigitalBloomExperience.js';
import { isWebGLAvailable, showWebGLFallback } from './utils/webglFallback.js';

function bootstrap() {
  const canvas = document.getElementById('bloom-canvas');
  if (!canvas || !isWebGLAvailable()) {
    showWebGLFallback();
    return;
  }

  try {
    const experience = new DigitalBloomExperience(canvas);

    window.addEventListener('beforeunload', () => {
      experience.dispose();
    });
  } catch (err) {
    console.error('[Digital Bloom] Failed to initialize WebGL scene:', err);
    showWebGLFallback();
  }
}

bootstrap();
