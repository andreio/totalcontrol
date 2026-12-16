import { measureNamTiming, type NamProbe, type NamTimingResult } from "./namLatency.ts";

self.onmessage = ({ data }: MessageEvent<NamProbe>) => {
  let result: NamTimingResult;
  try {
    result = { timing: measureNamTiming(data) };
  } catch (e) {
    result = { error: e instanceof Error ? e.message : String(e) };
  }
  self.postMessage(result);
};
