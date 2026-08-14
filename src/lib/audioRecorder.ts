import { isSecureMediaContext, requestMicrophonePermission } from '@/lib/native';
import { isLikelyIOS } from '@/lib/audioPlayback';

export type AudioRecording = {
  blob: Blob;
  mimeType: string;
  durationMs: number;
  url: string;
};

function pickRecorderMimeType(): string {
  if (typeof MediaRecorder === 'undefined') return '';
  const candidates = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/aac'];
  return candidates.find((t) => MediaRecorder.isTypeSupported(t)) || '';
}

/** Encode Float32 mono PCM as 16-bit WAV. */
function encodeWav(samples: Float32Array, sampleRate: number): Blob {
  const numChannels = 1;
  const bitsPerSample = 16;
  const blockAlign = (numChannels * bitsPerSample) / 8;
  const byteRate = sampleRate * blockAlign;
  const dataSize = samples.length * 2;
  const buffer = new ArrayBuffer(44 + dataSize);
  const view = new DataView(buffer);

  const writeStr = (offset: number, str: string) => {
    for (let i = 0; i < str.length; i++) view.setUint8(offset + i, str.charCodeAt(i));
  };

  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + dataSize, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, numChannels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, byteRate, true);
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, bitsPerSample, true);
  writeStr(36, 'data');
  view.setUint32(40, dataSize, true);

  let offset = 44;
  for (let i = 0; i < samples.length; i++, offset += 2) {
    const s = Math.max(-1, Math.min(1, samples[i]));
    view.setInt16(offset, s < 0 ? s * 0x8000 : s * 0x7fff, true);
  }

  return new Blob([buffer], { type: 'audio/wav' });
}

/**
 * iOS Safari MediaRecorder often returns empty/unplayable blobs for audio.
 * Capture PCM via Web Audio instead and wrap as WAV (always playable).
 */
class WavCapture {
  private stream: MediaStream | null = null;
  private ctx: AudioContext | null = null;
  private processor: ScriptProcessorNode | null = null;
  private source: MediaStreamAudioSourceNode | null = null;
  private chunks: Float32Array[] = [];
  private startedAt = 0;

  async start() {
    this.stream = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: true, noiseSuppression: true },
      video: false,
    });
    const AC = window.AudioContext || (window as any).webkitAudioContext;
    this.ctx = new AC();
    if (this.ctx.state === 'suspended') await this.ctx.resume();

    this.source = this.ctx.createMediaStreamSource(this.stream);
    // 4096 buffer is widely supported; ScriptProcessor is deprecated but reliable on iOS
    this.processor = this.ctx.createScriptProcessor(4096, 1, 1);
    this.chunks = [];
    this.processor.onaudioprocess = (e) => {
      const input = e.inputBuffer.getChannelData(0);
      this.chunks.push(new Float32Array(input));
    };
    this.source.connect(this.processor);
    // Must connect to destination for onaudioprocess to fire; mute so user hears nothing
    const mute = this.ctx.createGain();
    mute.gain.value = 0;
    this.processor.connect(mute);
    mute.connect(this.ctx.destination);
    this.startedAt = Date.now();
  }

  stop(): AudioRecording {
    const sampleRate = this.ctx?.sampleRate || 44100;
    const durationMs = Date.now() - this.startedAt;

    if (this.processor) {
      this.processor.onaudioprocess = null;
      try {
        this.processor.disconnect();
      } catch {
        /* ignore */
      }
    }
    try {
      this.source?.disconnect();
    } catch {
      /* ignore */
    }
    this.stream?.getTracks().forEach((t) => t.stop());
    void this.ctx?.close();

    const total = this.chunks.reduce((n, c) => n + c.length, 0);
    const merged = new Float32Array(total);
    let offset = 0;
    for (const c of this.chunks) {
      merged.set(c, offset);
      offset += c.length;
    }

    this.stream = null;
    this.ctx = null;
    this.processor = null;
    this.source = null;
    this.chunks = [];

    if (total < 100) {
      throw new Error('No microphone audio captured. Check Mic access for Safari, then try again — or use Upload audio.');
    }

    const blob = encodeWav(merged, sampleRate);
    return {
      blob,
      mimeType: 'audio/wav',
      durationMs,
      url: URL.createObjectURL(blob),
    };
  }

  cancel() {
    if (this.processor) this.processor.onaudioprocess = null;
    try {
      this.processor?.disconnect();
      this.source?.disconnect();
    } catch {
      /* ignore */
    }
    this.stream?.getTracks().forEach((t) => t.stop());
    void this.ctx?.close();
    this.stream = null;
    this.ctx = null;
    this.processor = null;
    this.source = null;
    this.chunks = [];
  }
}

