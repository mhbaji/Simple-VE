// Volume preview lewat Web Audio supaya bisa lebih dari 100%, sama dengan hasil ekspor.
let context: AudioContext | undefined;
const nodes = new WeakMap<HTMLMediaElement, GainNode>();

export function setGain(element: HTMLMediaElement, gain: number) {
  let node = nodes.get(element);
  if (!node) {
    context ??= new AudioContext();
    node = context.createGain();
    context.createMediaElementSource(element).connect(node).connect(context.destination);
    nodes.set(element, node);
  }
  node.gain.value = gain;
  if (context!.state === "suspended" && !element.paused) void context!.resume();
}
