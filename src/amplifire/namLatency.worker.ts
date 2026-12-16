import { measureNamTiming, type NamTimingResult } from "./namLatency.ts";
import { refitNam, type NamWorkerReply, type NamWorkerRequest } from "./namRefit.ts";

const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

self.onmessage = ({ data }: MessageEvent<NamWorkerRequest>) => {
  if (data.kind === "measure") {
    let result: NamTimingResult;
    try {
      result = { timing: measureNamTiming(data.probe) };
    } catch (e) {
      result = { error: message(e) };
    }
    self.postMessage({ kind: "measure", result } satisfies NamWorkerReply);
    return;
  }
  let last = 0;
  try {
    const result = refitNam(data.probe, (done, total) => {
      const now = performance.now();
      if (now - last < 50 && done < total) return;
      last = now;
      self.postMessage({ kind: "progress", done, total } satisfies NamWorkerReply);
    });
    self.postMessage({ kind: "refit", result } satisfies NamWorkerReply);
  } catch (e) {
    self.postMessage({ kind: "refit", error: message(e) } satisfies NamWorkerReply);
  }
};
