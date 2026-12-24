/** Halftone pictures in `static/art/`, twice as large as they are shown. */
const SIZES = {
  still: [188, 200],
  'still-large': [310, 330],
  shop: [306, 310],
  clock: [219, 300],
  basket: [250, 248],
  lens: [96, 96],
} as const;

export function Art({ name }: { name: keyof typeof SIZES }) {
  const [width, height] = SIZES[name];
  return <img class="art" src={`art/${name}.png`} alt="" width={width} height={height} />;
}
