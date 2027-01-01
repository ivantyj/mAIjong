import asyncio
import time
import unittest

from backend.ws.hub import Room, RoomConfig


class Socket:
    def __init__(self):
        self.messages = []

    async def send_json(self, msg):
        self.messages.append(msg)


class SoloStudy(unittest.IsolatedAsyncioTestCase):
    async def table(self, people=1, study=True):
        cfg = RoomConfig(study=study, bot_delay=0.01, next_hand_delay=0.02, time_limit=30)
        r = Room("id", "code", "PRIVATE", cfg, None)
        r.rng.seed(5)
        self.addAsyncCleanup(r.close)
        for i in range(people):
            r.join(str(i), str(i))
            await r.connect(i, Socket(), r.nonce(i))
        await r.start()
        return r

    async def command(self, r, cmd, game_id=None):
        await r.handle(0, {"type": "STUDY", "payload": {
            "command": cmd, "game_id": game_id or r.game.game_id}})

    async def test_speech_paces_automatic_moves(self):
        r = await self.table()
        sock = r.seats[0].sockets[0]
        sock.speech_sync = True
        r.seats[0].taken_over = True
        r._schedule_actors()
        for _ in range(100):
            if r.speech_wait:
                break
            await asyncio.sleep(.01)
        token, event, _ = r.speech_wait
        self.assertTrue(any(m["payload"].get("speech_id") == token for m in sock.messages))
        version = r.version
        for seat, value in [(1, token), (0, "stale")]:
            await r.handle(seat, {"type": "SPEECH_DONE", "payload": {"id": value}})
        await asyncio.sleep(.06)
        self.assertFalse(event.is_set())
        self.assertEqual(r.version, version)
        await r.handle(0, {"type": "SPEECH_DONE", "payload": {"id": token}})
        await asyncio.sleep(.08)
        self.assertGreater(r.version, version)

    async def test_ting_forced_discard_waits_for_speech_or_timeout(self):
        for ack in (True, False):
            r = await self.table()
            for _ in range(200):
                if r.game.turn == 0 and r.game.phase.name == "DISCARD":
                    break
                if 0 in r._actors(r.game):
                    await r.handle(0, {"type": "ACTION", "payload": {"action_type": "PASS"}})
                await asyncio.sleep(.01)
            self.assertIsNotNone(r.game.last_draw)
            r.game.declared_ting[0] = True
            r.speech_wait = ("previous", asyncio.Event(), time.monotonic() + (3 if ack else .1))
            before = len(r.actions)
            r._schedule_actors()
            await asyncio.sleep(.03)
            self.assertEqual(len(r.actions), before)
            if ack:
                await r.handle(0, {"type": "SPEECH_DONE", "payload": {"id": "previous"}})
            await asyncio.sleep(.12)
            self.assertGreater(len(r.actions), before)
            self.assertEqual(r.actions[before][0], 0)

    async def test_pause_reveal_and_resume(self):
        r = await self.table()
        await self.command(r, "pause")
        await self.command(r, "show")
        self.assertTrue(r._view(r.game, 0)["players"][1]["hand"])
        self.assertIsNone(r._view(r.game, None)["players"][1]["hand"])
        self.assertNotIn("study", r._view(r.game, None))
        await self.command(r, "hide")
        self.assertIsNone(r._view(r.game, 0)["players"][1]["hand"])
        await asyncio.sleep(.08)
        self.assertEqual(len(r.actions), 0)
        await self.command(r, "resume")
        for _ in range(150):
            if r.deadline:
                break
            await asyncio.sleep(.01)
        self.assertIsNotNone(r.deadline)
        r.deadline = time.time() + .06
        r._spawn(r._timeout(r.version, r.deadline))
        await self.command(r, "pause")
        before = len(r.actions)
        await r.handle(0, {"type":"ACTION","payload":r._request(0)["legal_actions"][0]})
        await asyncio.sleep(.1)
        self.assertEqual(len(r.actions), before)
        new = Socket()
        await r.connect(0, new, r.nonce(0))
        self.assertFalse(any(m["type"] == "ACTION_REQUEST" for m in new.messages))
        await self.command(r, "resume")
        self.assertLessEqual(r.deadline-time.time(), .06)
        await asyncio.sleep(.11)
        self.assertGreater(len(r.actions), before)

    async def test_manual_advance(self):
        r = await self.table()
        r.config.bot_delay = 0
        r.seats[0].taken_over = True
        r._schedule_actors()
        for _ in range(400):
            if r.status == "ROUND_END":
                break
            await asyncio.sleep(.01)
        self.assertEqual(r.status,"ROUND_END")
        old = r.game.game_id
        await asyncio.sleep(.08)
        self.assertEqual(old,r.game.game_id)
        self.assertIsNone(r.next_hand_at)
        restored = Room("id","code","PRIVATE",r.config,None)
        self.addAsyncCleanup(restored.close)
        restored.restore(r.snapshot())
        self.assertEqual(restored.game.game_id, old)
        await self.command(restored,"next")
        self.assertNotEqual(restored.game.game_id, old)
        await self.command(restored,"pause",old)
        self.assertFalse(restored.paused)

    async def test_multiplayer_even_after_takeover_and_legacy(self):
        for r in (await self.table(2), await self.table(study=False)):
            r.seats[1].taken_over = True
            for cmd in ("pause","show","next"):
                await self.command(r,cmd)
            self.assertFalse(r.paused or r.reveal_bots)
            self.assertNotIn("study",r._view(r.game,0))
            self.assertIsNone(r._view(r.game,0)["players"][1]["hand"])
            r._schedule_next_hand()
            self.assertTrue(r.next_hand_at)

    async def open_review(self):
        from backend.review import judge_decision
        from engine.actions import ActionType
        from engine.game import get_legal_actions

        r = await self.table()
        for _ in range(200):
            if r.game.turn == 0 and r.game.phase.name == "DISCARD":
                break
            if 0 in r._actors(r.game):
                await r.handle(0, {"type": "ACTION", "payload": {"action_type": "PASS"}})
            await asyncio.sleep(.01)
        choices = [a for a in get_legal_actions(r.game, 0) if a.type is ActionType.DISCARD]
        worst = max(choices, key=lambda a: judge_decision(r.game, 0, a)["cost"])
        count = len(r.actions)
        msg = {"type": "ACTION", "payload": {**worst.to_dict(), "review_threshold": 5}}
        await r.handle(0, msg)
        self.assertTrue(r.paused)
        self.assertIsNone(r.deadline)
        await asyncio.sleep(.05)
        self.assertEqual(len(r.actions), count)
        self.assertEqual(r._view(r.game, 0)["study"]["review"]["chosen"], worst.to_dict())
        self.assertNotIn("study", r._view(r.game, None))
        await r.connect(0, Socket(), r.nonce(0))
        await self.command(r, "resume")
        self.assertIsNone(r.pending_review)
        self.assertEqual(len(r.actions), count)
        return r, count, worst, msg

    async def test_live_review_before_claims(self):
        from engine.actions import encode_action
        r, count, worst, msg = await self.open_review()
        await r.handle(0, msg)
        await self.command(r, "commit")
        await self.command(r, "commit")
        self.assertFalse(r.paused)
        self.assertEqual(r.actions[count], [0, encode_action(worst)])

        self.assertFalse(r.adopted_reviews)

    async def test_adopted_review_in_replay(self):
        from backend.review import review_hand

        r, step, worst, _ = await self.open_review()
        review = r.snapshot()["reselect_review"]
        await r.handle(0, {"type": "ACTION", "payload": review["suggested"]})
        self.assertIsNone(r.reselect_review)
        g = r.game
        meta = dict(type="META", actions=r.actions, seed=g.seed, dealer=g.dealer,
                    dealer_streak=g.dealer_streak, round_wind=g.round_wind,
                    rules=g.rules.to_dict(), game_id=g.game_id, ruleset=g.ruleset,
                    adopted_reviews=r.snapshot()["adopted_reviews"])
        d = review_hand([meta], 0)["decisions"][-1]
        self.assertEqual(d["step"], step)
        self.assertEqual(d["adopted"]["chosen"], worst.to_dict())
        self.assertEqual(d["chosen"], review["suggested"])
        del meta["adopted_reviews"]
        self.assertNotIn("adopted", review_hand([meta], 0)["decisions"][-1])

    async def test_reselect_without_adopting(self):
        r, _, worst, _ = await self.open_review()
        await r.handle(0, {"type": "ACTION", "payload": worst.to_dict()})
        self.assertIsNone(r.reselect_review)
        self.assertFalse(r.adopted_reviews)
