import { SessionContent, SessionSlot } from "./SessionSlot";
import { ProtectedInline } from "../LatexSourcePiece";
import { NodeSelection } from "@tiptap/pm/state";
import { type NodeViewProps } from "@tiptap/react";
import {
  createContext,
  type ReactNode,
  useId,
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
  useSyncExternalStore,
} from "react";
import { LATEX_SOURCE_PIECE_EDIT_EVENT } from "../latexSourcePieces";

export const LatexSourcePieceContext = createContext<{
  readonly revealTitle: () => void;
  readonly reveal: (position: number, original: string) => void;
  readonly open: (position: number, original: string) => boolean;
} | null>(null);

function useNodePosition(editor: NodeViewProps["editor"], getPos: () => number | undefined) {
  const read = () => {
    try {
      return getPos();
    } catch {
      return undefined;
    }
  };
  const subscribe = (changed: () => void) => {
    editor.on("transaction", changed);
    return () => {
      editor.off("transaction", changed);
    };
  };
  return useSyncExternalStore(subscribe, read, read);
}

export function LatexSourcePieceView({
  node,
  editor,
  getPos,
  selected,
  preview,
}: Pick<NodeViewProps, "node" | "editor" | "getPos" | "selected"> & { preview?: ReactNode }) {
  const id = useId();
  const pieces = useContext(LatexSourcePieceContext);
  const raw = String(node.attrs.raw ?? "");
  const chip = useRef<HTMLSpanElement>(null);
  const position = useNodePosition(editor, getPos);
  const openSource = () => {
    if (
      typeof position === "number" &&
      !editor.isDestroyed &&
      editor.state.doc.nodeAt(position) === node
    )
      pieces?.open(position, raw);
  };
  const openRef = useRef(openSource);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- keeps a ref mirroring the open callback for the keyboard command to call
  useLayoutEffect(() => {
    openRef.current = openSource;
  });
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- listens for the keyboard command that opens this chip's source
  useEffect(() => {
    const element = chip.current;
    const edit = () => openRef.current();
    element?.addEventListener(LATEX_SOURCE_PIECE_EDIT_EVENT, edit);
    return () => element?.removeEventListener(LATEX_SOURCE_PIECE_EDIT_EVENT, edit);
  }, []);
  return (
    <SessionContent value={[preview]}>
      <ProtectedInline
        id={id}
        chip={chip}
        preview={preview ? <SessionSlot /> : undefined}
        selected={selected}
        drawingTable={node.attrs.linkText === "drawing-table"}
        select={() => {
          if (
            !editor.isDestroyed &&
            typeof position === "number" &&
            !selected &&
            editor.state.doc.nodeAt(position) === node
          )
            editor.view.dispatch(
              editor.state.tr.setSelection(NodeSelection.create(editor.state.doc, position)),
            );
        }}
        edit={openSource}
        reveal={(requested) => {
          if (
            requested === id &&
            typeof position === "number" &&
            !editor.isDestroyed &&
            editor.state.doc.nodeAt(position) === node
          )
            pieces?.reveal(position, raw);
        }}
      />
    </SessionContent>
  );
}
