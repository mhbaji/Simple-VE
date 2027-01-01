// Semua aksi edit lewat sini. Perintah berupa data biasa supaya tombol dan
// asisten AI (tahap 10) memakai jalur yang sama.
import type { Clip, Doc, Media, Ratio, Track, TrackKind } from "../types";

export type Command =
  | { type: "addMedia"; media: Media[] }
  | { type: "addClip"; clipId: string; mediaId: string }
  | { type: "moveClip"; clipId: string; toIndex: number }
  | { type: "setTrack"; trackId: string; patch: Partial<Pick<Track, "hidden" | "muted" | "locked">> }
  | { type: "setRatio"; ratio: Ratio };

export const TRACK_KINDS: TrackKind[] = ["overlay", "video", "caption", "voiceover", "music", "sfx"];

export function emptyDoc(ratio: Ratio): Doc {
  return {
    ratio,
    media: [],
    tracks: TRACK_KINDS.map((kind) => ({
      id: kind,
      kind,
      hidden: false,
      muted: false,
      locked: false,
      clips: [],
    })),
  };
}

export const videoTrack = (doc: Doc): Track => doc.tracks.find((t) => t.kind === "video")!;

export const docDuration = (doc: Doc): number =>
  Math.max(0, ...doc.tracks.flatMap((t) => t.clips.map((c) => c.start + c.duration)));

/** Klip di track video selalu rapat: posisi mulai dihitung dari urutan. */
function pack(clips: Clip[]): Clip[] {
  let start = 0;
  return clips.map((clip) => {
    const packed = { ...clip, start };
    start += clip.duration;
    return packed;
  });
}

const withTrack = (doc: Doc, id: string, change: (t: Track) => Track): Doc => ({
  ...doc,
  tracks: doc.tracks.map((t) => (t.id === id ? change(t) : t)),
});

/** Mengembalikan dokumen yang sama jika perintah tidak mengubah apa pun. */
export function applyCommand(doc: Doc, cmd: Command): Doc {
  switch (cmd.type) {
    case "addMedia": {
      const known = new Set(doc.media.map((m) => m.path.toLowerCase()));
      const added = cmd.media.filter((m) => {
        const key = m.path.toLowerCase();
        if (known.has(key)) return false;
        known.add(key);
        return true;
      });
      return added.length ? { ...doc, media: [...doc.media, ...added] } : doc;
    }
    case "addClip": {
      const media = doc.media.find((m) => m.id === cmd.mediaId);
      const track = videoTrack(doc);
      if (!media || track.locked) return doc;
      const clip = { id: cmd.clipId, mediaId: media.id, start: 0, in: 0, duration: media.duration };
      return withTrack(doc, track.id, (t) => ({ ...t, clips: pack([...t.clips, clip]) }));
    }
    case "moveClip": {
      const track = videoTrack(doc);
      const from = track.clips.findIndex((c) => c.id === cmd.clipId);
      const to = Math.max(0, Math.min(cmd.toIndex, track.clips.length - 1));
      if (track.locked || from < 0 || from === to) return doc;
      const clips = [...track.clips];
      clips.splice(to, 0, ...clips.splice(from, 1));
      return withTrack(doc, track.id, (t) => ({ ...t, clips: pack(clips) }));
    }
    case "setTrack": {
      const track = doc.tracks.find((t) => t.id === cmd.trackId);
      const changed =
        track && Object.entries(cmd.patch).some(([k, v]) => track[k as keyof Track] !== v);
      return changed ? withTrack(doc, cmd.trackId, (t) => ({ ...t, ...cmd.patch })) : doc;
    }
    case "setRatio":
      return doc.ratio === cmd.ratio ? doc : { ...doc, ratio: cmd.ratio };
  }
}

export interface History {
  past: Doc[];
  doc: Doc;
  future: Doc[];
}

const LIMIT = 200;

export const newHistory = (doc: Doc): History => ({ past: [], doc, future: [] });

export function run(h: History, cmd: Command): History {
  const doc = applyCommand(h.doc, cmd);
  if (doc === h.doc) return h;
  return { past: [...h.past, h.doc].slice(-LIMIT), doc, future: [] };
}

export function undo(h: History): History {
  const doc = h.past.at(-1);
  return doc ? { past: h.past.slice(0, -1), doc, future: [h.doc, ...h.future] } : h;
}

export function redo(h: History): History {
  const [doc, ...future] = h.future;
  return doc ? { past: [...h.past, h.doc], doc, future } : h;
}
