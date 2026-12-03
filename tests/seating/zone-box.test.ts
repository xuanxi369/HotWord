import { describe, expect, it } from 'vitest';
import { defaultZoneBox, drawZoneBox, pointInImage, setBoxCoordinate } from '../../src/seating/lib/zone-box';

describe('会场分区框坐标', () => {
  it('按图片显示尺寸换算，同一区域在不同视口保持相同位置', () => {
    const desktop = pointInImage({ x: 300, y: 100 }, { left: 100, top: 50, width: 800, height: 200 });
    const mobile = pointInImage({ x: 120, y: 75 }, { left: 20, top: 50, width: 400, height: 100 });
    expect(desktop).toEqual({ x: 0.25, y: 0.25 });
    expect(mobile).toEqual(desktop);
  });

  it('允许反向拖动，并将图外终点限制到图片边缘', () => {
    const image = { left: 10, top: 20, width: 400, height: 200 };
    const start = pointInImage({ x: 310, y: 120 }, image);
    const end = pointInImage({ x: -20, y: 60 }, image);
    expect(drawZoneBox(start, end)).toEqual({ x: 0, y: 0.2, width: 0.75, height: 0.3 });
  });

  it('移动和缩放会保留框的有效面积，且右边和下边留在图片内', () => {
    const moved = setBoxCoordinate(defaultZoneBox, 'x', 0.8);
    const resized = setBoxCoordinate(moved, 'height', 0.9);
    const narrowed = setBoxCoordinate(resized, 'width', -0.2);
    expect(moved.x + moved.width).toBe(1);
    expect(moved.width).toBe(defaultZoneBox.width);
    expect(resized.y + resized.height).toBe(1);
    expect(narrowed.width).toBeGreaterThan(0);
  });
});
