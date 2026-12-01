import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  CHORD_SOFT_RELEASE_SEC,
  DEFAULT_GUITAR_VOLUME,
  GuitarAudioEngine,
  MASTER_GAIN_LEVEL,
  MAX_ACTIVE_POLYPHONY,
  MAX_GUITAR_VOLUME,
  PHYSICAL_SYNTH_CONFIG,
  REVERB_BUS_CONFIG,
  SAFETY_LIMITER_CONFIG,
  SMPLR_SOUNDFONT_CONFIG,
  clampGuitarVolume,
  clampMidiVelocity,
  computePolyphonicGainScale,
} from "../synth";

// ============================================================================
// Lightweight Web Audio API Graph Mock for Deterministic Node Unit Testing
// ============================================================================

interface ParamCall {
  method:
    | "setValueAtTime"
    | "setTargetAtTime"
    | "linearRampToValueAtTime"
    | "exponentialRampToValueAtTime"
    | "cancelScheduledValues";
  args: number[];
}

class MockAudioParam {
  public value: number;
  public calls: ParamCall[] = [];

  constructor(initial = 0) {
    this.value = initial;
  }

  setValueAtTime(value: number, startTime: number) {
    this.value = value;
    this.calls.push({ method: "setValueAtTime", args: [value, startTime] });
    return this;
  }

  setTargetAtTime(target: number, startTime: number, timeConstant: number) {
    this.value = target;
    this.calls.push({
      method: "setTargetAtTime",
      args: [target, startTime, timeConstant],
    });
    return this;
  }

  linearRampToValueAtTime(value: number, endTime: number) {
    this.value = value;
    this.calls.push({
      method: "linearRampToValueAtTime",
      args: [value, endTime],
    });
    return this;
  }

  exponentialRampToValueAtTime(value: number, endTime: number) {
    this.value = value;
    this.calls.push({
      method: "exponentialRampToValueAtTime",
      args: [value, endTime],
    });
    return this;
  }

  cancelScheduledValues(cancelTime: number) {
    this.calls.push({ method: "cancelScheduledValues", args: [cancelTime] });
    return this;
  }
}

class MockAudioNode {
  public readonly kind: string;
  public readonly connections: MockAudioNode[] = [];
  public readonly incoming: MockAudioNode[] = [];

  constructor(kind: string) {
    this.kind = kind;
  }

  connect(dest: MockAudioNode) {
    this.connections.push(dest);
    dest.incoming.push(this);
    return dest;
  }

  disconnect() {
    this.connections.length = 0;
  }
}

class MockGainNode extends MockAudioNode {
  public readonly gain = new MockAudioParam(1);
  constructor() {
    super("GainNode");
  }
}

class MockDynamicsCompressorNode extends MockAudioNode {
  public readonly threshold = new MockAudioParam(-24);
  public readonly knee = new MockAudioParam(30);
  public readonly ratio = new MockAudioParam(12);
  public readonly attack = new MockAudioParam(0.003);
  public readonly release = new MockAudioParam(0.25);

  constructor() {
    super("DynamicsCompressorNode");
  }
}

class MockBiquadFilterNode extends MockAudioNode {
  public type: BiquadFilterType = "lowpass";
  public readonly frequency = new MockAudioParam(350);
  public readonly Q = new MockAudioParam(1);
  public readonly gain = new MockAudioParam(0);

  constructor() {
    super("BiquadFilterNode");
  }
}

class MockConvolverNode extends MockAudioNode {
  public buffer: AudioBuffer | null = null;
  constructor() {
    super("ConvolverNode");
  }
}

class MockOscillatorNode extends MockAudioNode {
  public type: OscillatorType = "sine";
  public readonly frequency = new MockAudioParam(440);
  public startedAt: number | null = null;
  public stoppedAt: number[] = [];

  constructor() {
    super("OscillatorNode");
  }

  start(when = 0) {
    this.startedAt = when;
  }

  stop(when = 0) {
    this.stoppedAt.push(when);
  }
}

class MockBufferSourceNode extends MockAudioNode {
  public buffer: AudioBuffer | null = null;
  public startedAt: number | null = null;
  public stoppedAt: number[] = [];

