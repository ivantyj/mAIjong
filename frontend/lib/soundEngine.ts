import { create } from "zustand";


const defaults = { effects: 80, music: 25, voice: 85, tiles: false };
type Levels = typeof defaults;
const key = "maijong.audio.v1";
export const useAudioSettings = create<Levels & { warning: string }>(() => ({ ...defaults, warning: "" }));

let ctx: AudioContext | undefined;
let effects: GainNode;
let music: GainNode;
let loop: AudioBufferSourceNode | undefined;
let loading = false;
let activated = false;
let duckUntil = 0;
const voices = new Set<AudioBufferSourceNode>();
let speechEndsAt = 0;
let generation = 0;
const clips = new Map<string, AudioBuffer>();

function mix() {
  if (!ctx) return;
  const prefs = useAudioSettings.getState();
  effects.gain.setTargetAtTime(prefs.effects / 100, ctx.currentTime, 0.015);
  music.gain.setTargetAtTime(prefs.music / 100 * (performance.now() < duckUntil ? 0.28 : 1), ctx.currentTime, 0.06);
}

async function playMusic(ac: AudioContext) {
  if (loading || loop || !useAudioSettings.getState().music) return;
  loading = true;
  try {
    const res = await fetch("/audio/night-table.mp3");
    if (!res.ok) throw new Error();
    const buffer = await ac.decodeAudioData(await res.arrayBuffer());
    if (ctx !== ac || ac.state === "closed") return;
    loop = ac.createBufferSource();
    loop.buffer = buffer;
    loop.loop = true;
    loop.connect(music);
    loop.start();
  } catch {
    loop = undefined;
    useAudioSettings.setState({ warning: "背景音樂載入失敗，請重新整理。" });
  } finally {
    loading = false;
  }
}

function wake() {
  if (!activated || document.hidden) return;
  try {
    if (!ctx || ctx.state === "closed") {
      // Keep the default Web Audio session for music, effects and calls.
      // Forcing media playback can bypass the iPhone silent switch.
      ctx = new AudioContext();
      effects = ctx.createGain();
      music = ctx.createGain();
      effects.connect(ctx.destination);
      music.connect(ctx.destination);
      music.gain.value = 0;
      loop = undefined;
      mix();
    }
    // Safari can also return "interrupted" after a call or screen lock.
    if (ctx.state !== "running") void ctx.resume().catch(() => {});
    if (!loop && !loading) void playMusic(ctx);
  } catch { /* speech may still be available without Web Audio */ }
}

export function effectsBus() {
  if (!activated || document.hidden || !useAudioSettings.getState().effects) return null;
  if (ctx?.state !== "running") wake();
  return ctx?.state === "running" ? { ac: ctx, output: effects } : null;
}

const listeners = new Set<() => void>();

function notifyIdle() {
  for (const resolve of listeners) resolve();
  listeners.clear();
}

export async function speechFinished() {
  const id = generation;
  await speechQueue;
  if (id !== generation || !voices.size) return;
  await new Promise<void>((resolve) => listeners.add(resolve));
}

function silenceSpeech() {
  generation++;
  speechQueue = Promise.resolve();
  for (const line of voices) line.stop();
  voices.clear();
  notifyIdle();
  speechEndsAt = 0;
  duckUntil = 0;
  mix();
}

export function configure(change: Partial<Levels>) {
  useAudioSettings.setState(change);
  const { effects, music, voice, tiles } = useAudioSettings.getState();
  try { localStorage.setItem(key, JSON.stringify({ effects, music, voice, tiles })); } catch {}
  if (!voice) silenceSpeech();
  mix();
  wake();
}

