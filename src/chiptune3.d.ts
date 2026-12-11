declare module "chiptune3" {
  export class ChiptuneJsPlayer {
    constructor(cfg?: { repeatCount?: number; stereoSeparation?: number; interpolationFilter?: number });
    context: AudioContext;
    processNode: AudioWorkletNode;
    onInitialized(h: () => void): void;
    onEnded(h: () => void): void;
    onError(h: (e: { type: string }) => void): void;
    play(buf: ArrayBuffer): void;
    stop(): void;
    pause(): void;
    unpause(): void;
    setVol(v: number): void;
  }
}
