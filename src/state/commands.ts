// Semua aksi edit lewat sini. Perintah berupa data biasa supaya tombol dan
// asisten AI (tahap 10) memakai jalur yang sama.
import type { CaptionStyle, Clip, ClipProps, Doc, Media, Ratio, TextStyle, Track, TrackKind, VoicePart, Word } from "../types";
import type { Cue } from "../srt";
import { captionClips, defaultCaptionStyle, followAudio, joinWords, shiftWords, splitWords } from "./captions.ts";
import { followLinks, freeTrack, isLegacy, migrateTracks, newTrack, partnerOf, visualOf } from "./tracks.ts";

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
  | { type: "moveLayer"; clipId: string; start: number; trackId?: string }
  | { type: "split"; time: number; targets: { clipId: string; newId: string }[] }
  | { type: "trim"; clipId: string; edge: "start" | "end"; time: number }
  | { type: "remove"; clipIds: string[] }
  | { type: "paste"; time: number; items: { trackId?: string; kind: TrackKind; clip: Clip }[] }
  | { type: "duplicate"; targets: { clipId: string; newId: string }[] }
  | { type: "freeze"; time: number; ids: [string, string]; duration: number }
  | { type: "updateClips"; clipIds: string[]; patch: Partial<ClipProps> }
  | { type: "setSpeed"; clipIds: string[]; speed: number }
  | { type: "unlink"; clipIds: string[] }
  | { type: "addTrack"; kind: TrackKind; id: string }
  | { type: "removeTrack"; trackId: string }
  | { type: "setTrack"; trackId: string; patch: Partial<Pick<Track, "hidden" | "muted" | "locked">> }
  | { type: "setRatio"; ratio: Ratio };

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

export function emptyDoc(ratio: Ratio): Doc {
  // Urutan array = urutan di timeline, dari atas ke bawah.
  const tracks = [newTrack("g2", "visual"), { ...newTrack("g1", "visual"), main: true }, newTrack("a1", "audio")];
  return { ratio, media: [], tracks, captionStyle: defaultCaptionStyle(), voice: [] };
}

/** Lengkapi project lama yang belum punya properti baru. */
export function normalizeDoc(doc: Doc): Doc {
  const complete = {
    ...doc,
    captionStyle: { ...defaultCaptionStyle(), ...doc.captionStyle },
    voice: doc.voice ?? [],
    media: doc.media.map((m) => ({ ...m, kind: m.kind ?? "video" })),
    tracks: doc.tracks.map((track) => ({
      ...track,
      clips: track.clips.map((c) => ({ ...newClip(c.id, c.mediaId, c.duration), ...c })),
    })),
  };
  return isLegacy(complete) ? { ...complete, tracks: migrateTracks(complete) } : complete;
}

export const videoTrack = (doc: Doc): Track => doc.tracks.find((t) => t.main)!;

