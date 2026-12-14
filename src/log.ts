// Callers pass counts, timings and codes only. Nothing a visitor said or typed belongs here.
export type Log = (event: string, fields?: Record<string, string | number | boolean | undefined>) => void;

export const stdoutLog: Log = (event, fields = {}) => {
  console.log(JSON.stringify({ time: new Date().toISOString(), event, ...fields }));
};
