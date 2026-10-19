export interface PulseOscillatorDef {
  prop: string;
  a: number;
  b: number;
  /** Full period in seconds. */
  period: number;
  /** Phase offset in seconds (desyncs otherwise-identical oscillators). */
  delay: number;
  /** '' for unitless <number> vars, 'px' for <length> drift vars. */
  unit: '' | 'px';
}

export interface PulseDriverConfig {
  oscillators: PulseOscillatorDef[];
  /**
   * Hue motion driven into `--beam-hue-<id>`; null when colors are static.
   * `continuous` rotates a full 360° loop over `period` (so every palette color
   * cycles through every edge for a lively, ever-changing wash); otherwise it
   * ping-pongs between -range and +range.
   */
  hue: { prop: string; range: number; period: number; continuous?: boolean } | null;
}

