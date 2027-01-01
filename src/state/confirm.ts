// Konfirmasi di dalam aplikasi. window.confirm tidak dipakai: di Tauri ia
// mengembalikan Promise, sehingga `if (!window.confirm(...))` selalu lolos.
import { create } from "zustand";

interface State {
  message: string | null;
  answer: (yes: boolean) => void;
}

let resolve: ((yes: boolean) => void) | null = null;

export const useConfirm = create<State>((set) => ({
  message: null,
  answer: (yes) => {
    resolve?.(yes);
    resolve = null;
    set({ message: null });
  },
}));

export function ask(message: string): Promise<boolean> {
  // Pertanyaan lama yang belum dijawab dianggap ditolak.
  resolve?.(false);
  useConfirm.setState({ message });
  return new Promise((done) => (resolve = done));
}
