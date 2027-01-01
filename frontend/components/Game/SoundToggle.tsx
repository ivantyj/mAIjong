"use client";

import { useEffect, useRef } from "react";
import { Volume2, VolumeX, X } from "lucide-react";
import { announce, previewEffect, configure, installAudio, useAudioSettings } from "@/lib/soundEngine";
import { sfx } from "@/lib/sfx";

export function SoundToggle({ className = "" }: { className?: string }) {
  const muted = useAudioSettings(s => !(s.music || s.voice || s.effects));
  return (
    <button type="button" aria-label="聲音設定" title="聲音設定" aria-haspopup="dialog"
      onClick={() => document.querySelector<HTMLDialogElement>("#sound-options")?.showModal()}
      className={`flex size-9 items-center justify-center rounded-full bg-black/25 text-lg hover:bg-black/40 ${className}`}>
      {muted ? <VolumeX size={18}/> : <Volume2 size={18}/>}
    </button>
  );
}

export function SoundOptions() {
  const dialog = useRef<HTMLDialogElement>(null);
  const state = useAudioSettings();
  useEffect(installAudio, []);
  const silent = !(state.music || state.voice || state.effects);
  const rows = [
    ["music","背景音樂"], ["effects","麻將音效"], ["voice","中文喊牌"],
  ] as const;
  return <dialog id="sound-options" ref={dialog} aria-label="聲音設定"
    className="m-auto max-h-[94dvh] w-[min(92vw,400px)] overflow-auto rounded-2xl border border-white/15 bg-[#151b37] p-5 text-ivory shadow-xl backdrop:bg-black/65">
    <div className="mb-4 flex items-center justify-between">
      <h2 className="text-lg font-bold">聲音設定</h2>
      <button className="rounded-full bg-white/10 p-2" aria-label="關閉聲音設定" onClick={() => dialog.current?.close()}><X size={18}/></button>
    </div>
    {rows.map(([field,title]) => <label key={field} className="mb-3 grid grid-cols-[5rem_minmax(0,1fr)_3rem] items-center gap-2 text-sm">
      {title}
      <input type="range" aria-label={title} className="h-7 w-full accent-[#55dbba]" min="0" max="100" value={state[field]}
        onChange={e => configure({[field]:e.target.valueAsNumber})}/>
      <span className="text-right tabular-nums text-mist">{state[field]}%</span>
    </label>)}
    <label className="flex items-center gap-2 border-t border-white/10 pt-3 text-sm">
      <input type="checkbox" checked={state.tiles} className="size-4 accent-[#55dbba]"
        onChange={e=>configure({tiles:e.target.checked})}/>出牌時也念牌名
    </label>
    <p className="mt-2 text-xs leading-5 text-mist">預設喊吃、碰、槓、聽牌、胡牌和自摸。使用台灣國語音檔，音量設為 0 即關閉。</p>
    {(!state.effects || !state.voice) && <p className="text-xs text-gold">音量為 0 的項目無法試聽，請先調高音量。</p>}
    {state.warning && <p role="status" className="mt-2 text-sm text-gold">{state.warning}</p>}
    <div className="mt-4 flex flex-wrap justify-between gap-2 text-sm font-bold">
      <button className="rounded-xl bg-white/10 px-3 py-2" onClick={()=>configure(silent ? {effects:80,voice:85,music:25} : {effects:0,voice:0,music:0})}>{silent ? "恢復預設" : "全部靜音"}</button>
      <button disabled={!state.effects} className="rounded-xl bg-white/10 px-3 py-2 disabled:opacity-40" onClick={()=>previewEffect(sfx.ting)}>測試音效</button>
      <button disabled={!state.voice} className="rounded-xl bg-gold px-3 py-2 text-ink disabled:opacity-40" onClick={()=>announce("SELF_DRAW", undefined, true)}>喊牌試聽</button>
    </div>
  </dialog>;
}
