const TARGET_SAMPLE_RATE = 16000;
const CHUNK_SAMPLES = 1600; // 100ms at 16kHz

class PcmProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this._buffer = new Int16Array(CHUNK_SAMPLES);
    this._offset = 0;
    this._sampleCursor = 0;
  }

  process(inputs) {
    const input = inputs[0];
    if (!input || input.length === 0) {
      return true;
    }

    const channelData = input[0];
    if (!channelData || channelData.length === 0) {
      return true;
    }

    const ratio = sampleRate / TARGET_SAMPLE_RATE;

    // Linearly resample from AudioContext sampleRate to 16kHz Int16 PCM
    while (this._sampleCursor < channelData.length) {
      const idx0 = Math.floor(this._sampleCursor);
      const idx1 = Math.min(idx0 + 1, channelData.length - 1);
      const frac = this._sampleCursor - idx0;
      const sample = channelData[idx0] + (channelData[idx1] - channelData[idx0]) * frac;

      const clamped = Math.max(-1, Math.min(1, sample));
      this._buffer[this._offset++] = clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff;

      if (this._offset >= CHUNK_SAMPLES) {
        const out = this._buffer.slice(0, CHUNK_SAMPLES);
        this.port.postMessage(out.buffer, [out.buffer]);
        this._offset = 0;
      }

      this._sampleCursor += ratio;
    }

    this._sampleCursor -= channelData.length;
    return true;
  }
}

registerProcessor("pcm-processor", PcmProcessor);
