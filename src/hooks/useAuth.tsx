import { createContext, useContext, useEffect, useState, ReactNode } from 'react';
import { User, Session } from '@supabase/supabase-js';
import { supabase } from '@/integrations/supabase/client';

type AppRole = 'owner' | 'manager' | 'employee';

interface AuthContextType {
  user: User | null;
  session: Session | null;
  roles: AppRole[];
  profile: { full_name: string; email: string; phone_e164?: string | null } | null;
  loading: boolean;
  signIn: (email: string, password: string) => Promise<{ error: any }>;
  signUp: (email: string, password: string, fullName: string) => Promise<{ error: any }>;
  signOut: () => Promise<void>;
  updatePhone: (phone: string) => Promise<{ error: any }>;
  resetPassword: (email: string) => Promise<{ error: any }>;
  isOwner: boolean;
  isManager: boolean;
  isEmployee: boolean;
  highestRole: AppRole;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [session, setSession] = useState<Session | null>(null);
  const [roles, setRoles] = useState<AppRole[]>([]);
  const [profile, setProfile] = useState<{ full_name: string; email: string; phone_e164?: string | null } | null>(null);
  const [loading, setLoading] = useState(true);

  const normalisePhone = (phone: string) => phone.replace(/\D/g, '');

  const fetchUserData = async (userId: string) => {
    const [rolesRes, profileRes] = await Promise.all([
      supabase.from('user_roles').select('role').eq('user_id', userId),
      supabase.from('profiles').select('full_name, email, phone_e164').eq('id', userId).single(),
    ]);
    if (rolesRes.data) setRoles(rolesRes.data.map((r: any) => r.role));
    if (profileRes.data) setProfile(profileRes.data);
  };

  useEffect(() => {
    let initialLoadDone = false;

    const { data: { subscription } } = supabase.auth.onAuthStateChange(
      (_event, session) => {
        setSession(session);
        setUser(session?.user ?? null);
        if (session?.user) {
          // Fire-and-forget: don't await to avoid blocking auth event processing
          fetchUserData(session.user.id)
            .catch((e) => console.error('Failed to fetch user data:', e))
            .finally(() => {
              initialLoadDone = true;
              setLoading(false);
            });
        } else {
          setRoles([]);
          setProfile(null);
          initialLoadDone = true;
          setLoading(false);
        }
      }
    );

    // Safety fallback: if auth state hasn't resolved in 3s, stop loading
    const timeout = setTimeout(() => {
      if (!initialLoadDone) {
        setLoading(false);
      }
    }, 3000);

    return () => {
      subscription.unsubscribe();
      clearTimeout(timeout);
    };
  }, []);

  const signIn = async (email: string, password: string) => {
    const { error } = await supabase.auth.signInWithPassword({ email, password });
    return { error };
  };

  const signUp = async (email: string, password: string, fullName: string) => {
    const { error } = await supabase.auth.signUp({
      email,
      password,
      options: { data: { full_name: fullName }, emailRedirectTo: window.location.origin },
    });
    return { error };
  };

  const signOut = async () => {
    await supabase.auth.signOut({ scope: 'local' });
  };

  const resetPassword = async (email: string) => {
    const { error } = await supabase.auth.resetPasswordForEmail(email, {
      redirectTo: `${window.location.origin}/login`,
    });
    return { error };
  };

  const updatePhone = async (phone: string) => {
    if (!user) return { error: new Error('Not authenticated') };
    const normalised = normalisePhone(phone);
    const value = normalised.length > 0 ? normalised : null;
    if (value && (value.length < 8 || value.length > 15)) {
      return { error: new Error('Phone number must be 8-15 digits.') };
    }
    const { error } = await supabase
      .from('profiles')
      .update({ phone_e164: value })
      .eq('id', user.id);
    if (!error && profile) {
      setProfile({ ...profile, phone_e164: value });
    }
    return { error };
  };

  const isOwner = roles.includes('owner');
  const isManager = roles.includes('manager');
  const isEmployee = roles.includes('employee');
  const highestRole: AppRole = isOwner ? 'owner' : isManager ? 'manager' : 'employee';

  return (
    <AuthContext.Provider value={{ user, session, roles, profile, loading, signIn, signUp, signOut, updatePhone, resetPassword, isOwner, isManager, isEmployee, highestRole }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used within AuthProvider');
  return ctx;
}
