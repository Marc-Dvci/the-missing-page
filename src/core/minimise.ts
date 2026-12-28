/** Finds the lowest point of a smooth bowl (L-BFGS). The same input gives the same answer on every machine. */

/** Returns the height at `x` and writes the slope there into `slope`. */
export type Bowl = (x: Float64Array, slope: Float64Array) => number;

const dot = (a: Float64Array, b: Float64Array): number => {
  let sum = 0;
  for (let index = 0; index < a.length; index += 1) sum += a[index] * b[index];
  return sum;
};

export function minimise(size: number, bowl: Bowl, { steps = 150, flat = 1e-3, keep = 10 } = {}): Float64Array {
  let x = new Float64Array(size);
  let slope = new Float64Array(size);
  let height = bowl(x, slope);
  const past: { moved: Float64Array; turned: Float64Array; scale: number }[] = [];
  for (let step = 0; step < steps && Math.sqrt(dot(slope, slope)) > flat; step += 1) {
    // The last few moves say how the bowl curves, and so how far to go.
    const way = slope.map((value) => -value);
    const taken: number[] = [];
    for (const { moved, turned, scale } of past) {
      const by = scale * dot(moved, way);
      taken.push(by);
      for (let index = 0; index < size; index += 1) way[index] -= by * turned[index];
    }
    const [last] = past;
    const size0 = last ? 1 / (last.scale * dot(last.turned, last.turned)) : 1 / Math.sqrt(dot(slope, slope));
    for (let index = 0; index < size; index += 1) way[index] *= size0;
    for (let back = past.length - 1; back >= 0; back -= 1) {
      const { moved, turned, scale } = past[back];
      const by = taken[back] - scale * dot(turned, way);
      for (let index = 0; index < size; index += 1) way[index] += by * moved[index];
    }
    const falling = dot(slope, way);
    let stride = 1;
    let next = x;
    let nextSlope = slope;
    let nextHeight = height;
    for (let half = 0; half < 30; half += 1) {
      next = x.map((value, index) => value + stride * way[index]);
      nextSlope = new Float64Array(size);
      nextHeight = bowl(next, nextSlope);
      if (nextHeight <= height + 1e-4 * stride * falling) break;
      stride /= 2;
    }
    if (nextHeight >= height) break;
    const moved = next.map((value, index) => value - x[index]);
    const turned = nextSlope.map((value, index) => value - slope[index]);
    const curve = dot(moved, turned);
    if (curve > 1e-12) past.unshift({ moved, turned, scale: 1 / curve });
    if (past.length > keep) past.pop();
    [x, slope, height] = [next, nextSlope, nextHeight];
  }
  return x;
}
