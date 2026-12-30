/** Where each page of one build begins, by workspace file and line, and the
 * revision of every file the build compiled. `key` identifies the build. */
export interface LatexBuildPageAnchors {
  readonly key: string;
  readonly pageCount: number;
  readonly anchors: readonly {
    readonly page: number;
    readonly relativePath: string;
    readonly line: number;
  }[];
  readonly sourceRevisions: Readonly<Record<string, string>>;
}

/** Page anchors of one build as offsets into an editor source, valid only for exactly `source`. */
export interface LatexSourcePageAnchors {
  readonly key: string;
  readonly source: string;
  readonly pageCount: number;
  readonly anchors: readonly { readonly page: number; readonly offset: number }[];
}
