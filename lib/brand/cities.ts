// City motifs for the 'assemble' hero: a stylized map (north up) drawn in a
// 560 × 330 box, and the colors of the city's flag. A city not listed here
// gets a plain street grid and the organization's own colors.

export interface CityMotif {
  label: string;
  /** Shoreline of a lake or coast on the map's east side, top to bottom; the water lies east of it. */
  shore?: string;
  /** Rivers, as stroked paths (main stem first). */
  rivers: string[];
  /** Diagonal avenues cutting the grid. */
  diagonals: string[];
  /** Street-grid spacing in map units. */
  grid: number;
  /** Western edge of the water at height y, so sites stay on land. */
  landRight: (y: number) => number;
  /** The flag: two stripes and its stars (count from the flag; the hero uses one star per logo piece). */
  flag: { stripe: string; star: string; starPoints: number };
  water: string;
  /** Set in small caps on the water. */
  waterLabel?: string;
}

export const MAP_W = 560;
export const MAP_H = 330;

// Chicago: the lakefront runs north–south along the east side, bulging out at
// downtown (Navy Pier); the river's main stem runs west from the lake and
// splits at Wolf Point into the North and South Branches; Milwaukee, Ogden and
// Archer cut the grid on the diagonal. Flag: two light-blue stripes, red
// six-pointed stars.
const shoreX = (y: number) => {
  if (y < 150) return 430 + 40 * Math.pow(y / 150, 1.6);          // north side, drifting east
  if (y < 160) return 500;                                           // Navy Pier
  return 470 + 70 * Math.pow((y - 160) / 170, 1.4);                  // south side, bending east
};

export const CITY_MOTIFS: Record<string, CityMotif> = {
  chicago: {
    label: 'Chicago',
    shore: 'M430 0 C 436 60, 452 118, 470 150 L 500 150 L 500 158 L 470 160 C 482 214, 506 268, 540 330',
    rivers: [
      'M470 162 L 402 160',                                          // main stem, lake to Wolf Point
      'M402 160 C 390 120, 360 92, 338 52 S 318 14, 310 0',          // North Branch
      'M402 160 C 400 186, 396 204, 386 220 S 300 286, 210 330',     // South Branch into the canal
    ],
    diagonals: [
      'M398 150 L 214 0',                                            // Milwaukee
      'M392 172 L 96 290',                                           // Ogden
      'M388 214 L 214 330',                                          // Archer
    ],
    grid: 32,
    landRight: shoreX,
    flag: { stripe: '#B3DDF2', star: '#E4002B', starPoints: 6 },
    water: '#B3DDF2',
    waterLabel: 'Lake Michigan',
  },
};

export function motifFor(city: string | null | undefined): CityMotif {
  const m = city ? CITY_MOTIFS[city.toLowerCase()] : undefined;
  if (m) return m;
  return {
    label: city ?? '',
    rivers: [], diagonals: [], grid: 32,
    landRight: () => MAP_W - 16,
    flag: { stripe: '#E6E9E8', star: '#14181A', starPoints: 5 },
    water: '#E6E9E8',
  };
}