  constructor() {
    super("AudioBufferSourceNode");
  }

  start(when = 0) {
    this.startedAt = when;
  }

  stop(when = 0) {
    this.stoppedAt.push(when);
  }
}

class MockAudioBuffer {
  public readonly numberOfChannels: number;
  public readonly length: number;
  public readonly sampleRate: number;
  private readonly channels: Float32Array[];

  constructor(numberOfChannels: number, length: number, sampleRate: number) {
    this.numberOfChannels = numberOfChannels;
    this.length = length;
    this.sampleRate = sampleRate;
    this.channels = Array.from(
      { length: numberOfChannels },
      () => new Float32Array(length)
    );
  }

  getChannelData(channel: number): Float32Array {
    return this.channels[channel];
  }
}

class MockAudioContext {
  public currentTime = 1.0;
  public sampleRate = 48000;
  public state: AudioContextState = "running";
  public readonly destination = new MockAudioNode("AudioDestinationNode");

  public readonly gains: MockGainNode[] = [];
  public readonly compressors: MockDynamicsCompressorNode[] = [];
  public readonly filters: MockBiquadFilterNode[] = [];
  public readonly convolvers: MockConvolverNode[] = [];
  public readonly oscillators: MockOscillatorNode[] = [];
  public readonly bufferSources: MockBufferSourceNode[] = [];

  createGain() {
    const node = new MockGainNode();
    this.gains.push(node);
    return node;
  }

  createDynamicsCompressor() {
    const node = new MockDynamicsCompressorNode();
    this.compressors.push(node);
    return node;
  }

  createBiquadFilter() {
    const node = new MockBiquadFilterNode();
    this.filters.push(node);
    return node;
  }

  createConvolver() {
    const node = new MockConvolverNode();
    this.convolvers.push(node);
    return node;
  }

  createOscillator() {
    const node = new MockOscillatorNode();
    this.oscillators.push(node);
    return node;
  }

  createBufferSource() {
    const node = new MockBufferSourceNode();
    this.bufferSources.push(node);
    return node;
  }

  createBuffer(channels: number, length: number, sampleRate: number) {
    return new MockAudioBuffer(channels, length, sampleRate);
  }

  resume() {
    this.state = "running";
    return Promise.resolve();
  }
}

function createTestEngine(options?: {
  smplrMock?: (
    ctx: AudioContext,
    opts: Record<string, unknown>
  ) => {
    start: (params: Record<string, unknown>) => (time?: number) => void;
    stop: () => void;
    ready: Promise<void>;
  };
}) {
  const mockCtx = new MockAudioContext();
  const engine = new GuitarAudioEngine({
    createAudioContext: () => mockCtx as unknown as AudioContext,
    loadSmplrModule: async () => {
      if (!options?.smplrMock) {
        throw new Error("Offline test mode: fallback physical synth");
      }
      return { Soundfont: options.smplrMock };
    },
  });
  return { engine, mockCtx };
}

// ============================================================================
// 1. Gain Staging Constants & Pure Helper Verification
// ============================================================================

