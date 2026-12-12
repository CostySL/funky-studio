export interface TtsVoice { id: string; name: string; gender: 'Female' | 'Male' }

/** The Kokoro voices offered in the app. Heart and Bella are the best rated; the male voices are a little less polished. */
export const VOICES: TtsVoice[] = [
  { id: 'af_heart', name: 'Heart', gender: 'Female' },
  { id: 'af_bella', name: 'Bella', gender: 'Female' },
  { id: 'af_nicole', name: 'Nicole', gender: 'Female' },
  { id: 'am_fenrir', name: 'Fenrir', gender: 'Male' },
  { id: 'am_michael', name: 'Michael', gender: 'Male' },
  { id: 'am_puck', name: 'Puck', gender: 'Male' },
];
export const DEFAULT_VOICE = 'af_heart';
export const isVoice = (id: string): boolean => VOICES.some(v => v.id === id);
export const TTS_SPEED_MIN = 0.7;
export const TTS_SPEED_MAX = 1.4;
export const clampSpeed = (n: number): number => (Number.isFinite(n) ? Math.min(TTS_SPEED_MAX, Math.max(TTS_SPEED_MIN, n)) : 1);
