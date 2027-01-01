import asyncio
import unittest
from unittest.mock import AsyncMock, Mock

from backend.ws.hub import RoomConfig, RoomManager, Seat
from engine.actions import Action, ActionType as T, decode_action
from engine.game import apply_action, new_game

WIN = [1, 2, 9, 10, 11, 12, 13, 14, 18, 19, 20, 21, 22, 23, 27, 27]


class ClaimPriority(unittest.TestCase):
    def play(self, hand, bot, reply, player=1):
        levels = [0] * 4
        levels[player] = None
        room = RoomManager().create("r", "PRIVATE", RoomConfig(bot_levels=levels), None)
        room.seats[player] = Seat(player)
        room.seats[2].agent = Mock()
        room.seats[2].agent.act.return_value = reply
        room._send_seat = AsyncMock()
        room._hand_finished = AsyncMock()
        room._schedule_actors = Mock()
        room._persist = Mock()
        g = room.game = new_game(12)
        g.hands[0] = sorted([0] + g.hands[0][1:])
        g.hands[1] = [5, 7]
        g.hands[3] = [6, 8]
        g.hands[player], g.hands[2] = hand, bot
        asyncio.run(room._apply(0, Action(T.DISCARD, 0)))
        for seat, code in room.actions:
            g, _ = apply_action(g, seat, decode_action(code))
        self.assertEqual(g.events, room.game.events)
        return room

    def test_pon_over_chi(self):
        r = self.play([1, 2], [0, 0], Action(T.PON))
        r._send_seat.assert_not_called()
        self.assertEqual(r.game.turn, 2)

    def test_hu_over_pon_or_chi(self):
        for hand, player in [([1, 2], 1), ([0, 0], 3)]:
            r = self.play(hand, WIN, Action(T.HU), player)
            r._send_seat.assert_not_called()
            self.assertEqual(r.game.result["winner"], 2)

    def test_pass_allows_pon(self):
        r = self.play([0, 0], WIN, Action(T.PASS), 3)
        self.assertEqual(r._send_seat.call_args.args[1], "ACTION_REQUEST")
        self.assertIn(Action(T.PON).to_dict(), r._request(3)["legal_actions"])

    def test_nearer_hu_retained_without_chi(self):
        r = self.play(WIN, WIN, Action(T.HU))
        self.assertEqual(r._request(1)["legal_actions"],
                         [Action(T.HU).to_dict(), Action(T.PASS).to_dict()])

    def test_kong_over_chi(self):
        r = self.play([1, 2], [0, 0, 0], Action(T.KONG, 0))
        r._send_seat.assert_not_called()
        self.assertEqual(r.game.turn, 2)

    def test_pon_declined_allows_chi(self):
        r = self.play([1, 2], [0, 0], Action(T.PASS))
        self.assertEqual(r._send_seat.call_args.args[1], "ACTION_REQUEST")
        self.assertEqual(len(r._request(1)["legal_actions"]), 2)