export class AudioRecorder {
  private mediaRecorder: MediaRecorder | null = null;
  private chunks: BlobPart[] = [];
  private startedAt = 0;
  private stream: MediaStream | null = null;
  private wav: WavCapture | null = null;
  private useWav = false;

  async start() {
    if (!isSecureMediaContext()) {
      throw new Error(
        'Microphone needs HTTPS. Open https://… (not http://). On iPhone accept the certificate warning first.'
      );
    }
    if (!navigator.mediaDevices?.getUserMedia) {
      throw new Error('Microphone is not available in this browser');
    }

    const perm = await requestMicrophonePermission();
    if (!perm.ok) throw new Error(perm.message || 'Microphone permission required');

    // iOS: skip MediaRecorder — it frequently saves empty files
    this.useWav = isLikelyIOS() || typeof MediaRecorder === 'undefined';
    if (this.useWav) {
      this.wav = new WavCapture();
      await this.wav.start();
      return;
    }

    this.stream = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: true, noiseSuppression: true },
      video: false,
    });

    const mimeType = pickRecorderMimeType();
    this.mediaRecorder = mimeType
      ? new MediaRecorder(this.stream, { mimeType })
      : new MediaRecorder(this.stream);
    this.chunks = [];
    this.mediaRecorder.ondataavailable = (e) => {
      if (e.data && e.data.size > 0) this.chunks.push(e.data);
    };
    this.startedAt = Date.now();
    this.mediaRecorder.start();
  }

  async stop(): Promise<AudioRecording> {
    if (this.useWav && this.wav) {
      const result = this.wav.stop();
      this.wav = null;
      return result;
    }

    const recorder = this.mediaRecorder;
    if (!recorder) throw new Error('Recorder was not started');

    const blob = await new Promise<Blob>((resolve, reject) => {
      const finish = () => {
        const type = recorder.mimeType || 'audio/webm';
        resolve(new Blob(this.chunks, { type }));
      };
      recorder.ondataavailable = (e) => {
        if (e.data && e.data.size > 0) this.chunks.push(e.data);
      };
      recorder.onstop = finish;
      recorder.onerror = () => reject(new Error('Recording failed'));
      try {
        if (recorder.state === 'recording') recorder.stop();
        else finish();
      } catch (e) {
        reject(e);
      }
    });

    this.cleanupMedia();

    if (!blob.size) {
      // Fallback: try WAV path once if MediaRecorder failed empty
      throw new Error('No audio data was saved. Use Upload audio, or try again.');
    }

    return {
      blob,
      mimeType: blob.type || 'audio/webm',
      durationMs: Date.now() - this.startedAt,
      url: URL.createObjectURL(blob),
    };
  }

  cancel() {
    if (this.wav) {
      this.wav.cancel();
      this.wav = null;
    }
    try {
      this.mediaRecorder?.stop();
    } catch {
      /* ignore */
    }
    this.cleanupMedia();
  }

  private cleanupMedia() {
    this.stream?.getTracks().forEach((t) => t.stop());
    this.stream = null;
    this.mediaRecorder = null;
    this.chunks = [];
  }
}

export function extensionForMime(mimeType: string) {
  if (mimeType.includes('wav')) return 'wav';
  if (mimeType.includes('mp4') || mimeType.includes('m4a') || mimeType.includes('aac')) return 'm4a';
  if (mimeType.includes('mpeg')) return 'mp3';
  if (mimeType.includes('ogg')) return 'ogg';
  return 'webm';
}

export function storageContentType(mimeType: string) {
  if (!mimeType || mimeType === 'application/octet-stream') {
    return isLikelyIOS() ? 'audio/wav' : 'audio/webm';
  }
  if (mimeType.includes('aac') || mimeType === 'audio/x-m4a') return 'audio/mp4';
  if (mimeType.startsWith('audio/')) return mimeType.split(';')[0].trim();
  return mimeType;
}
