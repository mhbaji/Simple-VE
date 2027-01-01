import { formatSrt } from "./srt";
import { captionClips } from "./state/captions";
import { docDuration } from "./state/commands";
import type { Doc } from "./types";

/** Isi SRT dari caption di timeline, dipotong di akhir video; "" jika tidak ada. */
export function captionSrt(doc: Doc): string {
  const end = docDuration(doc);
  return formatSrt(
    captionClips(doc)
      .filter((c) => c.caption?.trim() && c.start < end)
      .map((c) => ({ start: c.start, end: Math.min(end, c.start + c.duration), text: c.caption!.trim() })),
  );
}
