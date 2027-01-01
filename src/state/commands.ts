// Semua aksi edit lewat sini. Perintah berupa data biasa supaya tombol dan
// asisten AI (tahap 10) memakai jalur yang sama.
import type { CaptionStyle, Clip, ClipProps, Doc, Media, Ratio, TextStyle, Track, TrackKind, VoicePart, Word } from "../types";
import type { Cue } from "../srt";
import { captionClips, defaultCaptionStyle, followVideo, joinWords, shiftWords, splitWords } from "./captions.ts";

export type Command =
  | { type: "addMedia"; media: Media[] }
  | { type: "relinkMedia"; media: Media }
  | { type: "addClip"; clipId: string; mediaId: string }
  | { type: "addLayer"; clipId: string; mediaId: string; time: number ; track?: "music" | "sfx" }
  | { type: "addText"; clipId: string; time: number; text: TextStyle; y: number }
  | { type: "addCaptions"; items: (Cue & { id: string; words?: Word[] })[]; replace: boolean }
  | { type: "setCaptionTime"; clipId: string; start: number; end: number }
  | { type: "mergeCaption"; clipId: string }
  | { type: "setCaptionStyle"; patch: Partial<CaptionStyle> }
  | { type: "addBlur"; clipId: string; time: number }
  | { type: "setVoiceParts"; parts: VoicePart[] }
  | { type: "addVoiceClip"; clipId: string; mediaId: string; start: number; part?: string }
  | {
      type: "placeVoice";
      time: number;
      items: { clipId: string; part: string; mediaId: string }[];
      captions: (Cue & { id: string; words?: Word[]; part: string })[];
    }
  | { type: "swapMedia"; clipId: string; mediaId: string; originalId?: string }
  | { type: "moveClip"; clipId: string; toIndex: number }
  | { type: "moveLayer"; clipId: string; start: number }
  | { type: "split"; time: number; targets: { clipId: string; newId: string }[] }
  | { type: "trim"; clipId: string; edge: "start" | "end"; time: number }
  | { type: "remove"; clipIds: string[] }
  | { type: "paste"; time: number; items: { kind: TrackKind; clip: Clip }[] }
  | { type: "duplicate"; targets: { clipId: string; newId: string }[] }
  | { type: "freeze"; time: number; ids: [string, string]; duration: number }
  | { type: "updateClips"; clipIds: string[]; patch: Partial<ClipProps> }
  | { type: "setSpeed"; clipIds: string[]; speed: number }
  | { type: "detachAudio"; targets: { clipId: string; newId: string }[] }
  | { type: "setTrack"; trackId: string; patch: Partial<Pick<Track, "hidden" | "muted" | "locked">> }
  | { type: "setRatio"; ratio: Ratio };

export const TRACK_KINDS: TrackKind[] = ["overlay", "video", "audio", "caption", "voiceover", "music", "sfx"];

export const MIN_SPEED = 0.25;
export const MAX_SPEED = 4;
/** Potongan terpendek: sekitar satu frame. */
export const MIN_CLIP = 1 / 30;
/** Lama bawaan gambar dan teks. */
export const STILL_SECONDS = 4;

export const defaultProps = (): ClipProps => ({
  volume: 1,
  muted: false,
  fadeIn: 0,
  fadeOut: 0,
  zoom: 1,
  x: 0,
  y: 0,
  rotate: 0,
  flip: false,
  crop: { left: 0, top: 0, right: 0, bottom: 0 },
  background: "color",
  color: "#000000",
  duck: true,
});

export const newClip = (id: string, mediaId: string, duration: number): Clip => ({
  ...defaultProps(),
  id,
  mediaId,
  start: 0,
  in: 0,
  duration,
  speed: 1,
  freeze: false,
});

const emptyTrack = (kind: TrackKind): Track => ({
  id: kind,
  kind,
  hidden: false,
  muted: false,
  locked: false,
  clips: [],
});

export function emptyDoc(ratio: Ratio): Doc {
  return { ratio, media: [], tracks: TRACK_KINDS.map(emptyTrack), captionStyle: defaultCaptionStyle(), voice: [] };
}

/** Lengkapi project lama yang belum punya properti baru. */
export function normalizeDoc(doc: Doc): Doc {
  return {
    ...doc,
    captionStyle: { ...defaultCaptionStyle(), ...doc.captionStyle },
    voice: doc.voice ?? [],
    media: doc.media.map((m) => ({ ...m, kind: m.kind ?? "video" })),
    tracks: TRACK_KINDS.map((kind) => {
      const track = doc.tracks.find((t) => t.kind === kind) ?? emptyTrack(kind);
      return {
        ...track,
        clips: track.clips.map((c) => ({ ...newClip(c.id, c.mediaId, c.duration), ...c })),
      };
    }),
  };
}

