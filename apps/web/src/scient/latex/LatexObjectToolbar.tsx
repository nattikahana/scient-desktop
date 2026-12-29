import { type ReactNode, type Ref } from "react";
import { createPortal } from "react-dom";
export function ObjectToolbar(props: {
  bar: Ref<HTMLDivElement>;
  host: Element;
  label: string;
  name: string;
  inline: boolean | undefined;
  position: string | undefined;
  children: ReactNode;
}) {
  return createPortal(
    <div
      ref={props.bar}
      role="toolbar"
      aria-label={props.label}
      data-context-name={props.name}
      data-context-position={props.position}
      data-context-presentation={props.inline ? "inline" : undefined}
      className="scient-latex-context-toolbar"
      onPointerDown={(event) => event.stopPropagation()}
      onFocusCapture={(event) => event.stopPropagation()}
      onClick={(event) => event.stopPropagation()}
    >
      {props.children}
    </div>,
    props.host,
  );
}
