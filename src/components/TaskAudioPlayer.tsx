import { useEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { supabase } from '@/integrations/supabase/client';
import { createAudioElement, playAudioElement } from '@/lib/audioPlayback';
import { Play, Pause, Volume2 } from 'lucide-react';
import { toast } from 'sonner';

export default function TaskAudioPlayer({ audioPath }: { audioPath?: string | null }) {
  const [playing, setPlaying] = useState(false);
  const [loading, setLoading] = useState(false);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const blobUrlRef = useRef<string | null>(null);

  useEffect(() => {
    return () => {
      audioRef.current?.pause();
      if (blobUrlRef.current) URL.revokeObjectURL(blobUrlRef.current);
    };
  }, []);

  if (!audioPath) return null;

  const ensureAudio = async () => {
    if (audioRef.current) return audioRef.current;
    setLoading(true);
    try {
      // Download via authenticated client — more reliable than signed URL on some mobile browsers
      const { data, error } = await supabase.storage.from('task-audio').download(audioPath);
      if (error) throw error;
      if (!data || data.size === 0) throw new Error('Audio file is empty');

      const blobUrl = URL.createObjectURL(data);
      blobUrlRef.current = blobUrl;
      const el = createAudioElement(blobUrl);
      el.onended = () => setPlaying(false);
      el.onpause = () => {
        if (el.ended || el.paused) setPlaying(false);
      };
      el.onerror = () => toast.error('Could not play this audio format on this device');
      audioRef.current = el;
      return el;
    } catch (err: any) {
      toast.error(err.message || 'Could not load audio');
      return null;
    } finally {
      setLoading(false);
    }
  };

  const toggle = async () => {
    try {
      const el = await ensureAudio();
      if (!el) return;

      if (!el.paused && !el.ended) {
        el.pause();
        setPlaying(false);
        return;
      }

      await playAudioElement(el);
      setPlaying(true);
    } catch (err: any) {
      setPlaying(false);
      toast.error(err?.message || 'Playback failed — try another browser or re-record as m4a/mp3');
    }
  };

  return (
    <Button
      type="button"
      size="sm"
      variant="outline"
      className="shrink-0"
      disabled={loading}
      onClick={(e) => {
        e.stopPropagation();
        toggle();
      }}
    >
      {playing ? <Pause className="w-3.5 h-3.5 mr-1" /> : <Play className="w-3.5 h-3.5 mr-1" />}
      <Volume2 className="w-3.5 h-3.5 mr-1" />
      Audio
    </Button>
  );
}
