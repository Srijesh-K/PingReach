/**
 * Cross-browser voice note recording helper.
 * Uses native MediaRecorder as primary capture (never relies on ScriptProcessorNode
 * dead-graph routing), tracks live mic amplitude via AnalyserNode, and converts
 * recorded audio to 16 kHz, 16-bit mono PCM WAV when <= 4.5 MB so every browser
 * and mobile OS (Chrome, Safari/iOS, Firefox, Edge) can play and scrub it reliably.
 */

const TARGET_SAMPLE_RATE = 16000;
const MAX_WAV_BYTES = 4.5 * 1024 * 1024;

export interface AudioInputOption {
  deviceId: string;
  label: string;
}

export interface ActiveVoiceCapture {
  micLabel: string;
  deviceId: string;
  stop: (cancelled: boolean) => Promise<{ blob: Blob; mime: string; ext: string } | null>;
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

function mixAudioBufferToMono(audioBuffer: AudioBuffer): Float32Array {
  const len = audioBuffer.length;
  const numChannels = audioBuffer.numberOfChannels;
  if (numChannels === 1) {
    return audioBuffer.getChannelData(0);
  }
  const mixed = new Float32Array(len);
  for (let ch = 0; ch < numChannels; ch++) {
    const chData = audioBuffer.getChannelData(ch);
    for (let i = 0; i < len; i++) {
      mixed[i] += chData[i] / numChannels;
    }
  }
  return mixed;
}

export function encodeWavFromMonoSamples(
  samples: Float32Array,
  inputSampleRate: number
): { blob: Blob; peak: number } {
  const resampled = downsampleLinear(samples, inputSampleRate, TARGET_SAMPLE_RATE);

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
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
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

export async function listAudioInputDevices(): Promise<AudioInputOption[]> {
  if (!navigator.mediaDevices?.enumerateDevices) return [];
  try {
    const devices = await navigator.mediaDevices.enumerateDevices();
    return devices
      .filter((d) => d.kind === 'audioinput')
      .map((d, idx) => ({
        deviceId: d.deviceId,
        label: d.label || `Microphone ${idx + 1}`,
      }));
  } catch {
    return [];
  }
}

export async function startVoiceCapture(params: {
  deviceId?: string;
  audioContext?: AudioContext | null;
  onLevel?: (level: number) => void;
}): Promise<ActiveVoiceCapture> {
  if (typeof MediaRecorder === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
    throw new Error('Voice recording is not supported in this browser.');
  }

  const { deviceId, audioContext, onLevel } = params;
  let stream: MediaStream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({
      audio: deviceId ? { deviceId: { exact: deviceId } } : true,
    });
  } catch (err) {
    if (deviceId) {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    } else {
      throw err;
    }
  }

  const audioTrack = stream.getAudioTracks()[0];
  const micLabel = audioTrack?.label || 'Default Microphone';
  const activeDeviceId = audioTrack?.getSettings?.().deviceId || '';

  const preferredTypes = [
    { mime: 'audio/webm;codecs=opus', ext: 'webm' },
    { mime: 'audio/webm', ext: 'webm' },
    { mime: 'audio/mp4', ext: 'm4a' },
    { mime: 'audio/ogg;codecs=opus', ext: 'ogg' },
  ];
  const supported = preferredTypes.find((t) => MediaRecorder.isTypeSupported(t.mime));
  const recorder = supported
    ? new MediaRecorder(stream, { mimeType: supported.mime })
    : new MediaRecorder(stream);

  const resolvedMime = (recorder.mimeType || supported?.mime || 'audio/webm').split(';')[0];
  const resolvedExt =
    supported?.ext ||
    (resolvedMime.includes('mp4') ? 'm4a' : resolvedMime.includes('ogg') ? 'ogg' : 'webm');

  const chunks: Blob[] = [];
  recorder.ondataavailable = (event) => {
    if (event.data && event.data.size > 0) {
      chunks.push(event.data);
    }
  };

  // Optional live level meter via AnalyserNode (does not alter MediaRecorder stream)
  let sourceNode: MediaStreamAudioSourceNode | null = null;
  let analyserNode: AnalyserNode | null = null;
  let levelTimer: number | null = null;
  let maxObservedLevel = 0;

  if (audioContext && onLevel) {
    try {
      if (audioContext.state === 'suspended') {
        await audioContext.resume().catch(() => {});
      }
      sourceNode = audioContext.createMediaStreamSource(stream);
      analyserNode = audioContext.createAnalyser();
      analyserNode.fftSize = 1024;
      sourceNode.connect(analyserNode);

      const timeData = new Uint8Array(analyserNode.fftSize);
      levelTimer = window.setInterval(() => {
        if (!analyserNode) return;
        analyserNode.getByteTimeDomainData(timeData);
        let peakDev = 0;
        for (let i = 0; i < timeData.length; i++) {
          const dev = Math.abs((timeData[i] - 128) / 128);
          if (dev > peakDev) peakDev = dev;
        }
        if (peakDev > maxObservedLevel) maxObservedLevel = peakDev;
        onLevel(Math.min(1, peakDev * 4));
      }, 80);
    } catch {
      // Live meter is purely visual; recording continues even if Web Audio fails
    }
  }

  const stopPromise = new Promise<Blob>((resolve) => {
    recorder.onstop = () => {
      resolve(new Blob(chunks, { type: resolvedMime }));
    };
  });

  // Start without a timeslice so the container header & duration remain intact
  recorder.start();

  let finalized = false;

  return {
    micLabel,
    deviceId: activeDeviceId,
    stop: async (cancelled: boolean) => {
      if (finalized) return null;
      finalized = true;

      if (levelTimer !== null) {
        window.clearInterval(levelTimer);
        levelTimer = null;
      }
      try {
        sourceNode?.disconnect();
      } catch {}
      try {
        analyserNode?.disconnect();
      } catch {}

      if (recorder.state !== 'inactive') {
        try {
          recorder.stop();
        } catch {}
      }

      const rawBlob = await stopPromise;

      stream.getTracks().forEach((track) => {
        try {
          track.stop();
        } catch {}
      });

      if (audioContext && audioContext.state !== 'closed') {
        audioContext.close().catch(() => {});
      }

      if (cancelled || rawBlob.size === 0) {
        return null;
      }

      // Decode via AudioContext to validate non-silent capture and normalize to universal 16kHz WAV
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;

      if (AudioCtx) {
        let decodeCtx: AudioContext | null = null;
        try {
          decodeCtx = new AudioCtx();
          const arrayBuf = await rawBlob.arrayBuffer();
          const decoded = await decodeCtx.decodeAudioData(arrayBuf);
          const mono = mixAudioBufferToMono(decoded);
          const { blob: wavBlob, peak } = encodeWavFromMonoSamples(mono, decoded.sampleRate);

          if (peak < 0.00001 && maxObservedLevel < 0.0001) {
            throw new Error(
              `No sound captured from "${micLabel}". Check your mic/permissions or open boltinc.xyz in your main browser.`
            );
          }

          if (wavBlob.size > 44 && wavBlob.size <= MAX_WAV_BYTES) {
            return { blob: wavBlob, mime: 'audio/wav', ext: 'wav' };
          }
        } catch (decodeErr) {
          if (
            decodeErr instanceof Error &&
            decodeErr.message.startsWith('No sound captured from')
          ) {
            throw decodeErr;
          }
          // Fall back to original MediaRecorder blob if decodeAudioData is unsupported
        } finally {
          if (decodeCtx && decodeCtx.state !== 'closed') {
            decodeCtx.close().catch(() => {});
          }
        }
      }

      return { blob: rawBlob, mime: resolvedMime, ext: resolvedExt };
    },
  };
}
