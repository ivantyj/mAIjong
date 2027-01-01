import type { PlayerView } from "./protocol";
import type { ReplayFrame } from "./api";

// At the lowest remaining tile, a complete concealed hand must start
// with the pair, a triplet, or a sequence starting at this tile.
function complete(count: number[], pair: boolean): boolean {
  const t = count.findIndex(n => n > 0);
  if (t < 0) return pair;
  for (const n of [2, 3]) {
    if (count[t] < n || (n === 2 && pair)) continue;
    count[t] -= n;
    const ok = complete(count, pair || n === 2);
    count[t] += n;
    if (ok) return true;
  }
  if (t >= 27 || t % 9 > 6 || !count[t+1] || !count[t+2]) return false;
  count[t]--; count[t+1]--; count[t+2]--;
  const ok = complete(count, pair);
  count[t]++; count[t+1]++; count[t+2]++;
  return ok;
}

// A draw or winning tile may already be in the hand. Recover the waits
// before it arrived, but never guess a discard after chi or pon.
export function visibleWaits(p: PlayerView): number[] {
  if (!p.hand) return [];
  const hand = [...p.hand];
  const size = 16 - 3 * p.melds.length;
  const move = p.incoming;
  if (hand.length === size + 1 && move && move.kind !== "CHI" && move.kind !== "PON") {
    const index = hand.indexOf(move.tile);
    if (index >= 0) hand.splice(index, 1);
  }
  if (hand.length !== size || hand.some(t => t < 0 || t >= 34)) return [];
  const count = Array<number>(34).fill(0);
  for (const t of hand) count[t]++;
  const waits: number[] = [];
  for (let t = 0; t < 34; t++) {
    if (count[t] >= 4) continue;
    count[t]++;
    if (complete(count, false)) waits.push(t);
    count[t]--;
  }
  return waits;
}

export function readySteps(frames: ReplayFrame[]) {
  return Array.from({length: 4}, (_, seat) => {
    const steps: {index:number; label:string}[] = [];
    let previous = "";
    for (const [index, frame] of frames.entries()) {
      // Ignore intermediate draws and pending calls. Only a settled discard
      // (including a declaration) or a starting hand can establish readiness.
      if (index && (frame.actor !== seat || !["DISCARD","TING"].includes(frame.action?.action_type ?? ""))) continue;
      const p = frame.view.players[seat];
      if (!p.hand || p.hand.length !== 16 - 3 * p.melds.length) continue;
      const waits = visibleWaits(p);
      const key = waits.join(",");
      if (key && key !== previous) {
        const label = !index ? "起手聽牌" : previous ? "換聽" : steps.length ? "再聽" : "首次聽牌";
        steps.push({index, label});
      }
      previous = key;
    }
    return steps;
  });
}
