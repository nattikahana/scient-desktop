import { bindScientex } from "@scientfactory/scientex-integration";
import { mapVisualProjectRange, type VisualProjectSource } from "../latexProjectRanges";

export const createInkSession = bindScientex<VisualProjectSource>(mapVisualProjectRange);
