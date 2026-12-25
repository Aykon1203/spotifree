export type EqPresetId =
  | 'flat'
  | 'bass'
  | 'vocal'
  | 'pop'
  | 'rock'
  | 'electronic'
  | 'acoustic'
  | 'late-night'
  | 'custom';

export interface EqBandSpec {
  freq: number;
  label: string;
  type: BiquadFilterType;
}

export interface EqPreset {
  id: Exclude<EqPresetId, 'custom'>;
  label: string;
  gains: [number, number, number, number, number];
}

export const EQ_BANDS: EqBandSpec[] = [
  { freq: 60, label: '60 Hz', type: 'lowshelf' },
  { freq: 230, label: '230 Hz', type: 'peaking' },
  { freq: 910, label: '910 Hz', type: 'peaking' },
  { freq: 3600, label: '3.6 kHz', type: 'peaking' },
  { freq: 14000, label: '14 kHz', type: 'highshelf' },
];

export const EQ_PRESETS: EqPreset[] = [
  { id: 'flat', label: 'Flat', gains: [0, 0, 0, 0, 0] },
  { id: 'bass', label: 'Bass Boost', gains: [6.5, 4, 0, -0.5, 0.5] },
  { id: 'vocal', label: 'Vocal', gains: [-2, 0.5, 4.5, 3.5, 1] },
  { id: 'pop', label: 'Pop', gains: [1.5, 3, 2, 1.5, 2.5] },
  { id: 'rock', label: 'Rock', gains: [4.5, 2, -1, 3, 4.5] },
  { id: 'electronic', label: 'Electronic', gains: [5.5, 2.5, -1.5, 2.5, 5] },
  { id: 'acoustic', label: 'Acoustic', gains: [2.5, 1.5, 1, 2.5, 3] },
  { id: 'late-night', label: 'Late Night', gains: [-3, 1, 2.5, 1.5, -2] },
];

export function clampEqGain(db: number): number {
  if (!Number.isFinite(db)) return 0;
  return Math.max(-12, Math.min(12, Math.round(db * 2) / 2));
}

export function getPresetGains(id: EqPresetId): [number, number, number, number, number] {
  const found = EQ_PRESETS.find((p) => p.id === id);
  return found ? [...found.gains] : [0, 0, 0, 0, 0];
}
