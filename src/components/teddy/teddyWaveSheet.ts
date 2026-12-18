/**
 * Planche de frames de Teddy qui fait coucou.
 * Source : rendu 3D ElevenLabs (gpt-image-2.5 → vidéo Kling 2.5 Turbo), miroir horizontal pour que la main
 * qui salue soit côté intérieur de l'écran, fond blanc détouré, 24 i/s (toutes les images de la vidéo).
 */
export const TEDDY_WAVE_SHEET = {
  source: require('../../../assets/teddy/teddy-wave.webp'),
  cols: 11,
  frames: 121,
  fps: 24,
  frameWidth: 240,
  frameHeight: 255,
} as const;

export const TEDDY_AVATAR = require('../../../assets/teddy/teddy-avatar.png');