describe("Gain staging constants & pure helpers", () => {
  it("enforces safe unity defaults and master gain <= 0.90 (never > 1.0)", () => {
    assert.equal(DEFAULT_GUITAR_VOLUME, 0.8);
    assert.ok(DEFAULT_GUITAR_VOLUME <= 1.0);
    assert.equal(MAX_GUITAR_VOLUME, 1.0);
    assert.ok(MASTER_GAIN_LEVEL > 0 && MASTER_GAIN_LEVEL <= 0.9);
    assert.ok(MAX_ACTIVE_POLYPHONY <= 16);
    assert.equal(CHORD_SOFT_RELEASE_SEC, 0.035);

    assert.deepEqual(SAFETY_LIMITER_CONFIG, {
      threshold: -3,
      knee: 6,
      ratio: 16,
      attack: 0.005,
      release: 0.18,
    });
  });

  it("clamps guitar volume safely to [0.0, 1.0] and rejects NaN/Infinity", () => {
    assert.equal(clampGuitarVolume(-0.5), 0);
    assert.equal(clampGuitarVolume(0), 0);
    assert.equal(clampGuitarVolume(0.65), 0.65);
    assert.equal(clampGuitarVolume(1.0), 1.0);
    assert.equal(clampGuitarVolume(1.25), 1.0);
    assert.equal(clampGuitarVolume(2.5), 1.0);
    assert.equal(clampGuitarVolume(Number.NaN), DEFAULT_GUITAR_VOLUME);
    assert.equal(clampGuitarVolume(Number.POSITIVE_INFINITY), DEFAULT_GUITAR_VOLUME);
  });

  it("scales polyphonic gain by 1 / sqrt(max(1, numNotes))", () => {
    assert.equal(computePolyphonicGainScale(0.4, 1), 0.4);
    assert.equal(computePolyphonicGainScale(0.4, 0), 0.4);
    assert.equal(computePolyphonicGainScale(0.4, -4), 0.4);
    assert.ok(Math.abs(computePolyphonicGainScale(0.4, 4) - 0.2) < 1e-12);
    assert.ok(
      Math.abs(computePolyphonicGainScale(0.4, 6) - 0.4 / Math.sqrt(6)) < 1e-12
    );
    assert.equal(computePolyphonicGainScale(-1, 6), 0);
    assert.equal(clampMidiVelocity(95), 95);
    assert.equal(clampMidiVelocity(200), 127);
    assert.equal(clampMidiVelocity(0), 1);
  });
});

// ============================================================================
// 2. Master Bus Routing, Limiter Order & Shared Post-guitarGain Reverb Bus
// ============================================================================

describe("Master bus routing, safety limiter, and reverb bypass elimination", () => {
  it("routes guitarGain -> Safety Limiter -> masterGain (<= 0.90) -> ctx.destination with zero bypass", () => {
    const { engine, mockCtx } = createTestEngine();
    engine.initCtx();

    // Node 0: guitarGain, Node 1: masterGain, Node 2: reverbGain
    assert.equal(mockCtx.compressors.length, 1);
    const guitarGain = mockCtx.gains[0];
    const masterGain = mockCtx.gains[1];
    const reverbGain = mockCtx.gains[2];
    const limiter = mockCtx.compressors[0];

    // Gain values
    assert.equal(guitarGain.gain.value, DEFAULT_GUITAR_VOLUME);
    assert.equal(masterGain.gain.value, MASTER_GAIN_LEVEL);
    assert.ok(masterGain.gain.value <= 0.9);
    assert.equal(reverbGain.gain.value, REVERB_BUS_CONFIG.wetGain);

    // Safety limiter calibration
    assert.equal(limiter.threshold.value, -3);
    assert.equal(limiter.knee.value, 6);
    assert.equal(limiter.ratio.value, 16);
    assert.equal(limiter.attack.value, 0.005);
    assert.equal(limiter.release.value, 0.18);

    // Strict master chain order
    assert.ok(guitarGain.connections.includes(limiter));
    assert.deepEqual(limiter.connections, [masterGain]);
    assert.deepEqual(masterGain.connections, [mockCtx.destination]);

    // ONLY masterGain is allowed to connect directly to ctx.destination (zero bypass)
    assert.deepEqual(mockCtx.destination.incoming, [masterGain]);
  });

  it("routes acoustic reverb AFTER guitarGain (pre-limiter) through HPF 150 Hz + LPF 3000 Hz", () => {
    const { engine, mockCtx } = createTestEngine();
    engine.initCtx();

    const guitarGain = mockCtx.gains[0];
    const reverbGain = mockCtx.gains[2];
    const limiter = mockCtx.compressors[0];
    assert.equal(mockCtx.convolvers.length, 1);
    const convolver = mockCtx.convolvers[0];

    const hpf = mockCtx.filters.find((f) => f.type === "highpass");
    const lpf = mockCtx.filters.find((f) => f.type === "lowpass");
    assert.ok(hpf, "Expected highpass filter on reverb bus");
    assert.ok(lpf, "Expected lowpass filter on reverb bus");
    assert.equal(hpf.frequency.value, 150);
    assert.equal(lpf.frequency.value, 3000);

    // guitarGain -> convolver -> HPF(150) -> LPF(3000) -> reverbGain -> Safety Limiter
    assert.ok(guitarGain.connections.includes(convolver));
    assert.deepEqual(convolver.connections, [hpf]);
    assert.deepEqual(hpf.connections, [lpf]);
    assert.deepEqual(lpf.connections, [reverbGain]);
    assert.deepEqual(reverbGain.connections, [limiter]);
    assert.ok(
      !(reverbGain.connections as MockAudioNode[]).includes(mockCtx.destination)
    );
  });

  it("smooths setGuitarVolume via setTargetAtTime(val, now, 0.015) and clamps to [0, 1]", () => {
    const { engine, mockCtx } = createTestEngine();
    engine.initCtx();

    const guitarGain = mockCtx.gains[0];
    mockCtx.currentTime = 2.5;
    engine.setGuitarVolume(0.65);

    assert.equal(engine.getGuitarVolume(), 0.65);
    const lastCall = guitarGain.gain.calls.at(-1);
    assert.ok(lastCall);
    assert.equal(lastCall.method, "setTargetAtTime");
    assert.deepEqual(lastCall.args, [0.65, 2.5, 0.015]);

    // Over-unity value clamped to 1.0
    mockCtx.currentTime = 3.0;
    engine.setGuitarVolume(2.0);
    assert.equal(engine.getGuitarVolume(), 1.0);
    assert.deepEqual(guitarGain.gain.calls.at(-1)?.args, [1.0, 3.0, 0.015]);

    // Negative value clamped to 0.0
    mockCtx.currentTime = 3.2;
    engine.setGuitarVolume(-0.4);
    assert.equal(engine.getGuitarVolume(), 0.0);
    assert.deepEqual(guitarGain.gain.calls.at(-1)?.args, [0.0, 3.2, 0.015]);
  });
});

