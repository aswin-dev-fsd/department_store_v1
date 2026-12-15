import { useRef, type KeyboardEvent, type PointerEvent } from 'react';
import { t } from '../../i18n/t';
import { PANEL_MAX, PANEL_MIN, PANEL_STEP } from './panelWidth';

interface PanelResizerProps {
  /** The total panel's width in pixels. */
  width: number;
  /** Asks for a width; the screen keeps it inside the limits. */
  onWidth: (width: number) => void;
  onReset: () => void;
}

/**
 * The edge between the bill and the total panel: drag it, or move to it with Tab and press ← →, to
 * give the bill more room; double-click puts it back. Only on screens where the two are side by
 * side. Its grab area lies over the panel's own margin, clear of the bill's scroll bar, and a mouse
 * press leaves the cursor in the scan box.
 */
export function PanelResizer({ width, onWidth, onReset }: PanelResizerProps) {
  const drag = useRef<{ startX: number; startWidth: number } | null>(null);

  const onPointerDown = (event: PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    drag.current = { startX: event.clientX, startWidth: width };
  };
  const onPointerMove = (event: PointerEvent<HTMLDivElement>) => {
    if (drag.current) onWidth(drag.current.startWidth - (event.clientX - drag.current.startX));
  };
  const endDrag = () => {
    drag.current = null;
  };

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'ArrowLeft') onWidth(width + PANEL_STEP);
    else if (event.key === 'ArrowRight') onWidth(width - PANEL_STEP);
    else return;
    event.preventDefault();
  };

  return (
    <div
      role="separator"
      aria-orientation="vertical"
      aria-label={t('billing.layout.resize')}
      aria-valuenow={width}
      aria-valuemin={PANEL_MIN}
      aria-valuemax={PANEL_MAX}
      title={t('billing.layout.resizeHint')}
      tabIndex={0}
      onMouseDown={(event) => event.preventDefault()}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={endDrag}
      onPointerCancel={endDrag}
      onDoubleClick={onReset}
      onKeyDown={onKeyDown}
      className="group absolute inset-y-0 right-[calc(var(--total-panel)-0.75rem)] z-10 w-3.5 cursor-col-resize touch-none outline-none max-lg:hidden"
    >
      <span className="absolute inset-y-0 left-0.5 w-0.5 group-hover:bg-blue-700 group-focus-visible:bg-blue-700 group-active:bg-blue-700" />
      <span className="absolute top-1/2 left-0 h-11 w-1.5 -translate-y-1/2 rounded-full bg-counter-edge group-hover:bg-blue-700 group-focus-visible:bg-blue-700 group-active:bg-blue-700" />
    </div>
  );
}
