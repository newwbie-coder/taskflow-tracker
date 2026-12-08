import { useState } from 'react';
import { useAuth } from '@/hooks/useAuth';
import { Button } from '@/components/ui/button';
import { toast } from 'sonner';
import { Shield } from 'lucide-react';

export default function PrivacyConsentGate({ children }: { children: React.ReactNode }) {
  const { profile, loading, user, consentPrivacy, needsPasswordSetup } = useAuth();
  const [saving, setSaving] = useState(false);

  if (loading || !user || needsPasswordSetup) return <>{children}</>;
  if (profile?.privacy_consented_at) return <>{children}</>;

  const accept = async () => {
    setSaving(true);
    try {
      const { error } = await consentPrivacy();
      if (error) throw error;
      toast.success('Thanks — you’re set to use TaskFlow.');
    } catch (err: any) {
      toast.error(err?.message || 'Could not save consent');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-background/95 p-4">
      <div className="w-full max-w-lg rounded-xl border border-border bg-card p-6 shadow-xl">
        <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-full bg-primary/10">
          <Shield className="h-6 w-6 text-primary" />
        </div>
        <h1 className="font-display text-xl font-bold text-center">How TaskFlow uses your data</h1>
        <p className="mt-2 text-sm text-muted-foreground text-center">
          Please read this once before using the app. You can still skip camera or location later in
          your phone settings.
        </p>
        <ul className="mt-4 space-y-3 text-sm">
          <li>
            <span className="font-medium">Face attendance:</span> a selfie is stored so we can match
            punch in/out to you. Managers and owners can see that you punched, not a live camera feed.
          </li>
          <li>
            <span className="font-medium">Location:</span> saved only when you punch, start/end a
            task, or while you are working with the app open. Breaks and off-duty time are not tracked.
          </li>
          <li>
            <span className="font-medium">Audio:</span> optional voice notes on tasks, heard by you and
            the people who assign work.
          </li>
        </ul>
        <Button className="mt-6 w-full" onClick={accept} disabled={saving}>
          {saving ? 'Saving…' : 'I understand — continue'}
        </Button>
      </div>
    </div>
  );
}