export const videoTrack = (doc: Doc): Track => doc.tracks.find((t) => t.kind === "video")!;

/** Lama hasil. Musik dan caption tidak memperpanjang video; kelebihannya dipotong. */
export function docDuration(doc: Doc): number {
  const ends = (tracks: Track[]) => tracks.flatMap((t) => t.clips.map((c) => c.start + c.duration));
  const others = ends(doc.tracks.filter((t) => t.kind !== "music" && t.kind !== "caption"));
  return Math.max(0, ...(others.length ? others : ends(doc.tracks)));
}

/** Klip di track video selalu rapat: posisi mulai dihitung dari urutan. */
function pack(clips: Clip[]): Clip[] {
  let start = 0;
  return clips.map((clip) => {
    const packed = clip.start === start ? clip : { ...clip, start };
    start += clip.duration;
    return packed;
  });
}

/** Ubah klip di semua track yang tidak terkunci. */
function editTracks(doc: Doc, change: (clips: Clip[], track: Track) => Clip[]): Doc {
  let changed = false;
  const tracks = doc.tracks.map((track) => {
    if (track.locked) return track;
    let clips = change(track.clips, track);
    if (clips === track.clips) return track;
    if (track.kind === "video") clips = pack(clips);
    changed = true;
    return { ...track, clips };
  });
  return changed ? { ...doc, tracks } : doc;
}

/** Seperti map, tetapi mengembalikan array asli jika tidak ada yang berubah. */
function mapClips(clips: Clip[], change: (c: Clip) => Clip | Clip[]): Clip[] {
  let changed = false;
  const out = clips.flatMap((c) => {
    const next = change(c);
    if (next !== c) changed = true;
    return next;
  });
  return changed ? out : clips;
}

/** Potong satu klip di posisi timeline; null jika posisinya di luar atau terlalu tepi. */
function cut(clip: Clip, time: number, newId: string): [Clip, Clip] | null {
  const left = time - clip.start;
  const right = clip.duration - left;
  if (left < MIN_CLIP || right < MIN_CLIP) return null;
  return [
    { ...clip, duration: left, fadeOut: 0 },
    {
      ...clip,
      id: newId,
      start: time,
      in: clip.freeze ? clip.in : clip.in + left * clip.speed,
      duration: right,
      fadeIn: 0,
      dissolve: 0,
    },
  ];
}

function patchClip(clip: Clip, patch: Partial<Clip>): Clip {
  const same = Object.entries(patch).every(
    ([k, v]) => JSON.stringify(clip[k as keyof Clip]) === JSON.stringify(v),
  );
  return same ? clip : { ...clip, ...patch };
}

/** Bagi teks menurut perbandingan waktu, di batas kata. */
function splitText(text: string, share: number): [string, string] {
  const words = splitWords(text);
  if (words.length < 2) return [text, text];
  const at = Math.max(1, Math.min(words.length - 1, Math.round(words.length * share)));
  return [words.slice(0, at).join(" "), words.slice(at).join(" ")];
}

function insertAt(track: Track, clips: Clip[], added: Clip[], time: number): Clip[] {
  if (track.kind !== "video") {
    // Klip audio bebas: pertahankan jarak antar klip yang disalin.
    const first = Math.min(...added.map((c) => c.start));
    return [...clips, ...added.map((c) => ({ ...c, start: time + c.start - first }))];
  }
  const index = clips.filter((c) => c.start + c.duration / 2 < time).length;
  return [...clips.slice(0, index), ...added, ...clips.slice(index)];
}

/** Mengembalikan dokumen yang sama jika perintah tidak mengubah apa pun. */
export function applyCommand(doc: Doc, cmd: Command): Doc {
  const next = apply(doc, cmd);
  return next === doc ? doc : followVideo(doc, next);
}

