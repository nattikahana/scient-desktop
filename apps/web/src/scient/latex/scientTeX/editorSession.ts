import { type JournalOffer } from "../visualTypingJournal";
import { type LatexVisualDocument } from "../latexVisualDocument";
import type { LatexVisualEditorProps } from "../LatexVisualEditor";

export type SessionProps = LatexVisualEditorProps & {
  initialProjection: LatexVisualDocument;
  journalOffer: JournalOffer | undefined;
  onJournalResolved: () => void;
};
export type DraftReporter = (id: string, pending: boolean, cell?: HTMLElement) => void;