// ============================================================================
// 3. smplr Calibration & Natural Velocity Dynamics (No 1.3x Boost, No Bypass)
// ============================================================================

describe("smplr Soundfont calibration & natural velocity dynamics", () => {
  it("initializes Soundfont with extraGain=1.2, volume=95, destination=guitarGain, and no destination bypass", async () => {
    const capturedOptions: Record<string, unknown>[] = [];
    const startedEvents: Record<string, unknown>[] = [];
    const stoppedTimes: (number | undefined)[] = [];
    let addEffectCalled = false;

    const { engine, mockCtx } = createTestEngine({
      smplrMock: (_ctx, opts) => {
        capturedOptions.push(opts);
        return {
          start: (params) => {
            startedEvents.push(params);
            return (time?: number) => {
              stoppedTimes.push(time);
            };
          },
          stop: () => {},
          ready: Promise.resolve(),
          output: {
            addEffect: () => {
              addEffectCalled = true;
            },
          },
        };
      },
    });

    engine.initCtx();
    await engine.loadSoundfontInstrument("acoustic_guitar_steel");

    assert.equal(capturedOptions.length, 1);
    const opts = capturedOptions[0];
    assert.equal(opts.kit, SMPLR_SOUNDFONT_CONFIG.kit);
    assert.equal(opts.extraGain, 1.2);
    assert.equal(opts.volume, 95);
    assert.equal(opts.destination, mockCtx.gains[0]); // guitarGain
    assert.equal(addEffectCalled, false, "Must not attach bypassing smplr Reverb");
    assert.deepEqual(mockCtx.destination.incoming, [mockCtx.gains[1]]);

    // triggerNote must NOT multiply velocity by 1.3
    engine.triggerNote("A3", 1.0, 1.2, 90);
    assert.equal(startedEvents.length, 1);
    assert.equal(startedEvents[0].velocity, 90);

    // playChord natural strum dynamics (72-100)
    startedEvents.length = 0;
    engine.playChord("Em", 1.8);
    assert.equal(startedEvents.length, 6);
    for (const ev of startedEvents) {
      const vel = Number(ev.velocity);
      assert.ok(
        vel >= 72 && vel <= 100,
        `Chord strum velocity ${vel} out of natural range [72, 100]`
      );
    }

    // Triggering a second chord soft-releases all 6 voices of the previous chord
    engine.playChord("G", 1.8);
    assert.equal(stoppedTimes.length, 6);

    // playChordDiagram natural strum dynamics (72-100) and soft-release of previous chord
    startedEvents.length = 0;
    engine.playChordDiagram({
      chord: "C",
      frets: [-1, 3, 2, 0, 1, 0],
      fingers: [0, 3, 2, 0, 1, 0],
      base_fret: 1,
    });
    assert.equal(startedEvents.length, 5);
    assert.equal(stoppedTimes.length, 12); // 6 from Em + 6 from G (resolveDynamicChordDiagram [3,2,0,0,0,3])
    for (const ev of startedEvents) {
      const vel = Number(ev.velocity);
      assert.ok(
        vel >= 72 && vel <= 100,
        `ChordDiagram velocity ${vel} out of natural range [72, 100]`
      );
    }

    // playTabNote natural single-pluck dynamics (85-110)
    startedEvents.length = 0;
    engine.playTabNote({ string: 6, fret: 0, voice: "bass" });
    engine.playTabNote({ string: 1, fret: 3, voice: "melody" });
    engine.playTabNote({ string: 3, fret: 2, voice: "harmony" });
    engine.playTabNote({ string: 4, fret: 0, voice: "percussive" });
    assert.equal(startedEvents.length, 4);
    for (const ev of startedEvents) {
      const vel = Number(ev.velocity);
      assert.ok(
        vel >= 85 && vel <= 110,
        `Single pluck velocity ${vel} out of natural range [85, 110]`
      );
    }
  });
});

