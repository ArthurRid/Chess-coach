/**
 * Which part of the photo belongs to each square. A piece stands up from its
 * square, so each crop is the square's outline plus room above it for tall
 * pieces. This must stay identical to the training code (ml/prep.py): the
 * square's bounding box, 10% extra on each side, 1.3 square-heights above and
 * 0.1 below.
 */
import { boardToImage, project, type Point } from './geometry';

export const CROP_W = 48;
export const CROP_H = 96;
const UP = 1.3;

export interface CropBox {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Boxes for the 64 squares in the order a1..h1, a2..h2, ..., a8..h8. Corners are a1, h1, h8, a8 in pixels. */
export function squareBoxes(cornersA1H1H8A8: Point[]): CropBox[] {
  const h = boardToImage(cornersA1H1H8A8);
  const boxes: CropBox[] = [];
  for (let r = 0; r < 8; r++) {
    for (let f = 0; f < 8; f++) {
      const q = [
        project(h, { x: f, y: r }),
        project(h, { x: f + 1, y: r }),
        project(h, { x: f + 1, y: r + 1 }),
        project(h, { x: f, y: r + 1 }),
      ];
      const x0 = Math.min(...q.map((p) => p.x));
      const x1 = Math.max(...q.map((p) => p.x));
      const y0 = Math.min(...q.map((p) => p.y));
      const y1 = Math.max(...q.map((p) => p.y));
      const sh = y1 - y0;
      const pad = 0.1 * (x1 - x0);
      const left = Math.round(x0 - pad);
      const top = Math.round(y0 - UP * sh);
      const right = Math.round(x1 + pad);
      const bottom = Math.round(y1 + 0.1 * sh);
      boxes.push({ x: left, y: top, w: Math.max(1, right - left), h: Math.max(1, bottom - top) });
    }
  }
  return boxes;
}

/** Square name for an index 0..63 (a1 = 0, h1 = 7, a8 = 56). */
export function squareName(i: number): string {
  return 'abcdefgh'[i % 8] + String(Math.floor(i / 8) + 1);
}

/** The recogniser's 13 classes, in the order the model outputs them. */
export const CLASSES = ['P', 'R', 'N', 'B', 'Q', 'K', 'p', 'r', 'n', 'b', 'q', 'k', '.'] as const;
export type SquareClass = (typeof CLASSES)[number];
export const EMPTY = 12;

/** 0 = empty, 1 = white piece, 2 = black piece. */
export function colourOf(cls: number): 0 | 1 | 2 {
  return cls === EMPTY ? 0 : cls < 6 ? 1 : 2;
}

/** The class of every square in the starting position, a1..h8. */
export const START_CLASSES: number[] = [
  1, 2, 3, 4, 5, 3, 2, 1,
  ...Array(8).fill(0),
  ...Array(32).fill(EMPTY),
  ...Array(8).fill(6),
  7, 8, 9, 10, 11, 9, 8, 7,
];
