# Native podcasts from project material

Status: proposal for review.

Scient users can collect papers in Sources and keep notes and manuscripts in
Files. A podcast would give them a short research briefing they can listen to
away from the document view and verify later in a source-linked transcript.

## Workflow

- In Files, open a project folder's context menu and choose **Create podcast…**.
  In Sources, start with the selected records or explicitly choose the entire
  project Library. Both actions open the same dialog.
- Review the candidate inputs and remove any that should be left out. Start with
  PDFs with extractable text, Markdown, and plain text. For Sources records, use
  the selected PDF attachment when available and label abstract-only inputs.
  Show unreadable, unsupported, or omitted items and the reason before starting.
- Give an optional focus such as “Where do these papers disagree?” Default to a
  short, single-narrator briefing. Before generating, show which providers will
  receive source excerpts and which will receive the narration script.
- Close the dialog and keep working. Show progress and cancellation in the
  project. On completion, open the MP3 in the existing file preview and offer
  the companion Markdown transcript. Save both as project files.

## Ownership

Scient owns the input list and the output files. [Sources](../user/sources.md)
provides canonical source and attachment IDs. Files provides project-relative
paths. Resolve both on the environment server that owns the project. An
[extension](../user/extensions.md) can prototype the workflow from a thread or
supply a provider integration. The native entry points give users the same
selection, review, and playback experience either way.

Freeze the confirmed input list for each run. Resolve only those approved
inputs, confine folder reads to the project, and apply explicit bounds to file
count, bytes, and extracted text before asking a provider to draft. Show any
limits during input review, including when an entire Library exceeds them.
Treat source text as data for drafting. Give the drafting model opaque source
and excerpt IDs. Resolve returned IDs against the approved list before writing
transcript links. Include PDF page numbers where extraction supplies them.
Preserve differences between studies and qualify claims drawn from abstracts.

Use a server-side generation workflow, with a configured text provider for the
draft and a separate speech adapter. Support one speech backend initially. Pass
the spoken script to synthesis and keep the citation metadata in the
transcript. Keep extraction and generation off the UI thread. Save the
transcript before requesting audio, and let users retry failed synthesis from
the saved script. Publish the MP3 only once complete and give each run a unique
output location.

## First implementation acceptance criteria

- A folder with a PDF and Markdown notes and a Sources selection with a PDF and
  an abstract-only record both reach the same review dialog and produce two
  readable project files.
- Only confirmed inputs reach the drafting provider. Unsupported and omitted
  material is visible before generation, and the transcript shows which
  citations came from abstracts.
- Transcript links resolve to the selected material, including a PDF page where
  one is recorded. A generated or unknown source ID cannot produce a link.
- Chat remains responsive during generation. Cancelling leaves no partial MP3.
  A speech error leaves a usable transcript and retrying does not redraft it.
- The MP3 can be reopened from Files through the
  [existing audio preview](../user/file-previews.md).

Choose the initial speech backend and credential setup during implementation
review. Two-host dialogue, OCR, feeds, and publishing can follow after the
single-narrator workflow is validated.