function apply(doc: Doc, cmd: Command): Doc {
  const media = (id: string) => doc.media.find((m) => m.id === id);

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
    case "relinkMedia": {
      if (!media(cmd.media.id)) return doc;
      return { ...doc, media: doc.media.map((m) => (m.id === cmd.media.id ? cmd.media : m)) };
    }
    case "addClip": {
      const source = media(cmd.mediaId);
      if (!source) return doc;
      if (source.kind !== "video") return doc;
      return editTracks(doc, (clips, t) =>
        t.kind === "video" ? [...clips, newClip(cmd.clipId, source.id, source.duration)] : clips,
      );
    }
    case "addLayer": {
      const source = media(cmd.mediaId);
      if (!source) return doc;
      const still = source.kind === "image";
      const clip: Clip = {
        ...newClip(cmd.clipId, source.id, still ? STILL_SECONDS : source.duration),
        start: Math.max(0, cmd.time),
        freeze: still,
        // B-roll video dibisukan dulu; gambar tidak memenuhi bingkai.
        muted: source.kind === "video",
        zoom: still ? 0.6 : 1,
      };
      const kind: TrackKind = source.kind === "audio" ? (cmd.track ?? "music") : "overlay";
      return editTracks(doc, (clips, t) => (t.kind === kind ? [...clips, clip] : clips));
    }
    case "addText": {
      const clip: Clip = {
        ...newClip(cmd.clipId, "", STILL_SECONDS),
        start: Math.max(0, cmd.time),
        freeze: true,
        y: cmd.y,
        text: cmd.text,
      };
      return editTracks(doc, (clips, t) => (t.kind === "overlay" ? [...clips, clip] : clips));
    }
    case "addBlur": {
      const clip: Clip = {
        ...newClip(cmd.clipId, "", STILL_SECONDS),
        start: Math.max(0, cmd.time),
        freeze: true,
        blurBox: { width: 0.3, height: 0.15 },
      };
      return editTracks(doc, (clips, t) => (t.kind === "overlay" ? [...clips, clip] : clips));
    }
    case "addCaptions": {
      const added = cmd.items.map((i) => ({
        ...newClip(i.id, "", Math.max(MIN_CLIP, i.end - i.start)),
        start: Math.max(0, i.start),
        freeze: true,
        caption: i.text,
        words: i.words,
      }));
      return editTracks(doc, (clips, t) =>
        t.kind === "caption" && (added.length || (cmd.replace && clips.length))
          ? [...(cmd.replace ? [] : clips), ...added]
          : clips,
      );
    }
    case "setCaptionTime": {
      const start = Math.max(0, cmd.start);
      return editTracks(doc, (clips, t) =>
        t.kind === "caption"
          ? mapClips(clips, (c) => {
              if (c.id !== cmd.clipId) return c;
              const duration = Math.max(MIN_CLIP, cmd.end - start);
              // Mengubah awal saja tidak menggeser ucapannya; memindahkan seluruhnya ikut.
              const resized = Math.abs(duration - c.duration) > 1e-6;
              const words = c.words && resized ? shiftWords(c.words, c.start - start) : c.words;
              return patchClip(c, { start, duration, ...(words && { words }) });
            })
          : clips,
      );
    }
    case "mergeCaption": {
      const sorted = captionClips(doc);
      const index = sorted.findIndex((c) => c.id === cmd.clipId);
      const next = sorted[index + 1];
      if (index < 0 || !next) return doc;
      const first = sorted[index];
      const end = Math.max(first.start + first.duration, next.start + next.duration);
      return editTracks(doc, (clips, t) =>
        t.kind === "caption"
          ? clips.flatMap((c) =>
              c.id === next.id ? [] : c === first ? [{ ...c, duration: end - c.start, caption: `${c.caption} ${next.caption}`,
                words: c.words && next.words ? [...c.words, ...shiftWords(next.words, next.start - c.start)] : undefined }] : [c],
            )
          : clips,
      );
    }
    case "setCaptionStyle": {
      const style = { ...doc.captionStyle, ...cmd.patch };
      return JSON.stringify(style) === JSON.stringify(doc.captionStyle) ? doc : { ...doc, captionStyle: style };
    }
    case "setVoiceParts":
      return JSON.stringify(cmd.parts) === JSON.stringify(doc.voice) ? doc : { ...doc, voice: cmd.parts };
    case "addVoiceClip": {
      const source = media(cmd.mediaId);
      if (!source) return doc;
      const clip = { ...newClip(cmd.clipId, source.id, source.duration), start: Math.max(0, cmd.start), part: cmd.part };
      return editTracks(doc, (clips, t) => (t.kind === "voiceover" ? [...clips, clip] : clips));
    }
    case "placeVoice": {
      if (doc.tracks.find((t) => t.kind === "voiceover")!.locked) return doc;
      const parts = new Set(cmd.items.map((i) => i.part));
      let start = Math.max(0, cmd.time);
      const starts = new Map<string, number>();
      const voices = cmd.items.flatMap((i) => {
        const source = media(i.mediaId);
        if (!source) return [];
        const clip = { ...newClip(i.clipId, source.id, source.duration), start, part: i.part };
        starts.set(i.part, start);
        start += source.duration;
        return [clip];
      });
      if (!voices.length) return doc;
      // Waktu caption dari naskah dihitung dari awal bagiannya.
      const captions = cmd.captions.flatMap((c) =>
        starts.has(c.part)
          ? [{ ...newClip(c.id, "", c.end - c.start), start: starts.get(c.part)! + c.start, freeze: true,
              caption: c.text, words: c.words, part: c.part }]
          : [],
      );
      // Bagian yang sudah ada di timeline diganti, tidak ditumpuk.
      return editTracks(doc, (clips, t) => {
        if (t.kind === "voiceover") return [...clips.filter((c) => !parts.has(c.part!)), ...voices];
        if (t.kind === "caption" && captions.length) return [...clips.filter((c) => !parts.has(c.part!)), ...captions];
        return clips;
      });
    }
    case "swapMedia":
      if (!media(cmd.mediaId)) return doc;
      return editTracks(doc, (clips) =>
        mapClips(clips, (c) =>
          c.id === cmd.clipId ? patchClip(c, { mediaId: cmd.mediaId, originalId: cmd.originalId }) : c,
        ),
      );
    case "moveClip":
      return editTracks(doc, (clips, t) => {
        const from = clips.findIndex((c) => c.id === cmd.clipId);
        const to = Math.max(0, Math.min(cmd.toIndex, clips.length - 1));
        if (t.kind !== "video" || from < 0 || from === to) return clips;
        const out = [...clips];
        out.splice(to, 0, ...out.splice(from, 1));
        return out;
      });
    case "moveLayer":
      return editTracks(doc, (clips, t) =>
        t.kind === "video"
          ? clips
          : mapClips(clips, (c) =>
              c.id === cmd.clipId ? patchClip(c, { start: Math.max(0, cmd.start) }) : c,
            ),
      );
    case "split":
      return editTracks(doc, (clips) =>
        mapClips(clips, (c) => {
          const target = cmd.targets.find((t) => t.clipId === c.id);
          const parts = target && cut(c, cmd.time, target.newId);
          if (!parts) return c;
          if (c.caption === undefined) return parts;
          const at = parts[0].duration;
          if (c.words && c.caption === joinWords(c.words) && c.words.length > 1) {
            // Dibagi tepat di batas kata yang paling dekat dengan titik potong.
            const count = Math.max(1, Math.min(c.words.length - 1, c.words.filter((w) => (w.start + w.end) / 2 < at).length));
            const head = c.words.slice(0, count);
            const tail = shiftWords(c.words.slice(count), -at);
            return [
              { ...parts[0], words: head, caption: joinWords(head) },
              { ...parts[1], words: tail, caption: joinWords(tail) },
            ];
          }
          const [first, second] = splitText(c.caption, at / c.duration);
          return [{ ...parts[0], words: undefined, caption: first }, { ...parts[1], words: undefined, caption: second }];
        }),
      );
    case "trim":
      return editTracks(doc, (clips, track) =>
        mapClips(clips, (c) => {
          if (c.id !== cmd.clipId) return c;
          const limit = c.freeze ? Infinity : (media(c.mediaId)?.duration ?? 0);
          if (cmd.edge === "end") {
            const max = (limit - c.in) / c.speed;
            const duration = Math.max(MIN_CLIP, Math.min(cmd.time - c.start, max));
            return patchClip(c, { duration });
          }
          // Geser titik awal: tidak boleh melewati awal file atau menghabiskan klip.
          let delta = Math.min(cmd.time - c.start, c.duration - MIN_CLIP);
          if (!c.freeze) delta = Math.max(delta, -c.in / c.speed);
          if (track.kind !== "video") delta = Math.max(delta, -c.start);
          return patchClip(c, {
            ...(c.words && { words: shiftWords(c.words, -delta) }),
            in: c.freeze ? c.in : c.in + delta * c.speed,
            duration: c.duration - delta,
            start: track.kind === "video" ? c.start : c.start + delta,
          });
        }),
      );
    case "remove":
      return editTracks(doc, (clips) => mapClips(clips, (c) => (cmd.clipIds.includes(c.id) ? [] : c)));
    case "paste":
      return editTracks(doc, (clips, track) => {
        const added = cmd.items
          .filter((i) => i.kind === track.kind && (i.clip.text || i.clip.blurBox || i.clip.caption !== undefined || media(i.clip.mediaId)))
          .map((i) => i.clip);
        return added.length ? insertAt(track, clips, added, cmd.time) : clips;
      });
    case "duplicate":
      return editTracks(doc, (clips, track) =>
        mapClips(clips, (c) => {
          const target = cmd.targets.find((t) => t.clipId === c.id);
          if (!target) return c;
          const start = track.kind === "video" ? c.start : c.start + c.duration;
          return [c, { ...c, id: target.newId, start }];
        }),
      );
    case "freeze":
      return editTracks(doc, (clips, track) => {
        if (track.kind !== "video") return clips;
        return mapClips(clips, (c) => {
          const end = c.start + c.duration;
          if (c.freeze || cmd.time < c.start || cmd.time > end) return c;
          const source = media(c.mediaId)!;
          const frame = Math.min(c.in + (cmd.time - c.start) * c.speed, source.duration - MIN_CLIP);
          const still: Clip = {
            ...c,
            id: cmd.ids[0],
            in: Math.max(0, frame),
            duration: cmd.duration,
            speed: 1,
            freeze: true,
            muted: true,
            fadeIn: 0,
            fadeOut: 0,
            dissolve: 0,
          };
          const parts = cut(c, cmd.time, cmd.ids[1]);
          if (parts) return [parts[0], still, parts[1]];
          return cmd.time - c.start < MIN_CLIP ? [still, c] : [c, still];
        });
      });
    case "updateClips":
      return editTracks(doc, (clips, track) =>
        mapClips(clips, (c) => {
          const chosen = (x?: Clip) => !!x && cmd.clipIds.includes(x.id);
          let next = chosen(c) ? patchClip(c, cmd.patch) : c;
          if (track.kind !== "video") return next;
          // Fade dan cross dissolve di satu sambungan saling menggantikan: yang terakhir dipilih berlaku.
          const i = clips.indexOf(c);
          const { dissolve, fadeIn, fadeOut } = cmd.patch;
          if (dissolve) {
            if (chosen(c) && i > 0) next = patchClip(next, { fadeIn: 0 });
            if (chosen(clips[i + 1])) next = patchClip(next, { fadeOut: 0 });
          }
          if (fadeIn && chosen(c) && next.dissolve) next = patchClip(next, { dissolve: 0 });
          if (fadeOut && chosen(clips[i - 1]) && next.dissolve) next = patchClip(next, { dissolve: 0 });
          return next;
        }),
      );
    case "setSpeed": {
      const speed = Math.max(MIN_SPEED, Math.min(cmd.speed, MAX_SPEED));
      return editTracks(doc, (clips) =>
        mapClips(clips, (c) =>
          cmd.clipIds.includes(c.id) && !c.freeze && c.speed !== speed
            ? { ...c, speed, duration: (c.duration * c.speed) / speed }
            : c,
        ),
      );
    }
    case "detachAudio": {
      if (videoTrack(doc).locked || doc.tracks.find((t) => t.kind === "audio")!.locked) return doc;
      const sources = videoTrack(doc).clips.flatMap((c) => {
        const target = cmd.targets.find((t) => t.clipId === c.id);
        const usable = target && !c.muted && !c.freeze && media(c.mediaId)?.hasAudio;
        return usable ? [{ clip: c, id: target.newId }] : [];
      });
      if (!sources.length) return doc;
      return editTracks(doc, (clips, track) => {
        if (track.kind === "audio") {
          return [...clips, ...sources.map((s) => ({ ...s.clip, id: s.id }))];
        }
        return mapClips(clips, (c) =>
          sources.some((s) => s.clip.id === c.id) ? { ...c, muted: true } : c,
        );
      });
    }
    case "setTrack": {
      const track = doc.tracks.find((t) => t.id === cmd.trackId);
      const changed =
        track && Object.entries(cmd.patch).some(([k, v]) => track[k as keyof Track] !== v);
      if (!changed) return doc;
      return { ...doc, tracks: doc.tracks.map((t) => (t === track ? { ...t, ...cmd.patch } : t)) };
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

/** `merge` menggabungkan dengan langkah sebelumnya (misalnya geseran slider). */
export function run(h: History, cmd: Command, merge = false): History {
  const doc = applyCommand(h.doc, cmd);
  if (doc === h.doc) return h;
  const past = merge && h.past.length ? h.past : [...h.past, h.doc].slice(-LIMIT);
  return { past, doc, future: [] };
}

export function undo(h: History): History {
  const doc = h.past.at(-1);
  return doc ? { past: h.past.slice(0, -1), doc, future: [h.doc, ...h.future] } : h;
}

export function redo(h: History): History {
  const [doc, ...future] = h.future;
  return doc ? { past: [...h.past, h.doc], doc, future } : h;
}
