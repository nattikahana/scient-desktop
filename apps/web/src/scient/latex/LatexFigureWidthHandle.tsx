import { useRef, useState } from "react";
import { useGT } from "gt-react";

/** Only simple relative widths have an unambiguous drag scale. Commit
 * once on release and cancel when the figure or layout changed. */
export function LatexFigureWidthHandle(props: {
  selected: boolean;
  resize: { percent: number; commit: (percent: number) => void } | null;
  alignment: string;
  above: boolean;
}) {
  const gt = useGT();
  const drag = useRef<{
    id: number;
    x: number;
    scale: number;
    apply: (percent: number) => void;
  } | null>(null);
  const [preview, setPreview] = useState<number | null>(null);
  if (!props.resize) return null;
  const { percent: value, commit } = props.resize;
  const scale = props.alignment === "center" ? 2 : props.alignment === "right" ? -1 : 1;
  const clamp = (v: number) => Math.min(100, Math.max(5, Math.round(v)));
  const apply = (v: number) => {
    if (Math.abs(v - value) > 0.001) commit(v);
  };
  const cancel = () => {
    drag.current = null;
    setPreview(null);
  };
  const shown = preview ?? Math.round(value);
  return (
    <div
      role="slider"
      tabIndex={0}
      aria-label={gt`Figure width`}
      aria-valuemin={5}
      aria-valuemax={100}
      aria-valuenow={shown}
      aria-valuetext={shown + "%"}
      data-selected={props.selected || undefined}
      className="opacity-0 group-hover/figure:opacity-100 focus:opacity-100 data-selected:opacity-100 absolute z-10 cursor-ew-resize touch-none rounded-sm border border-background bg-primary text-xs text-primary-foreground shadow-sm"
      style={{
        left: (scale === 2 ? 50 + shown / 2 : scale === -1 ? 100 - shown : shown) + "%",
        [props.above ? "bottom" : "top"]: 0,
        transform: "translateX(-50%)",
        minWidth: 14,
        minHeight: 16,
      }}
      onPointerDownCapture={(event) => {
        if (event.button !== 0 || drag.current) return;
        event.preventDefault();
        event.stopPropagation();
        const width = event.currentTarget.parentElement!.getBoundingClientRect().width;
        if (!width) return;
        event.currentTarget.focus({ preventScroll: true });
        drag.current = {
          id: event.pointerId,
          x: event.clientX,
          scale: (scale * 100) / width,
          // Keep the original document action so a stale drag cannot change a replacement figure.
          apply,
        };
        event.currentTarget.setPointerCapture(event.pointerId);
      }}
      onPointerMove={(event) => {
        const start = drag.current;
        if (start?.id === event.pointerId)
          setPreview(clamp(value + (event.clientX - start.x) * start.scale));
      }}
      onPointerUp={(event) => {
        const start = drag.current;
        if (start?.id !== event.pointerId) return;
        cancel();
        const width = event.currentTarget.parentElement!.getBoundingClientRect().width;
        if (start.scale === (scale * 100) / width && start.x !== event.clientX)
          start.apply(clamp(value + (event.clientX - start.x) * start.scale));
      }}
      onLostPointerCapture={cancel}
      onPointerCancel={cancel}
      onKeyDownCapture={(event) => {
        const step = event.shiftKey ? 5 : 1;
        const next =
          event.key === "ArrowRight" || event.key === "ArrowUp"
            ? value + step
            : event.key === "ArrowLeft" || event.key === "ArrowDown"
              ? value - step
              : event.key === "Home"
                ? 5
                : event.key === "End"
                  ? 100
                  : null;
        if (event.key === "Escape") cancel();
        if (next === null) return;
        event.preventDefault();
        event.stopPropagation();
        if (!drag.current) apply(clamp(next));
      }}
    >
      {preview === null ? "↔" : shown + "%"}
    </div>
  );
}
