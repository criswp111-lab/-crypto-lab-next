import { registerPlugin } from '@capacitor/core';

export type RadarConfig = {
  overbought5: boolean;
  overbought15: boolean;
  oversold5: boolean;
  oversold15: boolean;
};

type BackgroundRadarPlugin = {
  start(options: RadarConfig): Promise<void>;
  stop(): Promise<void>;
};

export const BackgroundRadar = registerPlugin<BackgroundRadarPlugin>('BackgroundRadar');