/** Lama hasil. Musik dan caption tidak memperpanjang video; kelebihannya dipotong. */
export function docDuration(doc: Doc): number {
  const clips = doc.tracks.flatMap((t) => t.clips);
  const others = clips.filter((c) => c.role !== "music" && c.caption === undefined);
  return Math.max(0, ...(others.length ? others : clips).map((c) => c.start + c.duration));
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
    if (track.main) clips = pack(clips);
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
  if (!track.main) {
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
  return next === doc ? doc : followAudio(doc, followLinks(next));
}

/** Perintah pada suara berpasangan dijalankan pada gambarnya; suaranya lalu mengikuti. */
const toVisual = (doc: Doc, id: string) => visualOf(doc, id)?.id ?? id;

/** Taruh klip di baris bebas yang kosong pada waktunya, atau baris baru. */
function place(doc: Doc, kind: TrackKind, clips: Clip[], prefer?: (t: Track) => boolean): Doc {
  if (!clips.length) return doc;
  const start = Math.min(...clips.map((c) => c.start));
  const end = Math.max(...clips.map((c) => c.start + c.duration));
  const preferred = prefer && doc.tracks.find((t) => t.kind === kind && !t.main && !t.locked && prefer(t));
  const { tracks, trackId } = preferred
    ? { tracks: doc.tracks, trackId: preferred.id }
    : freeTrack(doc.tracks, kind, start, end, `baris-${clips[0].id}`, clips[0].caption !== undefined);
  return { ...doc, tracks: tracks.map((t) => (t.id === trackId ? { ...t, clips: [...t.clips, ...clips] } : t)) };
}

/** Video masuk sebagai dua klip: gambar (bisu) dan suara yang berpasangan. */
function split2(clip: Clip, source: Media | undefined): { picture: Clip; sound: Clip[] } {
  if (source?.kind !== "video" || !source.hasAudio) return { picture: clip, sound: [] };
  return {
    picture: { ...clip, muted: true, link: clip.id },
    sound: [{ ...clip, id: `${clip.id}-suara`, link: clip.id }],
  };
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
      if (source?.kind !== "video" || videoTrack(doc).locked) return doc;
      const { picture, sound } = split2(newClip(cmd.clipId, source.id, source.duration), source);
      const next = editTracks(doc, (clips, t) => (t.main ? [...clips, picture] : clips));
      // Posisi suaranya disamakan oleh followLinks setelah baris utama dirapatkan.
      const start = videoTrack(next).clips.at(-1)!.start;
      return place(next, "audio", sound.map((c) => ({ ...c, start })));
    }
    case "addLayer": {
      const source = media(cmd.mediaId);
      if (!source) return doc;
      const still = source.kind === "image";
      const clip: Clip = {
        ...newClip(cmd.clipId, source.id, still ? STILL_SECONDS : source.duration),
        start: Math.max(0, cmd.time),
        freeze: still,
        // Gambar tidak memenuhi bingkai.
        zoom: still ? 0.6 : 1,
      };
      if (source.kind === "audio") {
        return place(doc, "audio", [{ ...clip, role: cmd.track ?? "music" }]);
      }
      // Suara B-roll dibisukan dulu.
      const { picture, sound } = split2({ ...clip, muted: source.kind === "video" }, source);
      return place(place(doc, "visual", [picture]), "audio", sound);
    }
    case "addText": {
      const clip: Clip = {
        ...newClip(cmd.clipId, "", STILL_SECONDS),
        start: Math.max(0, cmd.time),
        freeze: true,
        y: cmd.y,
        text: cmd.text,
      };
      return place(doc, "visual", [clip]);
    }
    case "addBlur": {
      const clip: Clip = {
        ...newClip(cmd.clipId, "", STILL_SECONDS),
        start: Math.max(0, cmd.time),
        freeze: true,
        blurBox: { width: 0.3, height: 0.15 },
      };
      return place(doc, "visual", [clip]);
    }
    case "addCaptions": {
      const added = cmd.items.map((i) => ({
        ...newClip(i.id, "", Math.max(MIN_CLIP, i.end - i.start)),
        start: Math.max(0, i.start),
        freeze: true,
        caption: i.text,
        words: i.words,
      }));
      const row = doc.tracks.find((t) => t.clips.some((c) => c.caption !== undefined));
      if (row?.locked) return doc;
      const base = cmd.replace
        ? editTracks(doc, (clips) => mapClips(clips, (c) => (c.caption !== undefined ? [] : c)))
        : doc;
      return place(base, "visual", added, (t) => t.id === row?.id);
    }
    case "setCaptionTime": {
      const start = Math.max(0, cmd.start);
      return editTracks(doc, (clips) =>
        mapClips(clips, (c) => {
              if (c.id !== cmd.clipId || c.caption === undefined) return c;
              const duration = Math.max(MIN_CLIP, cmd.end - start);
              // Mengubah awal saja tidak menggeser ucapannya; memindahkan seluruhnya ikut.
              const resized = Math.abs(duration - c.duration) > 1e-6;
              const words = c.words && resized ? shiftWords(c.words, c.start - start) : c.words;
              return patchClip(c, { start, duration, ...(words && { words }) });
        }),
      );
    }
    case "mergeCaption": {
      const sorted = captionClips(doc);
      const index = sorted.findIndex((c) => c.id === cmd.clipId);
      const next = sorted[index + 1];
      if (index < 0 || !next) return doc;
      const first = sorted[index];
      const end = Math.max(first.start + first.duration, next.start + next.duration);
      return editTracks(doc, (clips) =>
        mapClips(clips, (c) =>
          c.id === next.id ? [] : c.id !== first.id ? c : { ...c, duration: end - c.start, caption: `${c.caption} ${next.caption}`,
            words: c.words && next.words ? [...c.words, ...shiftWords(next.words, next.start - c.start)] : undefined },
        ),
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
      return place(doc, "audio", [clip]);
    }
    case "placeVoice": {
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
      const voiceRow = doc.tracks.find((t) => t.kind === "audio" && t.clips.some((c) => c.part))?.id;
      const captionRow = doc.tracks.find((t) => t.clips.some((c) => c.caption !== undefined))?.id;
      const cleared = editTracks(doc, (clips, t) =>
        mapClips(clips, (c) =>
          c.part && parts.has(c.part) && (t.kind === "audio" || captions.length) ? [] : c,
        ),
      );
      const voiced = place(cleared, "audio", voices, (t) => t.id === voiceRow);
      return place(voiced, "visual", captions, (t) => t.id === captionRow);
    }
    case "swapMedia": {
      if (!media(cmd.mediaId)) return doc;
      // Suara yang dibersihkan dipasang di klip suaranya.
      const target = partnerOf(doc, cmd.clipId)?.id ?? cmd.clipId;
      return editTracks(doc, (clips) =>
        mapClips(clips, (c) =>
          c.id === target ? patchClip(c, { mediaId: cmd.mediaId, originalId: cmd.originalId }) : c,
        ),
      );
    }
    case "moveClip":
      return editTracks(doc, (clips, t) => {
        const from = clips.findIndex((c) => c.id === toVisual(doc, cmd.clipId));
        const to = Math.max(0, Math.min(cmd.toIndex, clips.length - 1));
        if (!t.main || from < 0 || from === to) return clips;
        const out = [...clips];
        out.splice(to, 0, ...out.splice(from, 1));
        return out;
      });
    case "moveLayer": {
      const id = toVisual(doc, cmd.clipId);
      // Suara pasangan boleh pindah ke baris audio lain; waktunya tetap mengikuti gambar.
      let base = doc;
      let trackId = cmd.trackId;
      if (id !== cmd.clipId) {
        base = moveRow(doc, cmd.clipId, trackId);
        trackId = undefined;
      }
      const from = base.tracks.find((t) => t.clips.some((c) => c.id === id));
      const clip = from?.clips.find((c) => c.id === id);
      if (!from || !clip || from.locked) return base;
      const moved = patchClip(clip, { start: Math.max(0, cmd.start) });
      const to = base.tracks.find((t) => t.id === trackId) ?? from;
      if (to === from) {
        return from.main ? base : editTracks(base, (clips, t) => (t === from ? mapClips(clips, (c) => (c === clip ? moved : c)) : clips));
      }
      if (to.locked || to.kind !== from.kind) return base;
      // Baris utama hanya menerima video.
      if (to.main && (media(clip.mediaId)?.kind !== "video" || clip.text || clip.blurBox)) return base;
      return editTracks(base, (clips, t) => {
        if (t === from) return clips.filter((c) => c !== clip);
        if (t !== to) return clips;
        return t.main ? insertAt(t, clips, [moved], moved.start) : [...clips, moved];
      });
    }
    case "split": {
      const targets = cmd.targets.map((t) => ({ ...t, clipId: toVisual(doc, t.clipId) }));
      const halves: [string, string][] = [];
      const next = editTracks(doc, (clips) =>
        mapClips(clips, (c) => {
          const target = targets.find((t) => t.clipId === c.id);
          const parts = target && cut(c, cmd.time, target.newId);
          if (!parts) return c;
          if (c.link) {
            parts[1] = { ...parts[1], link: target.newId };
            halves.push([c.link, target.newId]);
          }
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
      return addPartners(next, halves);
    }
    case "trim": {
      const id = toVisual(doc, cmd.clipId);
      return editTracks(doc, (clips, track) =>
        mapClips(clips, (c) => {
          if (c.id !== id) return c;
          const limit = c.freeze ? Infinity : (media(c.mediaId)?.duration ?? 0);
          if (cmd.edge === "end") {
            const max = (limit - c.in) / c.speed;
            const duration = Math.max(MIN_CLIP, Math.min(cmd.time - c.start, max));
            return patchClip(c, { duration });
          }
          // Geser titik awal: tidak boleh melewati awal file atau menghabiskan klip.
          let delta = Math.min(cmd.time - c.start, c.duration - MIN_CLIP);
          if (!c.freeze) delta = Math.max(delta, -c.in / c.speed);
          if (!track.main) delta = Math.max(delta, -c.start);
          return patchClip(c, {
            ...(c.words && { words: shiftWords(c.words, -delta) }),
            in: c.freeze ? c.in : c.in + delta * c.speed,
            duration: c.duration - delta,
            start: track.main ? c.start : c.start + delta,
          });
        }),
      );
    }
    case "remove": {
      // Pasangannya ikut terhapus.
      const links = new Set(doc.tracks.flatMap((t) => (t.locked ? [] : t.clips))
        .filter((c) => cmd.clipIds.includes(c.id) && c.link).map((c) => c.link));
      return editTracks(doc, (clips) =>
        mapClips(clips, (c) => (cmd.clipIds.includes(c.id) || (c.link && links.has(c.link)) ? [] : c)));
    }
    case "unlink": {
      const links = new Set(doc.tracks.flatMap((t) => t.clips)
        .filter((c) => cmd.clipIds.includes(c.id) && c.link).map((c) => c.link));
      return editTracks(doc, (clips) => mapClips(clips, (c) => (c.link && links.has(c.link) ? { ...c, link: undefined } : c)));
    }
    case "paste":
      return editTracks(doc, (clips, track) => {
        const added = cmd.items
          .filter((i) => {
            const home = doc.tracks.find((t) => t.id === i.trackId && !t.locked && t.kind === i.kind);
            const target = home ?? doc.tracks.find((t) => t.kind === i.kind && !t.locked);
            return target?.id === track.id && (i.clip.text || i.clip.blurBox || i.clip.caption !== undefined || media(i.clip.mediaId));
          })
          .map((i) => i.clip);
        return added.length ? insertAt(track, clips, added, cmd.time) : clips;
      });
    case "duplicate": {
      const targets = cmd.targets.map((t) => ({ ...t, clipId: toVisual(doc, t.clipId) }));
      const halves: [string, string][] = [];
      const next = editTracks(doc, (clips, track) =>
        mapClips(clips, (c) => {
          const target = targets.find((t) => t.clipId === c.id);
          if (!target) return c;
          if (c.link) halves.push([c.link, target.newId]);
          const start = track.main ? c.start : c.start + c.duration;
          return [c, { ...c, id: target.newId, start, ...(c.link && { link: target.newId }) }];
        }),
      );
      return addPartners(next, halves);
    }
    case "freeze": {
      const halves: [string, string][] = [];
      const next = editTracks(doc, (clips, track) => {
        if (!track.main) return clips;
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
            link: undefined,
          };
          const parts = cut(c, cmd.time, cmd.ids[1]);
          if (parts) {
            if (c.link) {
              parts[1] = { ...parts[1], link: cmd.ids[1] };
              halves.push([c.link, cmd.ids[1]]);
            }
            return [parts[0], still, parts[1]];
          }
          return cmd.time - c.start < MIN_CLIP ? [still, c] : [c, still];
        });
      });
      return addPartners(next, halves);
    }
    case "updateClips": {
      // Volume dan bisu milik klip suara; fade milik gambar (suaranya mengikuti).
      const picked = cmd.clipIds.flatMap((id) => {
        const partner = partnerOf(doc, id);
        const visual = visualOf(doc, id)?.id;
        const { volume, muted, fadeIn, fadeOut, ...rest } = cmd.patch;
        const sound = { ...(volume !== undefined && { volume }), ...(muted !== undefined && { muted }) };
        const fades = { ...(fadeIn !== undefined && { fadeIn }), ...(fadeOut !== undefined && { fadeOut }) };
        if (partner) return [{ id, patch: { ...rest, ...fades } }, { id: partner.id, patch: sound }];
        if (visual) return [{ id, patch: { ...rest, ...sound } }, { id: visual, patch: fades }];
        return [{ id, patch: cmd.patch }];
      });
      const patches = new Map<string, Partial<ClipProps>>();
      picked.forEach(({ id, patch }) => patches.set(id, { ...patches.get(id), ...patch }));
      return editTracks(doc, (clips, track) =>
        mapClips(clips, (c) => {
          const chosen = (x?: Clip) => !!x && cmd.clipIds.includes(x.id);
          const patch = patches.get(c.id);
          let next = patch ? patchClip(c, patch) : c;
          if (!track.main) return next;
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
    }
    case "setSpeed": {
      const speed = Math.max(MIN_SPEED, Math.min(cmd.speed, MAX_SPEED));
      const ids = cmd.clipIds.map((id) => toVisual(doc, id));
      return editTracks(doc, (clips) =>
        mapClips(clips, (c) =>
          ids.includes(c.id) && !c.freeze && c.speed !== speed
            ? { ...c, speed, duration: (c.duration * c.speed) / speed }
            : c,
        ),
      );
    }
    case "addTrack": {
      const track = newTrack(cmd.id, cmd.kind);
      // Baris gambar baru di paling atas, baris audio baru di paling bawah.
      return { ...doc, tracks: cmd.kind === "visual" ? [track, ...doc.tracks] : [...doc.tracks, track] };
    }
    case "removeTrack": {
      const track = doc.tracks.find((t) => t.id === cmd.trackId);
      const last = !!track && doc.tracks.filter((t) => t.kind === track.kind && !t.main).length < 2;
      if (!track || track.main || track.locked || track.clips.length || (track.kind === "audio" && last)) return doc;
      return { ...doc, tracks: doc.tracks.filter((t) => t !== track) };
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

/** Pindahkan klip ke baris lain yang sejenis, tanpa mengubah waktunya. */
function moveRow(doc: Doc, clipId: string, trackId: string | undefined): Doc {
  const from = doc.tracks.find((t) => t.clips.some((c) => c.id === clipId));
  const to = doc.tracks.find((t) => t.id === trackId);
  if (!from || !to || from === to || from.locked || to.locked || from.kind !== to.kind) return doc;
  const clip = from.clips.find((c) => c.id === clipId)!;
  return editTracks(doc, (clips, t) => (t === from ? clips.filter((c) => c !== clip) : t === to ? [...clips, clip] : clips));
}

/** Buatkan klip suara untuk gambar baru hasil potong atau duplikat; `[linkAsal, linkBaru]`. */
function addPartners(doc: Doc, halves: [string, string][]): Doc {
  if (!halves.length) return doc;
  return {
    ...doc,
    tracks: doc.tracks.map((t) => {
      if (t.kind !== "audio") return t;
      const added = t.clips.flatMap((c) =>
        halves.filter(([from]) => from === c.link).map(([, link]) => ({ ...c, id: `${link}-suara`, link })));
      return added.length ? { ...t, clips: [...t.clips, ...added] } : t;
    }),
  };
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
