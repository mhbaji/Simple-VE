// Baris timeline: memilih baris kosong, pasangan gambar dan suara, dan pemindahan
// project lama (tujuh jenis baris) ke dua jenis baris.
import type { Clip, Doc, Track, TrackKind } from "../types";

export const newTrack = (id: string, kind: TrackKind): Track => ({
  id,
  kind,
  hidden: false,
  muted: false,
  locked: false,
  clips: [],
});

const overlaps = (t: Track, from: number, to: number) =>
  t.clips.some((c) => c.caption === undefined && c.start < to - 1e-6 && c.start + c.duration > from + 1e-6);

/**
 * Baris bebas untuk rentang waktu ini; dibuat baru jika tidak ada yang kosong.
 * Penempatan otomatis memisahkan caption dari gambar lain, supaya menyembunyikan
 * baris caption tidak ikut menyembunyikan B-roll atau aset.
 */
export function freeTrack(tracks: Track[], kind: TrackKind, from: number, to: number, newId: string, captions = false) {
  const rows = tracks.filter((t) => t.kind === kind && !t.main);
  const free = (t: Track) => !t.locked && !overlaps(t, from, to) &&
    t.clips.every((c) => (c.caption !== undefined) === captions);
  let found: Track | undefined;
  if (kind === "audio") found = rows.find(free);
  else {
    // Yang terbaru harus terlihat: hanya baris di atas semua klip yang sewaktu.
    const first = rows.findIndex((t) => overlaps(t, from, to));
    found = rows.slice(0, first < 0 ? rows.length : first).reverse().find(free);
  }
  if (found) return { tracks, trackId: found.id };
  const track = newTrack(newId, kind);
  return { tracks: kind === "visual" ? [track, ...tracks] : [...tracks, track], trackId: newId };
}

const find = (doc: Doc, id: string) => {
  for (const track of doc.tracks) {
    const clip = track.clips.find((c) => c.id === id);
    if (clip) return { track, clip };
  }
};

const linked = (doc: Doc, id: string, own: TrackKind, other: TrackKind): Clip | undefined => {
  const found = find(doc, id);
  if (!found?.clip.link || found.track.kind !== own) return undefined;
  return doc.tracks.filter((t) => t.kind === other).flatMap((t) => t.clips).find((c) => c.link === found.clip.link);
};

/** Klip suara milik klip gambar ini. */
export const partnerOf = (doc: Doc, id: string) => linked(doc, id, "visual", "audio");
/** Klip gambar milik klip suara ini. */
export const visualOf = (doc: Doc, id: string) => linked(doc, id, "audio", "visual");

/** Posisi, potongan, kecepatan, dan fade suara selalu sama dengan gambarnya. */
export function followLinks(doc: Doc): Doc {
  const pictures = new Map(
    doc.tracks.filter((t) => t.kind === "visual").flatMap((t) => t.clips).filter((c) => c.link).map((c) => [c.link!, c]),
  );
  let changed = false;
  const tracks = doc.tracks.map((track) => {
    if (track.kind !== "audio") return track;
    let touched = false;
    const clips = track.clips.map((c) => {
      const p = c.link ? pictures.get(c.link) : undefined;
      if (!p) return c;
      const same = c.start === p.start && c.in === p.in && c.duration === p.duration && c.speed === p.speed &&
        c.fadeIn === p.fadeIn && c.fadeOut === p.fadeOut;
      if (same) return c;
      touched = true;
      return { ...c, start: p.start, in: p.in, duration: p.duration, speed: p.speed, fadeIn: p.fadeIn, fadeOut: p.fadeOut };
    });
    if (!touched) return track;
    changed = true;
    return { ...track, clips };
  });
  return changed ? { ...doc, tracks } : doc;
}

/** Project versi lama memakai jenis baris seperti "video" atau "music". */
export const isLegacy = (doc: Doc) => doc.tracks.some((t) => !["visual", "audio"].includes(t.kind) || t.id === "audio");

/** Susunan lama menjadi dua jenis baris, dengan gambar dan suara yang sama seperti sebelumnya. */
export function migrateTracks(doc: Doc): Track[] {
  const old = (kind: string) => doc.tracks.find((t) => (t.kind as string) === kind) ?? newTrack(kind, "visual");
  const media = (id: string) => doc.media.find((m) => m.id === id);
  const sounds = (t: Track) => t.clips.filter((c) => !c.freeze && media(c.mediaId)?.kind === "video" && media(c.mediaId)?.hasAudio);

  // Pisahkan suara dari gambar. Yang sudah bisu (pernah dipisah, atau B-roll) tetap bisu.
  const pair = (t: Track) => {
    const ids = new Set(sounds(t).map((c) => c.id));
    return {
      picture: t.clips.map((c) => (ids.has(c.id) ? { ...c, muted: true, link: c.id } : c)),
      sound: sounds(t).map((c) => ({ ...c, id: `${c.id}-suara`, link: c.id })),
    };
  };
  const main = pair(old("video"));
  const overlay = pair(old("overlay"));
  const captions = old("caption");

  let audio: Track[] = [{ ...newTrack("a1", "audio"), muted: old("video").muted, clips: main.sound }];
  const addRow = (clips: Clip[], muted: boolean, locked: boolean) => {
    if (clips.length) audio = [...audio, { ...newTrack(`a${audio.length + 1}`, "audio"), muted, locked, clips }];
  };
  addRow(overlay.sound, old("overlay").muted, old("overlay").locked);
  addRow(old("audio").clips, old("audio").muted, old("audio").locked);
  addRow(old("voiceover").clips, old("voiceover").muted, old("voiceover").locked);
  addRow(old("music").clips.map((c) => ({ ...c, role: "music" as const })), old("music").muted, old("music").locked);
  addRow(old("sfx").clips.map((c) => ({ ...c, role: "sfx" as const })), old("sfx").muted, old("sfx").locked);

  const visual = (id: string, from: Track, clips: Clip[]): Track =>
    ({ ...newTrack(id, "visual"), hidden: from.hidden, locked: from.locked, clips });
  return [
    ...(captions.clips.length ? [visual("g3", captions, captions.clips)] : []),
    visual("g2", old("overlay"), overlay.picture),
    { ...visual("g1", old("video"), main.picture), main: true },
    ...audio,
  ];
}
