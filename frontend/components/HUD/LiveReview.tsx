"use client";

import { useEffect, useRef } from "react";
import { createPortal } from "react-dom";
import type { MoveReview } from "@/lib/api";
import { reviewReasons, shantenText } from "@/lib/reviewText";
import { tileName } from "@/lib/tiles";
import { useAssist } from "@/store/assistStore";
import { useGame } from "@/store/gameStore";
import { TileImage } from "@/components/Hand/TileImage";

const panel = "m-auto max-h-[90dvh] w-[92vw] max-w-md overflow-auto rounded-2xl bg-[#141937] p-5 text-left whitespace-normal text-ivory shadow-xl backdrop:bg-black/60";

function Settings() {
  const { review, threshold, setReview } = useAssist();
  return <div className="space-y-2 rounded-xl bg-black/20 p-3">
    <label className="flex items-center justify-between font-bold">即時檢討
      <input type="checkbox" className="size-5 accent-amber-300" checked={review}
        onChange={e => setReview(e.target.checked, threshold)} />
    </label>
    {review && <>
      <label className="block">差距達 <b className="text-gold">{threshold} 分</b> 暫停
        <input className="block w-full accent-amber-300" type="range" min={5} max={100} step={5}
          value={threshold} onChange={e => setReview(true, Number(e.target.value))} />
      </label>
      <p className="text-xs leading-relaxed text-mist">愈高愈少打斷。少一半有效進張約 25 分，多一向聽約 100 分。台數和防守也會影響評分。</p>
    </>}
  </div>;
}

export function ReviewSettings({ desktop = false }: { desktop?: boolean }) {
  const solo = useGame(s => !!s.view?.study);
  const dialog = useRef<HTMLDialogElement>(null);
  const enabled = useAssist(s => s.review);
  if (!solo) return null;
  if (!desktop) return <Settings />;
  return <>
    <button className={enabled ? "text-gold" : "text-ivory"} onClick={() => dialog.current?.showModal()}>即時檢討</button>
    <dialog ref={dialog} className={panel} aria-label="檢討設定">
      <Settings />
      <button className="mt-3 w-full rounded-lg bg-gold p-2 font-bold text-ink" onClick={() => dialog.current?.close()}>完成</button>
    </dialog>
  </>;
}

function Choice({ label, move, facts }: { label: string; move: MoveReview["chosen"]; facts: MoveReview["mine"] }) {
  const verb = move.action_type === "HU" ? "胡牌" : move.action_type === "KONG" ? "槓" : move.action_type === "TING" ? "宣聽打" : "打";
  return <div className="flex flex-col items-center gap-1 rounded-xl bg-white/5 p-2">
    <span className="text-sm text-mist">{label}</span>
    {move.tile !== null && <TileImage id={move.tile} width={40} />}
    <b>{verb}{move.tile !== null && tileName(move.tile)}</b>
    {facts && <span className="text-sm">{shantenText(facts.shanten)}{facts.live != null && ` · ${facts.shanten === 0 ? "可胡" : "進張"} ${facts.live} 張`}</span>}
  </div>;
}

export function LiveReview({ review, command }: {
  review: MoveReview & { threshold: number }; command: (action: "commit" | "resume") => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => { dialog.current?.showModal(); }, []);
  return createPortal(<dialog ref={dialog} aria-label="即時檢討" className={panel}
    onCancel={e => e.preventDefault()} onKeyDown={e => e.stopPropagation()}>
    <h2 className="text-lg font-bold text-gold">即時檢討 · 已暫停</h2>
    <p className="mt-1 text-sm text-mist">差距 {Math.round(review.cost * 1000) / 10} 分，門檻 {review.threshold} 分。牌還沒打出。</p>
    <div className="my-3 grid grid-cols-2 gap-2">
      <Choice label="你的選擇" move={review.chosen} facts={review.mine} />
      <Choice label="AI 建議" move={review.suggested} facts={review.ai} />
    </div>
    {reviewReasons(review).map(reason => <p key={reason}>{reason}</p>)}
    {review.reasons.includes("shanten") && review.mine && review.ai &&
      (review.mine.live ?? 0) > (review.ai.live ?? 0) &&
      <p className="mt-2">你的進張較多，但每張只算往前一步。AI 優先選擇現在就更接近聽牌的打法。</p>}
    <p className="my-3 text-sm text-mist">依回放的 Lv.5 AI 和當下可見牌估算。分數代表打法差距，無法判定哪一手一定更好。</p>
    <details className="mb-3 text-sm"><summary className="cursor-pointer text-cyan">調整檢討門檻或關閉</summary><Settings /></details>
    <div className="flex gap-2">
      <button className="flex-1 rounded-xl bg-white/15 p-3 font-bold" onClick={() => command("resume")}>重新選牌</button>
      <button className="flex-1 rounded-xl bg-gold p-3 font-bold text-ink" onClick={() => command("commit")}>照原打</button>
    </div>
  </dialog>, document.body);
}
