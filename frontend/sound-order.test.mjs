import assert from "node:assert/strict";
import test from "node:test";
import { announce, configure, speechFinished, useAudioSettings } from "./lib/soundEngine.ts";

test("Speech preserves event order and cancels pending calls on mute", async () => {
  const starts = [];
  const sources = [];
  globalThis.document = { hidden: false };
  globalThis.fetch = async url => ({ ok: true, arrayBuffer: async () => url });
  globalThis.AudioContext = class {
    state = "running";
    currentTime = 10;
    createGain() { return { gain: { setTargetAtTime() {} }, connect() {} }; }
    decodeAudioData(url) { return { url, duration: 0.7 }; }
    createBufferSource() {
      return {
        connect(node) { return node; },
        stop() { starts.push(["stopped"]); },
        start(time) { sources.push(this); starts.push([this.buffer.url, time]); },
      };
    }
  };
  useAudioSettings.setState({ music: 0, tiles: true });
  await announce("TING", 0, true);
  assert.deepEqual(starts, [["/audio/calls/0.mp3", 10], ["/audio/calls/TING.mp3", 10.7]]);
  let finished = false;
  const done = speechFinished().then(() => { finished = true; });
  await Promise.resolve();
  sources[0].onended();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(finished, false);
  sources[1].onended();
  await done;
  assert.equal(finished, true);
  starts.length = 0;
  await Promise.all([announce("TING", 2), announce("DISCARD", 3)]);
  assert.deepEqual(starts.map(([url]) => url), [
    "/audio/calls/2.mp3", "/audio/calls/TING.mp3", "/audio/calls/3.mp3",
  ]);
  useAudioSettings.setState({ tiles: false });
  starts.length = 0;
  await announce("TING", 1);
  assert.deepEqual(starts.map(([url]) => url), ["/audio/calls/TING.mp3"]);

  useAudioSettings.setState({ tiles: true });
  starts.length = 0;
  await Promise.all([announce("DISCARD", 4), announce("HU")]);
  assert.deepEqual(starts.map(([url]) => url), ["/audio/calls/4.mp3", "/audio/calls/HU.mp3"]);
  assert.ok(starts[1][1] >= starts[0][1] + 0.7);

  starts.length = 0;
  await announce("DISCARD", 5);
  await Promise.all([announce("CHI"), announce("DISCARD", 6), announce("PON"),
    announce("KONG"), announce("SELF_DRAW")]);
  assert.deepEqual(starts.map(([url]) => url), ["5","CHI","6","PON","KONG","SELF_DRAW"]
    .map(key => `/audio/calls/${key}.mp3`));
  for (let i = 1; i < starts.length; i++) assert.ok(starts[i][1] >= starts[i-1][1] + 0.7);

  starts.length = 0;
  globalThis.fetch = async () => ({ ok: false });
  await Promise.all([announce("DISCARD", 7), announce("HU")]);
  assert.deepEqual(starts.map(([url]) => url), ["/audio/calls/HU.mp3"]);

  const pending = announce("HU");
  configure({ voice: 0 });
  starts.length = 0;
  configure({ voice: 85 });
  await pending;
  assert.deepEqual(starts, []);
});
