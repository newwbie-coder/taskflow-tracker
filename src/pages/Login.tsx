import { useEffect, useState } from 'react';
import { useAuth } from '@/hooks/useAuth';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Label } from '@/components/ui/label';
import { toast } from 'sonner';

function friendlyAuthError(message?: string) {
  const m = (message || '').toLowerCase();
  if (m.includes('invalid login credentials')) return 'Wrong email or password. Please try again.';
  if (m.includes('email not confirmed')) return 'Please confirm your email first — check your inbox for the link.';
  if (m.includes('user already registered')) return 'An account with this email already exists. Try signing in.';
  if (m.includes('invite-only') || m.includes('sign up is invite-only')) {
    return 'This workspace is invite-only. Ask your owner or manager to send you an invite.';
  }
  if (m.includes('rate limit')) return 'Too many attempts. Please wait a moment and try again.';
  if (m.includes('failed to fetch') || m.includes('network')) return 'Network problem — check your connection and try again.';
  return message || 'Authentication failed';
}

export default function Login() {
  const { signIn, resetPassword, needsPasswordSetup, completePasswordSetup } = useAuth();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [loading, setLoading] = useState(false);
  const [resetting, setResetting] = useState(false);

  useEffect(() => {
    const raw = `${window.location.hash.replace(/^#/, '')}&${window.location.search.replace(/^\?/, '')}`;
    const params = new URLSearchParams(raw);
    const code = params.get('error_code') || params.get('error');
    if (!code) return;
    const description = params.get('error_description')?.replace(/\+/g, ' ');
    if (code === 'otp_expired') {
      toast.error('That invite link expired or was already used. Ask for a new one — do not reuse an old link.');
    } else {
      toast.error(description || 'This invite link is invalid.');
    }
    window.history.replaceState(null, '', '/login');
  }, []);

  const handleSetPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (password.length < 6) {
      toast.error('Use at least 6 characters.');
      return;
    }
    if (password !== confirm) {
      toast.error('Those passwords do not match.');
      return;
    }
    setLoading(true);
    try {
      const { error } = await completePasswordSetup(password);
      if (error) throw error;
      toast.success('Password saved. You are in.');
    } catch (err: any) {
      toast.error(friendlyAuthError(err.message));
    } finally {
      setLoading(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    try {
      const { error } = await signIn(email, password);
      if (error) throw error;
    } catch (err: any) {
      toast.error(friendlyAuthError(err.message));
    } finally {
      setLoading(false);
    }
  };

  const handleForgotPassword = async () => {
    if (!email.trim()) {
      toast.error('Enter your email above first, then tap “Forgot password?”');
      return;
    }
    setResetting(true);
    try {
      const { error } = await resetPassword(email.trim());
      if (error) throw error;
      toast.success('Password reset link sent — check your email.');
    } catch (err: any) {
      toast.error(friendlyAuthError(err.message));
    } finally {
      setResetting(false);
    }
  };

  return (
    <div className="min-h-screen flex items-center justify-center bg-background p-4">
      <Card className="w-full max-w-md shadow-xl border-border/50">
        <CardHeader className="text-center pb-2">
          <h1 className="font-display text-3xl font-bold text-primary tracking-tight mb-1">TaskFlow</h1>
          <CardTitle className="text-xl">{needsPasswordSetup ? 'Set your password' : 'Welcome Back'}</CardTitle>
          <CardDescription>
            {needsPasswordSetup
              ? 'Choose a password for this invited account, then you can sign in any time.'
              : 'Sign in with the email your owner or manager invited.'}
          </CardDescription>
        </CardHeader>
        <CardContent>
          {needsPasswordSetup ? (
            <form onSubmit={handleSetPassword} className="space-y-4">
              <div className="space-y-2">
                <Label htmlFor="new-password">New password</Label>
                <Input
                  id="new-password"
                  name="new-password"
                  type="password"
                  autoComplete="new-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  required
                  placeholder="••••••••"
                  minLength={6}
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="confirm-password">Confirm password</Label>
                <Input
                  id="confirm-password"
                  name="confirm-password"
                  type="password"
                  autoComplete="new-password"
                  value={confirm}
                  onChange={(e) => setConfirm(e.target.value)}
                  required
                  placeholder="••••••••"
                  minLength={6}
                />
              </div>
              <Button type="submit" className="w-full" disabled={loading}>
                {loading ? 'Saving…' : 'Save password'}
              </Button>
            </form>
          ) : (
            <form onSubmit={handleSubmit} className="space-y-4">
              <div className="space-y-2">
                <Label htmlFor="email">Email</Label>
                <Input id="email" name="email" type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} required placeholder="you@company.com" />
              </div>
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <Label htmlFor="password">Password</Label>
                  <button
                    type="button"
                    onClick={handleForgotPassword}
                    disabled={resetting}
                    className="text-xs text-muted-foreground hover:text-primary transition-colors disabled:opacity-50"
                  >
                    {resetting ? 'Sending…' : 'Forgot password?'}
                  </button>
                </div>
                <Input
                  id="password"
                  name="password"
                  type="password"
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  required
                  placeholder="••••••••"
                  minLength={6}
                />
              </div>
              <Button type="submit" className="w-full" disabled={loading}>
                {loading ? 'Signing in…' : 'Sign In'}
              </Button>
            </form>
          )}
          <p className="mt-4 text-center text-sm text-muted-foreground">
            No public sign-up. New people join only when an owner or manager sends an invite.
          </p>
        </CardContent>
      </Card>
    </div>
  );
}
