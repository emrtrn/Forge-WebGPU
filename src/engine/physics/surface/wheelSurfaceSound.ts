export interface WheelSoundSample {
  /** The wheel's surface sound; null on a surface without one, or airborne. */
  readonly sound: string | null;
  /** wheelSurfaceFxLevels().soundVolume (0..1). */
  readonly volume: number;
  /** wheelSurfaceFxLevels().soundPitch (0 silent, else 0.75..2). */
  readonly pitch: number;
}

export interface WheelSoundVoice {
  readonly sound: string;
  /** Smoothed volume, 0..1. */
  readonly volume: number;
  /** Volume-weighted pitch of the wheels on this sound; the last value is held while fading out. */
  readonly pitch: number;
}

export interface WheelSoundChanges {
  /** Voices to start this frame (were silent, now audible). */
  readonly start: readonly WheelSoundVoice[];
  /** Voices to update. */
  readonly update: readonly WheelSoundVoice[];
  /** Sounds to stop: faded below the silence floor. */
  readonly stop: readonly string[];
}

export interface WheelSoundMixerOptions {
  /** Attack time constant in seconds. Default 0.12. */
  readonly attack?: number;
  /** Release time constant in seconds. Default 0.35. */
  readonly release?: number;
  /** Below this a voice stops / does not start. Default 0.01. */
  readonly floor?: number;
}

interface SoundState {
  volume: number;
  pitch: number;
  playing: boolean;
  wheelCount: number;
  loudest: number;
  totalVolume: number;
  weightedPitch: number;
}

export class WheelSoundMixer {
  private readonly sounds = new Map<string, SoundState>();
  private readonly attack: number;
  private readonly release: number;
  private readonly floor: number;

  constructor(options?: WheelSoundMixerOptions) {
    this.attack = options?.attack ?? 0.12;
    this.release = options?.release ?? 0.35;
    this.floor = options?.floor ?? 0.01;
  }

  /**
   * Mixes wheels per sound and advances each volume by the exact first-order response.
   * Invalid time and non-finite sample levels count as zero.
   */
  step(dtSeconds: number, wheels: readonly WheelSoundSample[]): WheelSoundChanges {
    const dt = Number.isFinite(dtSeconds) && dtSeconds > 0 ? dtSeconds : 0;
    const attack = dt === 0 ? 0 : -Math.expm1(-dt / this.attack);
    const release = dt === 0 ? 0 : -Math.expm1(-dt / this.release);
    const start: WheelSoundVoice[] = [];
    const update: WheelSoundVoice[] = [];
    const stop: string[] = [];

    for (const wheel of wheels) {
      if (wheel.sound === null || !Number.isFinite(wheel.volume) || wheel.volume <= 0) continue;
      const volume = Math.min(1, wheel.volume);
      const pitch = Number.isFinite(wheel.pitch) ? wheel.pitch : 0;
      let state = this.sounds.get(wheel.sound);
      if (!state) {
        state = { volume: 0, pitch: 0, playing: false, wheelCount: 0, loudest: 0, totalVolume: 0, weightedPitch: 0 };
        this.sounds.set(wheel.sound, state);
      }
      state.wheelCount += 1;
      state.loudest = Math.max(state.loudest, volume);
      state.totalVolume += volume;
      state.weightedPitch += volume * pitch;
    }

    for (const [sound, state] of this.sounds) {
      const target = state.wheelCount === 0 ? 0 : state.loudest * (0.6 + 0.4 * state.wheelCount / wheels.length);
      if (state.totalVolume > 0) state.pitch = state.weightedPitch / state.totalVolume;
      state.wheelCount = 0;
      state.loudest = 0;
      state.totalVolume = 0;
      state.weightedPitch = 0;

      state.volume += (target - state.volume) * (target > state.volume ? attack : release);
      const audible = state.volume > 0 && state.volume >= this.floor;
      if (audible) {
        const voice = { sound, volume: state.volume, pitch: state.pitch };
        (state.playing ? update : start).push(voice);
      } else {
        if (state.playing) stop.push(sound);
        // Preserve a quiet attack so it can accumulate across short frames.
        if (target === 0) this.sounds.delete(sound);
      }
      state.playing = audible;
    }

    return { start, update, stop };
  }

  /** Every voice playing now. */
  voices(): readonly WheelSoundVoice[] {
    const voices: WheelSoundVoice[] = [];
    for (const [sound, state] of this.sounds) {
      if (state.playing) voices.push({ sound, volume: state.volume, pitch: state.pitch });
    }
    return voices;
  }

  /** Forgets every voice and returns the sounds the caller should stop. */
  clear(): string[] {
    const sounds: string[] = [];
    for (const [sound, state] of this.sounds) {
      if (state.playing) sounds.push(sound);
    }
    this.sounds.clear();
    return sounds;
  }
}
