"use client";

import type { Session, User } from "@supabase/supabase-js";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { hydratePreferences, mergePreferences, usePreferences, type Preferences } from "@/lib/preferences";
import { getSupabase, isSupabaseConfigured } from "@/lib/supabase";

interface AuthContextValue {
  configured: boolean;
  loading: boolean;
  session: Session | null;
  user: User | null;
  signOut: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue>({
  configured: false,
  loading: false,
  session: null,
  user: null,
  signOut: async () => {},
});

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [loading, setLoading] = useState(isSupabaseConfigured);

  useEffect(() => {
    const supabase = getSupabase();
    if (!supabase) return;
    let active = true;
    supabase.auth.getSession().then(({ data }) => {
      if (!active) return;
      setSession(data.session);
      setLoading(false);
    });
    const { data: subscription } = supabase.auth.onAuthStateChange((_event, next) => {
      setSession(next);
      setLoading(false);
    });
    return () => {
      active = false;
      subscription.subscription.unsubscribe();
    };
  }, []);

  // Load account-level preferences once per signed-in user.
  const userId = session?.user.id;
  useEffect(() => {
    const supabase = getSupabase();
    if (!supabase || !userId) return;
    supabase
      .from("profiles")
      .select("preferences")
      .eq("id", userId)
      .maybeSingle()
      .then(({ data }) => {
        const stored = data?.preferences as Partial<Preferences> | null | undefined;
        if (stored && Object.keys(stored).length) hydratePreferences(mergePreferences(stored));
      });
  }, [userId]);

  const signOut = useCallback(async () => {
    await getSupabase()?.auth.signOut();
  }, []);

  const value = useMemo<AuthContextValue>(
    () => ({
      configured: isSupabaseConfigured,
      loading,
      session,
      user: session?.user ?? null,
      signOut,
    }),
    [loading, session, signOut],
  );

  return (
    <AuthContext.Provider value={value}>
      {userId && <PreferencesSync userId={userId} />}
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  return useContext(AuthContext);
}

/** Persists preference changes to the signed-in user's profile (debounced). */
function PreferencesSync({ userId }: { userId: string }) {
  const preferences = usePreferences();
  const firstRun = useRef(true);
  useEffect(() => {
    // Skip the initial value; it was just loaded from (or defaults before) the account.
    if (firstRun.current) {
      firstRun.current = false;
      return;
    }
    const timer = setTimeout(() => {
      getSupabase()
        ?.from("profiles")
        .upsert({ id: userId, preferences })
        .then(() => undefined);
    }, 800);
    return () => clearTimeout(timer);
  }, [preferences, userId]);
  return null;
}