// ============================================================================
// 4. Fallback Physical Synth Calibration, Soft-Release & Polyphony Cap <= 16
// ============================================================================

describe("Fallback physical synth calibration, soft-release & polyphony management", () => {
  it("calibrates filters, harmonic sawtooth=0.18, removes subOsc, and applies 2ms pluck fade-in", () => {
    const { engine, mockCtx } = createTestEngine();
    engine.initCtx();

    const guitarGain = mockCtx.gains[0];
    const convolver = mockCtx.convolvers[0];
    const initialFilterCount = mockCtx.filters.length;
    const initialGainCount = mockCtx.gains.length;

    engine.triggerNote("A3", 1.0, 1.5, 95, "normal", {
      polyphonyCount: 1,
      voiceGroup: "single",
    });

    // Only 2 oscillators (triangle body + sawtooth harmonic) — NO duplicate sine subOsc
    assert.equal(mockCtx.oscillators.length, 2);
    assert.deepEqual(
      mockCtx.oscillators.map((o) => o.type),
      ["triangle", "sawtooth"]
    );

    const voiceFilters = mockCtx.filters.slice(initialFilterCount);
    const woodResonance = voiceFilters.find((f) => f.type === "peaking");
    const dampingFilter = voiceFilters.find((f) => f.type === "lowpass");
    assert.ok(woodResonance);
    assert.ok(dampingFilter);
    assert.equal(woodResonance.frequency.value, PHYSICAL_SYNTH_CONFIG.woodResonanceFreqHz);
    assert.equal(woodResonance.Q.value, 1.2);
    assert.equal(woodResonance.gain.value, 1.5);
    assert.equal(dampingFilter.Q.value, 0.75);

    // Inspect newly created gains: [pluckGain, voiceGain, harmonicGain, releaseGain]
    const voiceGains = mockCtx.gains.slice(initialGainCount);
    assert.equal(voiceGains.length, 4);
    const [pluckGain, voiceGain, harmonicGain, releaseGain] = voiceGains;

    // 2 ms micro fade-in on pluckGain (no instant step jump at startTime)
    assert.equal(pluckGain.gain.calls[0].method, "setValueAtTime");
    assert.equal(pluckGain.gain.calls[0].args[0], 0.0001);
    assert.equal(pluckGain.gain.calls[1].method, "linearRampToValueAtTime");
    assert.ok(Math.abs(pluckGain.gain.calls[1].args[1] - 1.002) < 1e-9);

    // Sawtooth harmonic gain starts at 0.18
    assert.equal(harmonicGain.gain.calls[0].method, "setValueAtTime");
    assert.equal(harmonicGain.gain.calls[0].args[0], 0.18);

    // Voice enters guitarGain only (never bypasses directly to convolver or destination)
    assert.deepEqual(releaseGain.connections, [guitarGain]);
    assert.ok(!voiceGain.connections.includes(convolver));
    assert.ok(
      !(releaseGain.connections as MockAudioNode[]).includes(
        mockCtx.destination
      )
    );
  });

  it("applies 1/sqrt(N) polyphonic gain scaling on 6-string chords vs single notes", () => {
    const { engine, mockCtx } = createTestEngine();
    engine.initCtx();

    const gainsBeforeSingle = mockCtx.gains.length;
    engine.triggerNote("E2", 1.0, 1.5, 96, "normal", {
      polyphonyCount: 1,
      voiceGroup: "single",
    });
    const singleVoiceGain = mockCtx.gains[gainsBeforeSingle + 1];
    const singlePeak = singleVoiceGain.gain.calls[1].args[0];

    const gainsBeforeChord = mockCtx.gains.length;
    engine.playChord("Em", 1.5); // 6 notes; bass root velocity = 96
    const chordFirstVoiceGain = mockCtx.gains[gainsBeforeChord + 1];
    const chordFirstPeak = chordFirstVoiceGain.gain.calls[1].args[0];

    assert.ok(
      Math.abs(chordFirstPeak - singlePeak / Math.sqrt(6)) < 1e-6,
      `Expected 6-string chord peak (${chordFirstPeak}) to equal singlePeak / sqrt(6) (${singlePeak / Math.sqrt(6)})`
    );
  });

  it("soft-releases previous chord (~35 ms) on consecutive chords and enforces polyphony cap <= 16", () => {
    const { engine, mockCtx } = createTestEngine();
    engine.initCtx();

    // 1. Strum Em (6 voices) at t=1.0
    mockCtx.currentTime = 1.0;
    engine.playChord("Em", 2.0);
    assert.equal(engine.getActiveVoiceCount(), 6);

    const firstChordReleaseGain = mockCtx.gains[mockCtx.gains.length - 1 - 4 * 5]; // releaseGain of first voice (started at t=1.0)

    // 2. Advance slightly to t=1.25 and strum G (6 voices from resolveDynamicChordDiagram [3,2,0,0,0,3])
    mockCtx.currentTime = 1.25;
    engine.playChord("G", 2.0);

    // Previous 6 chord voices faded out; only 6 new chord voices remain active
    assert.equal(engine.getActiveVoiceCount(), 6);
    const rampCall = firstChordReleaseGain.gain.calls.find(
      (c) => c.method === "linearRampToValueAtTime"
    );
    assert.ok(rampCall, "Expected 35 ms linear fade-out ramp on previous chord");
    assert.equal(rampCall.args[0], 0.0001);
    assert.ok(
      Math.abs(rampCall.args[1] - (1.25 + CHORD_SOFT_RELEASE_SEC)) < 1e-9
    );

    // 3. Trigger 24 rapid overlapping single notes -> active polyphony must stay <= 16
    for (let i = 0; i < 24; i++) {
      mockCtx.currentTime = 1.3 + i * 0.01;
      engine.playTabNote({ string: 1, fret: i % 12, duration: 2.0 });
      assert.ok(
        engine.getActiveVoiceCount() <= MAX_ACTIVE_POLYPHONY,
        `Active voices ${engine.getActiveVoiceCount()} exceeded cap ${MAX_ACTIVE_POLYPHONY}`
      );
    }
    assert.equal(engine.getActiveVoiceCount(), MAX_ACTIVE_POLYPHONY);

    // 4. stopTabPlayback clears all managed active voices
    engine.stopTabPlayback();
    assert.equal(engine.getActiveVoiceCount(), 0);
  });
});
