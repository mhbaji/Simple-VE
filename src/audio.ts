// Volume preview lewat Web Audio supaya bisa lebih dari 100%, sama dengan hasil ekspor.
let context: AudioContext | undefined;
const nodes = new WeakMap<HTMLMediaElement, GainNode>();
let master: GainNode | undefined;

/** Bisukan preview, misalnya saat merekam supaya suaranya tidak masuk mikrofon. */
export function setPreviewMuted(muted: boolean) {
  if (master) master.gain.value = muted ? 0 : 1;
  silenced = muted;
}
let silenced = false;

export function setGain(element: HTMLMediaElement, gain: number) {
  let node = nodes.get(element);
  if (!node) {
    context ??= new AudioContext();
    node = context.createGain();
    if (!master) {
      master = context.createGain();
      master.gain.value = silenced ? 0 : 1;
      master.connect(context.destination);
    }
    context.createMediaElementSource(element).connect(node).connect(master);
    nodes.set(element, node);
  }
  node.gain.value = gain;
  if (context!.state === "suspended" && !element.paused) void context!.resume();
}
