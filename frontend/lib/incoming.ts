import type { PlayerView } from "./protocol";
import { tileName } from "./tiles";

export function justCalled(p: PlayerView) {
  return p.incoming?.kind === "CHI" || p.incoming?.kind === "PON";
}

export function moveLabel(p: PlayerView) {
  const move = p.incoming;
  if (!move || (move.kind === "DRAW" && !p.hand)) return "";
  return ({ DRAW: "摸", CHI: "吃", PON: "碰", HU: "胡", SELF_DRAW: "自摸" })[move.kind] + " " + tileName(move.tile);
}

export function shownHand(p: PlayerView) {
  const tiles: (number | null)[] = p.hand ? [...p.hand] : Array(p.hand_count).fill(null);
  const index = p.hand && p.incoming && !justCalled(p) ? tiles.lastIndexOf(p.incoming.tile) : -1;
  if (index < 0) return { tiles, fresh: -1 };
  tiles.push(...tiles.splice(index, 1));
  return { tiles, fresh: tiles.length - 1 };
}

// Older servers send only sorted hands. Require a single visible addition,
// never infer a draw from the wall or from another player's hidden hand.
export function withIncoming(view: import("./protocol").GameView, previous?: import("./protocol").GameView | null) {
  const win = view.result;
  if (view.phase === "ENDED" && win?.kind === "HU" && win.win_tile != null && win.winner != null) {
    const incoming: PlayerView["incoming"] = {kind: win.self_draw ? "SELF_DRAW" : "HU", tile: win.win_tile};
    return {...view, players:view.players.map(p => p.seat === win.winner ? {...p, incoming} : p)};
  }
  const p = view.players[view.turn];
  if (view.phase !== "DISCARD" || !p || p.incoming !== undefined) return view;
  const old = previous?.game_id === view.game_id ? previous.players[p.seat] : undefined;
  const last = p.melds[p.melds.length - 1];
  let incoming: PlayerView["incoming"] = null;
  if (view.last_draw != null && p.hand && view.you === p.seat) {
    incoming = {kind:"DRAW", tile:view.last_draw};
  } else if (old && p.melds.length === old.melds.length + 1 && last?.called != null &&
      (last.type === "CHI" || last.type === "PON")) {
    incoming = {kind:last.type, tile:last.called};
  } else if (old?.hand && p.hand && p.hand.length === old.hand.length + 1 &&
      p.melds.length === old.melds.length && p.discards.length === old.discards.length) {
    const added = [...p.hand];
    for (const t of old.hand) {
      const at = added.indexOf(t);
      if (at < 0) return view;
      added.splice(at, 1);
    }
    incoming = {kind:"DRAW", tile:added[0]};
  } else if (old?.incoming && previous?.turn === p.seat && previous.drawable === view.drawable &&
      old.hand_count === p.hand_count && (old.incoming.kind !== "DRAW" || p.hand)) {
    incoming = old.incoming;
  }
  return {...view, players:view.players.map(player => player === p ? {...p, incoming} : player)};
}
