// Light and weather presets, one per mission.
import type { Mood } from '../render/renderer';
export const MOODS: Record<string, Mood> = {
  day: { sunYaw: 0.9, sunPitch: 0.9, sun: 0.74, amb: 0.42, sunCol: 0xfff6dc, shade: 0x6466a4, fog: 0xf4eedd, fogNear: 80, fogFar: 290, skyTop: 0x86bce8, skyLow: 0xdcecf4, skyTone: 0.62, paper: 0xf7f0dd, sunSprite: true, clouds: 9, weather: 'none' },
  dawn: { sunYaw: 1.9, sunPitch: 0.42, sun: 0.72, amb: 0.42, sunCol: 0xffdcae, shade: 0x6a629c, fog: 0xfaeadb, fogNear: 60, fogFar: 260, skyTop: 0xa8b8e0, skyLow: 0xf8cfa8, skyTone: 0.7, paper: 0xf9efdc, sunSprite: true, clouds: 8, cloudCol: 0xfbe0d0, weather: 'leaves' },
  sunset: { sunYaw: -2.1, sunPitch: 0.36, sun: 0.74, amb: 0.4, sunCol: 0xffbe84, shade: 0x5e4e90, fog: 0xf6dcc2, fogNear: 60, fogFar: 270, skyTop: 0x8a7cc0, skyLow: 0xf49a68, skyTone: 0.82, paper: 0xf8ead4, sunSprite: true, clouds: 9, cloudCol: 0xf6c0a0, weather: 'ash' },
  evening: { sunYaw: -1.2, sunPitch: 0.46, sun: 0.78, amb: 0.42, sunCol: 0xffd494, shade: 0x7a5a98, fog: 0xf8e2c0, fogNear: 80, fogFar: 300, skyTop: 0x7fa6d8, skyLow: 0xf8c888, skyTone: 0.7, paper: 0xf9ecd2, sunSprite: true, clouds: 5, cloudCol: 0xfbdcb8, weather: 'dust' },
  night: { sunYaw: 0.7, sunPitch: 0.95, sun: 0.4, amb: 0.3, sunCol: 0xb8ccff, shade: 0x2c3468, fog: 0x8a90b4, fogNear: 50, fogFar: 240, skyTop: 0x2c3a72, skyLow: 0x5a689c, skyTone: 1.15, paper: 0xe9e4da, line: 0x1c1a2c, moon: true, stars: true, clouds: 4, cloudCol: 0x8a94bc, weather: 'fireflies', night: true, sat: 1.05 },
  frost: { sunYaw: 0.6, sunPitch: 0.66, sun: 0.66, amb: 0.46, sunCol: 0xfff4e6, shade: 0x5e70b0, fog: 0xe9eff5, fogNear: 60, fogFar: 260, skyTop: 0x8fb8e0, skyLow: 0xe0ebf4, skyTone: 0.55, deep: 0x46598c, abyss: true, paper: 0xf6f3ea, snow: 0.85, sunSprite: true, clouds: 7, weather: 'snow' },
  blizzard: { sunYaw: 0.2, sunPitch: 0.9, sun: 0.4, amb: 0.5, sunCol: 0xe6ecf8, shade: 0x5c6a9c, fog: 0xe3e8ef, fogNear: 7, fogFar: 46, skyTop: 0xb4c2d6, skyLow: 0xdde4ec, skyTone: 0.7, deep: 0x8090b0, abyss: true, paper: 0xf3f1ea, snow: 1, clouds: 0, weather: 'blizzard' },
  cityday: { sunYaw: -0.8, sunPitch: 0.86, sun: 0.74, amb: 0.42, sunCol: 0xfff0d0, shade: 0x6c5e98, fog: 0xf4e8d2, fogNear: 70, fogFar: 270, skyTop: 0x90bce0, skyLow: 0xf0e4cc, skyTone: 0.6, paper: 0xf8efdb, sunSprite: true, clouds: 9, weather: 'none' },
};
