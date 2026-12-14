// Turns microphone audio into 16 kHz mono PCM16 frames of 100 ms, the format the server's WebSocket expects.
const TARGET_RATE = 16000;
const FRAME = TARGET_RATE / 10;

class Capture extends AudioWorkletProcessor {
  constructor() {
    super();
    this.step = sampleRate / TARGET_RATE;
    this.t = 0;
    this.prev = 0;
    this.frame = new Int16Array(FRAME);
    this.filled = 0;
  }

  process(inputs) {
    const input = inputs[0] && inputs[0][0];
    if (!input) return true;
    // this.t runs from -1, where -1 is the last sample of the previous block.
    for (; this.t < input.length - 1; this.t += this.step) {
      const i = Math.floor(this.t);
      const a = i < 0 ? this.prev : input[i];
      const b = input[i + 1];
      const v = Math.max(-1, Math.min(1, a + (b - a) * (this.t - i)));
      this.frame[this.filled++] = v < 0 ? v * 0x8000 : v * 0x7fff;
      if (this.filled === FRAME) {
        this.port.postMessage(this.frame.buffer, [this.frame.buffer]);
        this.frame = new Int16Array(FRAME);
        this.filled = 0;
      }
    }
    this.t -= input.length;
    this.prev = input[input.length - 1];
    return true;
  }
}

registerProcessor('capture', Capture);
