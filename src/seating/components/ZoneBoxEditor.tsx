import { useRef, useState, type PointerEvent } from 'react';
import {
  defaultZoneBox,
  drawZoneBox,
  pointInImage,
  setBoxCoordinate,
  type ImagePoint,
  type ZoneBox,
} from '../lib/zone-box';

type BoxDrag = {
  pointerId: number;
  start: ImagePoint;
} & ({ mode: 'draw' } | { mode: 'move' | 'resize'; box: ZoneBox });

const coordinates = [
  ['x', '左侧位置（%）'],
  ['y', '上方位置（%）'],
  ['width', '框宽（%）'],
  ['height', '框高（%）'],
] as const;

function boxAt(drag: BoxDrag, end: ImagePoint) {
  if (drag.mode === 'draw') return drawZoneBox(drag.start, end);
  const dx = end.x - drag.start.x;
  const dy = end.y - drag.start.y;
  const { box } = drag;
  return drag.mode === 'move'
    ? setBoxCoordinate(setBoxCoordinate(box, 'x', box.x + dx), 'y', box.y + dy)
    : setBoxCoordinate(setBoxCoordinate(box, 'width', box.width + dx), 'height', box.height + dy);
}

function CoordinateInput({
  label,
  value,
  onChange,
}: {
  label: string;
  value: number;
  onChange: (value: number) => void;
}) {
  const [entry, setEntry] = useState<string | null>(null);
  return (
    <label>
      {label}
      <input
        type="number"
        min="0"
        max="100"
        step="0.1"
        value={entry ?? Number((value * 100).toFixed(2))}
        onChange={(event) => setEntry(event.currentTarget.value)}
        onBlur={(event) => {
          const { valueAsNumber } = event.currentTarget;
          if (entry !== null && Number.isFinite(valueAsNumber)) onChange(valueAsNumber / 100);
          setEntry(null);
        }}
        onKeyDown={(event) => {
          if (event.key === 'Enter') event.currentTarget.blur();
        }}
      />
    </label>
  );
}

export function ZoneBoxEditor({
  id,
  image,
  box,
  onChange,
}: {
  id: string;
  image: string;
  box: ZoneBox | null;
  onChange: (box: ZoneBox | null) => void;
}) {
  const drag = useRef<BoxDrag | null>(null);
  const [preview, setPreview] = useState<ZoneBox | null>(null);
  const shown = preview ?? box;

  function startDrag(event: PointerEvent<HTMLDivElement>) {
    if (event.button !== 0 || drag.current) return;
    const rect = event.currentTarget.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) return;
    const start = pointInImage({ x: event.clientX, y: event.clientY }, rect);
    const pointerId = event.pointerId;
    const target = event.target as HTMLElement;
    const targetMode = target.dataset.boxDrag;
    drag.current =
      box && (targetMode === 'move' || targetMode === 'resize')
        ? { pointerId, start, box, mode: targetMode }
        : { pointerId, start, mode: 'draw' };
    event.currentTarget.setPointerCapture(pointerId);
  }

  function updateDrag(event: PointerEvent<HTMLDivElement>, finished = false) {
    const active = drag.current;
    if (!active || active.pointerId !== event.pointerId) return;
    const rect = event.currentTarget.getBoundingClientRect();
    const point = pointInImage({ x: event.clientX, y: event.clientY }, rect);
    const next = boxAt(active, point);
    if (!finished) {
      setPreview(next);
      return;
    }
    cancelDrag(event);
    const dx = Math.abs(point.x - active.start.x) * rect.width;
    const dy = Math.abs(point.y - active.start.y) * rect.height;
    if (active.mode === 'draw' ? dx >= 4 && dy >= 4 : dx >= 1 || dy >= 1) onChange(next);
  }

  function cancelDrag(event: PointerEvent<HTMLDivElement>) {
    if (drag.current?.pointerId !== event.pointerId) return;
    drag.current = null;
    setPreview(null);
  }

  return (
    <div className="mapping-box-editor" id={id}>
      <div className="mapping-box-toolbar">
        <p>在框外拖动可重新框选，拖动框内可移动，拖动右下角可缩放。</p>
        <button
          className="secondary-btn"
          type="button"
          onClick={() => onChange(box ? null : defaultZoneBox)}
        >
          {box ? '清除分区框' : '添加分区框'}
        </button>
      </div>
      <div
        className="mapping-box-image"
        onPointerDown={startDrag}
        onPointerMove={updateDrag}
        onPointerUp={(event) => updateDrag(event, true)}
        onPointerCancel={cancelDrag}
        onLostPointerCapture={cancelDrag}
      >
        <img src={image} alt="会场座次图，用于校正分区框" draggable={false} />
        {shown && (
          <div
            className="mapping-box-outline"
            data-box-drag="move"
            aria-hidden="true"
            style={{
              left: shown.x * 100 + '%',
              top: shown.y * 100 + '%',
              width: shown.width * 100 + '%',
              height: shown.height * 100 + '%',
            }}
          >
            <span data-box-drag="resize" />
          </div>
        )}
      </div>
      {box && (
        <div className="mapping-box-coordinates">
          {coordinates.map(([field, label]) => (
            <CoordinateInput
              key={field}
              label={label}
              value={box[field]}
              onChange={(value) => onChange(setBoxCoordinate(box, field, value))}
            />
          ))}
        </div>
      )}
    </div>
  );
}
