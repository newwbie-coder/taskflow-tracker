import { createContext, useContext, useEffect, useState, ReactNode } from 'react';
import { User, Session } from '@supabase/supabase-js';
import { supabase } from '@/integrations/supabase/client';

type AppRole = 'owner' | 'manager' | 'employee';

interface AuthContextType {
  user: User | null;
  session: Session | null;
  roles: AppRole[];
  profile: { full_name: string; email: string } | null;
  loading: boolean;
  signIn: (email: string, password: string) => Promise<{ error: any }>;
  signUp: (email: string, password: string, fullName: string) => Promise<{ error: any }>;
  signOut: () => Promise<void>;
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
  const [profile, setProfile] = useState<{ full_name: string; email: string } | null>(null);
  const [loading, setLoading] = useState(true);

  const fetchUserData = async (userId: string) => {
    const [rolesRes, profileRes] = await Promise.all([
      supabase.from('user_roles').select('role').eq('user_id', userId),
      supabase.from('profiles').select('full_name, email').eq('id', userId).single(),
    ]);
    if (rolesRes.data) setRoles(rolesRes.data.map((r: any) => r.role));
    if (profileRes.data) setProfile(profileRes.data);
  };

  useEffect(() => {
    let initialLoadDone = false;

    const { data: { subscription } } = supabase.auth.onAuthStateChange(
      async (_event, session) => {
        console.log('[Auth] onAuthStateChange event:', _event, 'session:', !!session);
        setSession(session);
        setUser(session?.user ?? null);
        if (session?.user) {
          try {
            await fetchUserData(session.user.id);
          } catch (e) {
            console.error('Failed to fetch user data:', e);
          }
        } else {
          setRoles([]);
          setProfile(null);
        }
        initialLoadDone = true;
        setLoading(false);
      }
    );

    // Fallback: if onAuthStateChange hasn't fired within 3s, force loading to false
    const timeout = setTimeout(() => {
      if (!initialLoadDone) {
        console.warn('[Auth] Timeout: forcing loading to false');
        setLoading(false);
      }
    }, 3000);

    return () => {
      subscription.unsubscribe();
      clearTimeout(timeout);
    };

    return () => subscription.unsubscribe();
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
    await supabase.auth.signOut();
  };

  const isOwner = roles.includes('owner');
  const isManager = roles.includes('manager');
  const isEmployee = roles.includes('employee');
  const highestRole: AppRole = isOwner ? 'owner' : isManager ? 'manager' : 'employee';

  return (
    <AuthContext.Provider value={{ user, session, roles, profile, loading, signIn, signUp, signOut, isOwner, isManager, isEmployee, highestRole }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used within AuthProvider');
  return ctx;
}
