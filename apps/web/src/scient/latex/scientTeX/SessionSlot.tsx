import { createContext, useContext, type ReactNode } from "react";

// An element can carry the full document in its props, even when its type
// is ReactNode. Keep those elements on the adapter side of the view.
export const SessionContent = createContext<readonly ReactNode[]>([]);
export function SessionSlot({ index = 0 }: { index?: number }) {
  return useContext(SessionContent)[index];
}
