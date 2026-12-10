/**
 * Cross-browser voice note recording helper.
 * Captures microphone audio via Web Audio API and encodes it as
 * 16 kHz, 16-bit mono PCM WAV so every browser and mobile device
 * (Chrome, Safari/iOS, Firefox, Edge) can play and scrub it reliably.
 */

const TARGET_SAMPLE_RATE = 16000;

export interface ActiveVoiceCapture {
  stop: (cancelled: boolean) => Promise<Blob | null>;
}

function mergeFloat32Chunks(chunks: Float32Array[]): Float32Array {
  let totalLength = 0;
  for (const c of chunks) {
    totalLength += c.length;
  }
  const merged = new Float32Array(totalLength);
  let offset = 0;
  for (const c of chunks) {
    merged.set(c, offset);
    offset += c.length;
  }
  return merged;
}

function downsampleLinear(
  samples: Float32Array,
  inputRate: number,
  outputRate: number
): Float32Array {
  if (inputRate <= outputRate || samples.length === 0) {
    return samples;
  }
  const ratio = inputRate / outputRate;
  const newLength = Math.max(1, Math.round(samples.length / ratio));
  const result = new Float32Array(newLength);
  for (let i = 0; i < newLength; i++) {
    const pos = i * ratio;
    const idx = Math.floor(pos);
    const frac = pos - idx;
    const s0 = samples[idx] ?? 0;
    const s1 = samples[Math.min(idx + 1, samples.length - 1)] ?? s0;
    result[i] = s0 + (s1 - s0) * frac;
  }
  return result;
}

function writeAscii(view: DataView, offset: number, text: string): void {
  for (let i = 0; i < text.length; i++) {
    view.setUint8(offset + i, text.charCodeAt(i));
  }
}

export function encodeWavBlob(
  chunks: Float32Array[],
  inputSampleRate: number
): { blob: Blob; peak: number } {
  const merged = mergeFloat32Chunks(chunks);
  const resampled = downsampleLinear(merged, inputSampleRate, TARGET_SAMPLE_RATE);

  let peak = 0;
  for (let i = 0; i < resampled.length; i++) {
    const abs = Math.abs(resampled[i]);
    if (abs > peak) peak = abs;
  }

  // Gently boost quiet microphones so voice notes remain clearly audible
  const gain = peak > 0.002 && peak < 0.35 ? Math.min(4, 0.7 / peak) : 1;

  const sampleRate = inputSampleRate < TARGET_SAMPLE_RATE ? inputSampleRate : TARGET_SAMPLE_RATE;
  const numChannels = 1;
  const bitsPerSample = 16;
  const dataByteLength = resampled.length * 2;
  const buffer = new ArrayBuffer(44 + dataByteLength);
  const view = new DataView(buffer);

  writeAscii(view, 0, 'RIFF');
  view.setUint32(4, 36 + dataByteLength, true);
  writeAscii(view, 8, 'WAVE');
  writeAscii(view, 12, 'fmt ');
  view.setUint32(16, 16, true); // PCM header size
  view.setUint16(20, 1, true); // PCM format
  view.setUint16(22, numChannels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, (sampleRate * numChannels * bitsPerSample) / 8, true);
  view.setUint16(32, (numChannels * bitsPerSample) / 8, true);
  view.setUint16(34, bitsPerSample, true);
  writeAscii(view, 36, 'data');
  view.setUint32(40, dataByteLength, true);

  let writeOffset = 44;
  for (let i = 0; i < resampled.length; i++) {
    const s = Math.max(-1, Math.min(1, resampled[i] * gain));
    const int16 = s < 0 ? s * 0x8000 : s * 0x7fff;
    view.setInt16(writeOffset, int16, true);
    writeOffset += 2;
  }

  return {
    blob: new Blob([buffer], { type: 'audio/wav' }),
    peak,
  };
}

/**
 * Starts microphone capture and returns a controller that stops and encodes a WAV file.
 * Accepts a pre-created AudioContext (created synchronously inside the click handler for Safari).
 */
export async function startWavVoiceCapture(params: {
  audioContext: AudioContext;
  onLevel?: (level: number) => void;
}): Promise<ActiveVoiceCapture> {
  let stream: MediaStream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({
      audio: {
        echoCancellation: true,
        autoGainControl: true,
      },
    });
  } catch {
    stream = await navigator.mediaDevices.getUserMedia({ audio: true });
  }

  const { audioContext, onLevel } = params;
  if (audioContext.state === 'suspended') {
    await audioContext.resume().catch(() => {});
  }

  const source = audioContext.createMediaStreamSource(stream);
  const processor = audioContext.createScriptProcessor(4096, 1, 1);
  const silentGain = audioContext.createGain();
  silentGain.gain.value = 0;

  const pcmChunks: Float32Array[] = [];
  let stopped = false;

  processor.onaudioprocess = (event) => {
    if (stopped) return;
    const input = event.inputBuffer.getChannelData(0);
    const copy = new Float32Array(input.length);
    copy.set(input);
    pcmChunks.push(copy);

    if (onLevel) {
      let sumSq = 0;
      for (let i = 0; i < copy.length; i++) {
        sumSq += copy[i] * copy[i];
      }
      const rms = Math.sqrt(sumSq / copy.length);
      onLevel(Math.min(1, rms * 5));
    }
  };

  source.connect(processor);
  processor.connect(silentGain);
  silentGain.connect(audioContext.destination);

  const sampleRate = audioContext.sampleRate || 48000;

  return {
    stop: async (cancelled: boolean): Promise<Blob | null> => {
      if (stopped) return null;
      stopped = true;

      try {
        processor.disconnect();
      } catch {}
      try {
        source.disconnect();
      } catch {}
      try {
        silentGain.disconnect();
      } catch {}
      stream.getTracks().forEach((track) => {
        try {
          track.stop();
        } catch {}
      });
      try {
        if (audioContext.state !== 'closed') {
          await audioContext.close();
        }
      } catch {}

      if (cancelled || pcmChunks.length === 0) {
        return null;
      }

      const { blob, peak } = encodeWavBlob(pcmChunks, sampleRate);
      if (blob.size <= 44 || peak < 0.00001) {
        throw new Error('No sound detected from your microphone. Check mic permissions or unmute your mic.');
      }
      return blob;
    },
  };
}
