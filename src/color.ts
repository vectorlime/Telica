/** Mix two 0xRRGGBB colours: k = 0 gives a, 1 gives b. */
export function lerpColor(a: number, b: number, k: number): number {
  k = Math.max(0, Math.min(1, k));
  const ch = (s: number) => [(a >> s) & 255, (b >> s) & 255];
  const mix = (s: number) => {
    const [x, y] = ch(s);
    return Math.round(x + (y - x) * k) << s;
  };
  return mix(16) | mix(8) | mix(0);
}
