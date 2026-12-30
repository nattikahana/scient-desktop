import {
  createContext,
  createElement,
  useContext,
  type ComponentType,
  type HTMLAttributes,
  type Ref,
} from "react";

type FrameProps = HTMLAttributes<HTMLElement> & {
  as?: "div" | "span";
  ref?: Ref<HTMLElement>;
};
type BodyProps = Pick<FrameProps, "as" | "className" | "aria-label" | "style">;

// A standalone view needs only HTML. An editing session can provide native
// selection, drag and content bindings without exposing its document model.
function Html({ as = "div", ...props }: FrameProps) {
  return createElement(as, props);
}
export const BlockBindings = createContext<{
  frame: ComponentType<FrameProps>;
  body: ComponentType<BodyProps>;
}>({ frame: Html, body: Html });

export function VisualBlock(props: FrameProps) {
  const { frame: Frame } = useContext(BlockBindings);
  return <Frame {...props} />;
}
export function VisualBody(props: BodyProps) {
  const { body: Body } = useContext(BlockBindings);
  return <Body {...props} />;
}
