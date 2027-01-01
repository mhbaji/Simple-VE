import { listen } from "@tauri-apps/api/event";
import { create } from "zustand";
import { api } from "../api";
import type { RenderPlan } from "../render";

export interface Job {
  plan: RenderPlan;
  status: "running" | "done" | "error";
  percent: number;
  stage: number;
  encoder: string;
  started: number;
  finished?: number;
  size?: number;
  error?: string;
}

interface State {
  /** Layar ekspor terlihat (render tetap jalan saat disembunyikan). */
  visible: boolean;
  /** Diminta dari layar "Render selesai". */
  thumbnailAsked: boolean;
  job: Job | null;
  show: () => void;
  hide: () => void;
  reset: () => void;
  start: (plan: RenderPlan) => Promise<void>;
  cancel: () => Promise<void>;
}

export const useExport = create<State>((set, get) => {
  const update = (patch: Partial<Job>) => {
    const { job } = get();
    if (job) set({ job: { ...job, ...patch } });
  };

  return {
    visible: false,
    thumbnailAsked: false,
    job: null,
    show: () => set({ visible: true }),
    hide: () => set({ visible: false, job: get().job?.status === "running" ? get().job : null }),
    reset: () => set({ job: null }),

    start: async (plan) => {
      if (get().job?.status === "running") return;
      set({
        job: { plan, status: "running", percent: 0, stage: 1, encoder: plan.encoder === "nvenc" ? "GPU" : "CPU", started: Date.now() },
      });
      const stop = await listen<{ percent: number; stage: number; encoder: string }>("export-progress", (e) =>
        update(e.payload),
      );
      try {
        const done = await api.startExport(plan);
        await api.allowFiles([plan.output]);
        update({ status: "done", percent: 100, finished: Date.now(), ...done });
      } catch (e) {
        if (String(e) === "Dibatalkan") set({ job: null });
        else update({ status: "error", finished: Date.now(), error: String(e) });
      } finally {
        stop();
      }
    },

    cancel: () => api.cancelExport(),
  };
});
