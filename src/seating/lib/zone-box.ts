import type { Zone } from './schema';

export type ZoneBox = NonNullable<Zone['bbox']>;
export type ImagePoint = Pick<ZoneBox, 'x' | 'y'>;
export const defaultZoneBox: ZoneBox = { x: 0.25, y: 0.25, width: 0.5, height: 0.5 };

const minimumSide = 0.001;

function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value));
}

export function pointInImage(
  client: ImagePoint,
  rect: Pick<DOMRect, 'left' | 'top' | 'width' | 'height'>,
): ImagePoint {
  return {
    x: clamp((client.x - rect.left) / rect.width, 0, 1),
    y: clamp((client.y - rect.top) / rect.height, 0, 1),
  };
}

export function drawZoneBox(start: ImagePoint, end: ImagePoint): ZoneBox {
  return {
    x: Math.min(start.x, end.x),
    y: Math.min(start.y, end.y),
    width: Math.abs(end.x - start.x),
    height: Math.abs(end.y - start.y),
  };
}

export function setBoxCoordinate(box: ZoneBox, field: keyof ZoneBox, value: number): ZoneBox {
  const bounds = {
    x: [0, 1 - box.width],
    y: [0, 1 - box.height],
    width: [minimumSide, 1 - box.x],
    height: [minimumSide, 1 - box.y],
  } as const;
  const [min, max] = bounds[field];
  return { ...box, [field]: clamp(value, min, max) };
}