export function installAudio() {
  try {
    const saved = localStorage.getItem(key);
    if (saved) {
      const levels = JSON.parse(saved);
      for (const field of ["effects","music","voice"] as const) {
        if (Number.isFinite(levels[field])) useAudioSettings.setState({ [field]: Math.max(0, Math.min(100,levels[field])) });
      }
      useAudioSettings.setState({tiles:levels.tiles === true});
    } else if (localStorage.getItem("maijong.muted") === "1") {
      useAudioSettings.setState({ effects: 0, voice: 0, music: 0 });
    }
  } catch {}
  const unlock = () => { activated = true; wake(); };
  const hide = () => {
    silenceSpeech();
    if (ctx?.state === "running") void ctx.suspend().catch(() => {});
  };
  const visibility = () => document.hidden ? hide() : wake();
  const events = ["pointerdown","keydown","touchend","click"];
  events.forEach(e => window.addEventListener(e,unlock,true));
  window.addEventListener("pageshow",wake);
  window.addEventListener("pagehide",hide);
  window.addEventListener("focus",wake);
  document.addEventListener("visibilitychange",visibility);

  return () => {
    events.forEach(e => window.removeEventListener(e,unlock,true));
    window.removeEventListener("pageshow",wake);
    window.removeEventListener("pagehide",hide);
    window.removeEventListener("focus",wake);
    document.removeEventListener("visibilitychange",visibility);
  };
}

const status = (warning:string) => useAudioSettings.setState({warning});
const hint = "若沒聽到，請檢查媒體音量、靜音模式和藍牙輸出。";

async function ready() {
  activated = true;
  wake();
  const ac = ctx;
  if (!ac || document.hidden) throw Error();
  if (ac.state !== "running") {
    await Promise.race([ac.resume(), new Promise((_, reject) => setTimeout(reject, 1800))]);
  }
  if (ac.state !== "running") throw Error();
  return ac;
}

export async function previewEffect(play: () => void) {
  status("正在啟動音效…");
  try {
    await ready();
    if (!useAudioSettings.getState().effects) return;
    play();
    status("已送出三聲提示音。" + hint);
  } catch { status("無法啟動音效，請回到前景後再試一次。"); }
}

async function loadClip(ac: AudioContext, key: string) {
  const cached = clips.get(key);
  if (cached) return cached;
  const res = await fetch("/audio/calls/" + key + ".mp3", {signal: AbortSignal.timeout(5000)});
  if (!res.ok) throw Error();
  const buffer = await ac.decodeAudioData(await res.arrayBuffer());
  clips.set(key, buffer);
  return buffer;
}

let speechQueue = Promise.resolve();

export async function announce(kind: string, tile?: number, preview = false) {
  const prefs = useAudioSettings.getState();
  if ((!activated && !preview) || document.hidden || !prefs.voice) return;
  const key = kind === "DISCARD" && prefs.tiles && tile !== undefined && tile >= 0 && tile < 34
    ? String(tile) : kind;
  if (!/^(CHI|PON|KONG|TING|HU|SELF_DRAW|[0-9]|[12][0-9]|3[0-3])$/.test(key)) return;
  if (preview) status("正在載入喊牌…");
  // Load concurrently, but reserve playback times in event order.
  const id = generation;
  const previous = speechQueue;
  const loaded = (async () => {
    const ac = await ready();
    const withTile = kind === "TING" && prefs.tiles && tile !== undefined
      && Number.isInteger(tile) && tile >= 0 && tile < 34;
    const [call, discard] = await Promise.all([
      loadClip(ac, key),
      withTile ? loadClip(ac, String(tile)).catch(() => undefined) : undefined,
    ]);
    return { ac, call, discard };
  })().catch(() => null);
  speechQueue = previous.then(async () => {
    const result = await loaded;
    if (id !== generation || document.hidden) return;
    if (!result) throw Error();
    const { ac, call, discard } = result;
    const now = ac.currentTime;
    let when = Math.max(now, speechEndsAt);
    const volume = ac.createGain();
    volume.gain.value = useAudioSettings.getState().voice / 100;
    volume.connect(ac.destination);
    for (const buffer of discard ? [discard, call] : [call]) {
      const line = ac.createBufferSource();
      line.buffer = buffer;
      line.connect(volume);
      voices.add(line);
      line.onended = () => {
        if (!voices.delete(line) || voices.size) return;
        notifyIdle();
        duckUntil = 0;
        mix();
      };
      line.start(when);
      when += buffer.duration;
    }
    speechEndsAt = when;
    duckUntil = performance.now() + (when - now) * 1000;
    mix();
    if (preview) status("已送出「自摸」語音。" + hint);
  }).catch(() => {
    if (id === generation) status("喊牌音訊啟動或載入失敗，請再試一次。");
  });
  return speechQueue;
}
