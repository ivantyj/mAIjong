"use client";

import { LiveReview } from "./LiveReview";
import { visibleWaits } from "@/lib/replayReady";
import { justCalled, moveLabel, shownHand } from "@/lib/incoming";
import { displayTiles } from "@/lib/meldDisplay";
import { useRef } from "react";
import { Pause, Play, Eye, EyeOff } from "lucide-react";
import { useGame } from "@/store/gameStore";
import { TileImage } from "@/components/Hand/TileImage";

function command(command: "commit" | "pause" | "resume" | "show" | "hide" | "next") {
  const { sender, view } = useGame.getState();
  if (view?.study) sender?.({ type: "STUDY", payload: { command, game_id: view.game_id } });
}

const button = "inline-flex shrink-0 items-center justify-center gap-1 rounded-xl px-2.5 min-h-9 font-bold text-sm";

export function NextStudyHand() {
  return <button className={button + " bg-gold text-ink"} onClick={() => command("next")}>下一手</button>;
}

export function StudyTools() {
  const view = useGame(s => s.view);
  const result = useGame(s => !!(s.gameEnd || s.win || s.drawn));
  const saved = useGame(s => s.savedGameId);
  const dialog = useRef<HTMLDialogElement>(null);
  if (!view?.study || view.you === null || result) return null;
  const { paused, revealed } = view.study;
  const ended = view.phase === "ENDED";
  const me = view.you;
  return (
    <div className="flex shrink-0 items-center gap-1">
      {view.study.review && <LiveReview review={view.study.review} command={command} />}
      {ended ? <>
        <NextStudyHand />
        {saved === view.game_id && <a className={button + " bg-white/10"} target="_blank" rel="noreferrer"
          href={`/replay/${saved}`}>錄影</a>}
      </> : <>
        <button className={button + (paused ? " bg-gold text-ink" : " bg-white/15")}
          onClick={() => command(paused ? "resume" : "pause")}>
          {paused ? <Play size={14}/> : <Pause size={14}/>}{paused ? "繼續" : "暫停"}
        </button>
        <button className={button + (revealed ? " bg-cyan text-ink" : " bg-white/15")}
          aria-pressed={revealed} onClick={() => command(revealed ? "hide" : "show")}>
          {revealed ? <EyeOff size={14}/> : <Eye size={14}/>}{revealed ? "蓋牌" : "看牌"}
        </button>
      </>}
      {(ended || (paused && revealed)) && <>
        <button className="rounded-lg px-1 py-2 text-sm font-bold text-cyan" onClick={() => dialog.current?.showModal()}>放大</button>
        <dialog ref={dialog} aria-label="四家手牌" className="m-auto max-h-[92dvh] w-[96vw] max-w-3xl overflow-auto rounded-2xl bg-[#141937] p-3 text-ivory backdrop:bg-black/70">
          <div className="flex items-center justify-between font-bold">
            <span>{ended ? "本手結束" : "已暫停"} · 四家手牌</span>
            <button className={button + " bg-white/15"} onClick={() => dialog.current?.close()}>回牌桌</button>
          </div>
          {[3,2,1,0].map((offset,i) => {
            const p = view.players[(me+offset)%4];
            const waits = visibleWaits(p);
            const { tiles, fresh } = shownHand(p);
            return <div key={p.seat} className="mt-3 rounded-xl bg-white/5 p-2">
              <p className="mb-1 text-sm font-bold text-gold">{["上家","對家","下家","自己"][i]} · {p.hand_count} 張暗牌　{moveLabel(p)}</p>
              <div className="flex flex-wrap gap-y-1">{tiles.map((t,j) => <span key={j} className={j === fresh ? "ml-3 rounded ring-2 ring-gold" : ""}><TileImage id={t} width={32}/></span>)}</div>
              <div className="mt-1 flex flex-wrap gap-2">{p.melds.map((m,j) =>
                <div className="flex" key={j}>{displayTiles(m).map((t,k) => <span key={k} className={justCalled(p) && j === p.melds.length-1 && k === 1 ? "rounded ring-2 ring-gold" : ""}><TileImage id={t} width={24}/></span>)}</div>)}</div>
              {waits.length > 0 && <div className="mt-2 flex flex-wrap items-center gap-1 text-sm font-bold text-cyan">
                {p.incoming?.kind === "DRAW" ? "摸前聽" : "聽"}
                {waits.map(t => <TileImage key={t} id={t} width={26}/>)}
              </div>}
            </div>;
          })}
        </dialog>
      </>}
    </div>
  );
}
