import { useEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { AudioRecorder, extensionForMime, type AudioRecording } from '@/lib/audioRecorder';
import { requestMicrophonePermission, isSecureMediaContext } from '@/lib/native';
import { createAudioElement, playAudioElement } from '@/lib/audioPlayback';
import { Mic, Square, Trash2, Play, Pause, ShieldCheck, Upload } from 'lucide-react';
import { toast } from 'sonner';

type Props = {
  recording: AudioRecording | null;
  onChange: (recording: AudioRecording | null) => void;
};

export default function AudioDescriptionRecorder({ recording, onChange }: Props) {
  const [recorder] = useState(() => new AudioRecorder());
  const [isRecording, setIsRecording] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [audioEl, setAudioEl] = useState<HTMLAudioElement | null>(null);
  const [micReady, setMicReady] = useState(false);
  const [permBusy, setPermBusy] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const secure = isSecureMediaContext();

  useEffect(() => {
    if (!isRecording) return;
    const id = window.setInterval(() => setElapsed((e) => e + 1), 1000);
    return () => window.clearInterval(id);
  }, [isRecording]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      if (!secure) return;
      const perm = await requestMicrophonePermission();
      if (!cancelled && perm.ok) setMicReady(true);
    })();
    return () => {
      cancelled = true;
      recorder.cancel();
      if (recording?.url) URL.revokeObjectURL(recording.url);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const enableMic = async () => {
    setPermBusy(true);
    try {
      const perm = await requestMicrophonePermission();
      if (perm.ok) {
        setMicReady(true);
        toast.success('Microphone ready');
      } else {
        setMicReady(false);
        toast.error(perm.message || 'Microphone not available');
      }
    } finally {
      setPermBusy(false);
    }
  };

  const start = async () => {
    try {
      if (!micReady) {
        const perm = await requestMicrophonePermission();
        if (!perm.ok) {
          toast.error(perm.message || 'Allow microphone first');
          return;
        }
        setMicReady(true);
      }
      setElapsed(0);
      await recorder.start();
      setIsRecording(true);
    } catch (err: any) {
      toast.error(err.message || 'Could not start microphone');
    }
  };

  const stop = async () => {
    try {
      const result = await recorder.stop();
      setIsRecording(false);
      if (recording?.url) URL.revokeObjectURL(recording.url);
      onChange(result);
    } catch (err: any) {
      setIsRecording(false);
      toast.error(err.message || 'Could not save recording');
    }
  };

  const clear = () => {
    if (recording?.url) URL.revokeObjectURL(recording.url);
    audioEl?.pause();
    setPlaying(false);
    setAudioEl(null);
    onChange(null);
  };

  useEffect(() => {
    // New recording → drop old preview element
    audioEl?.pause();
    setAudioEl(null);
    setPlaying(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [recording?.url]);

  const onPickFile = (file: File | null) => {
    if (!file) return;
    if (!file.type.startsWith('audio/') && !file.name.match(/\.(m4a|mp3|wav|ogg|webm|aac)$/i)) {
      toast.error('Please choose an audio file');
      return;
    }
    if (recording?.url) URL.revokeObjectURL(recording.url);
    const url = URL.createObjectURL(file);
    onChange({
      blob: file,
      mimeType: file.type || 'audio/mp4',
      durationMs: 0,
      url,
    });
    toast.success('Audio file attached');
  };

  const togglePlay = async () => {
    if (!recording) return;
    try {
      if (!audioEl) {
        const el = createAudioElement(recording.url);
        el.onended = () => setPlaying(false);
        el.onerror = () => toast.error('Preview failed — recording may be empty or unsupported');
        setAudioEl(el);
        await playAudioElement(el);
        setPlaying(true);
        return;
      }
      if (playing) {
        audioEl.pause();
        setPlaying(false);
      } else {
        await playAudioElement(audioEl);
        setPlaying(true);
      }
    } catch (err: any) {
      setPlaying(false);
      toast.error(err?.message || 'Could not play preview');
    }
  };

  return (
    <div className="space-y-2 rounded-lg border border-border/60 p-3">
      <Label>Audio description (optional)</Label>
      <p className="text-xs text-muted-foreground">
        {secure
          ? 'Tap Record, speak, then Stop — no time limit. Or upload a voice note.'
          : 'Open the https:// link (not http://) for microphone access, or upload an audio file.'}
      </p>
      <input
        ref={fileRef}
        type="file"
        accept="audio/*,.m4a,.mp3,.wav,.ogg,.webm,.aac"
        className="hidden"
        onChange={(e) => onPickFile(e.target.files?.[0] || null)}
      />
      <div className="flex flex-wrap gap-2">
        <Button type="button" variant="outline" size="sm" disabled={permBusy || !secure} onClick={enableMic}>
          <ShieldCheck className="w-4 h-4 mr-1" />
          {micReady ? 'Mic enabled' : 'Allow microphone'}
        </Button>
        {!isRecording && !recording && (
          <>
            <Button type="button" variant="secondary" size="sm" disabled={!secure} onClick={start}>
              <Mic className="w-4 h-4 mr-1" /> Record
            </Button>
            <Button type="button" variant="outline" size="sm" onClick={() => fileRef.current?.click()}>
              <Upload className="w-4 h-4 mr-1" /> Upload audio
            </Button>
          </>
        )}
        {isRecording && (
          <Button type="button" variant="destructive" size="sm" onClick={stop}>
            <Square className="w-4 h-4 mr-1" /> Stop ({elapsed}s)
          </Button>
        )}
        {recording && !isRecording && (
          <>
            <Button type="button" variant="outline" size="sm" onClick={togglePlay}>
              {playing ? <Pause className="w-4 h-4 mr-1" /> : <Play className="w-4 h-4 mr-1" />}
              {playing ? 'Pause' : 'Preview'}
            </Button>
            <Button type="button" variant="ghost" size="sm" onClick={clear}>
              <Trash2 className="w-4 h-4 mr-1" /> Remove
            </Button>
            <span className="text-xs text-muted-foreground self-center">
              {recording.durationMs
                ? `${(recording.durationMs / 1000).toFixed(0)}s · `
                : ''}
              {extensionForMime(recording.mimeType)}
            </span>
          </>
        )}
      </div>
    </div>
  );
}
