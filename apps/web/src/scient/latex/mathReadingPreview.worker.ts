import { compileFormula } from "./scientTeX/formula";
import type { MathPreviewContext, MathPreviewRequest } from "./mathReadingPreviewProtocol";

const contexts = new Map<number, MathPreviewContext>();

self.addEventListener("message", (event: MessageEvent<MathPreviewRequest>) => {
  const { id, source, display, contextId, context } = event.data;
  if (event.data.resetContexts) contexts.clear();
  if (context) contexts.set(contextId, context);
  const current = contexts.get(contextId);
  send({ id, markup: current ? compileFormula(source, display, current) : null });
});
function send(message: unknown) {
  (
    self as unknown as { postMessage: (value: unknown, transfer: Transferable[]) => void }
  ).postMessage(message, []);
}
send({ ready: true });
