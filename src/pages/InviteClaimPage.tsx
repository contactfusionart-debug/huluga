import React, { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { CheckCircle2, AlertTriangle, LogIn } from 'lucide-react';
import { Button } from '../components/common/Button';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { getSharedSupabaseClient, isSupabaseConfigured } from '../services/supabaseAdapter';

export const InviteClaimPage: React.FC = () => {
  const { token } = useParams<{ token: string }>();
  const { isAuthenticated, loginWithGoogle } = useAuth();
  const { showToast } = useToast();
  const navigate = useNavigate();
  const [status, setStatus] = useState<'idle'|'claiming'|'done'|'error'>('idle');
  const [message, setMessage] = useState('');

  const claim = async () => {
    if (!token) { setStatus('error'); setMessage('Invite link is missing.'); return; }
    if (!isSupabaseConfigured()) { setStatus('error'); setMessage('Supabase is not configured.'); return; }
    setStatus('claiming');
    try {
      const client = getSharedSupabaseClient();
      if (!client) throw new Error('Supabase client unavailable');
      const { data, error } = await client.rpc('claim_group_invite', { p_token: token });
      if (error) throw error;
      const groupId = (data as any)?.group_id || (data as any)?.groupId;
      const profileId = (data as any)?.profile_id || (data as any)?.profileId;
      const { data: sessionData } = await client.auth.getSession();
      const uid = sessionData?.session?.user?.id;
      if (groupId && uid) {
        try {
          window.localStorage.setItem(`huluga_active_group_${uid}`, groupId);
          if (profileId) window.localStorage.setItem(`huluga_active_profile_${uid}`, profileId);
          else window.localStorage.removeItem(`huluga_active_profile_${uid}`);
        } catch {}
      }
      setStatus('done');
      setMessage('You have joined the group. You can now use the app.');
      showToast('Invite accepted.', 'success');
      setTimeout(() => { window.location.hash = '#/'; window.location.reload(); }, 1200);
    } catch (e: any) {
      setStatus('error');
      setMessage(e?.message || 'Could not accept invite.');
    }
  };

  useEffect(() => {
    if (isAuthenticated && token && status === 'idle') { void claim(); }
  }, [isAuthenticated, token]);

  return (
    <div className="min-h-screen flex items-center justify-center p-4 bg-zinc-50 dark:bg-zinc-950">
      <div className="w-full max-w-md rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-6 space-y-4">
        <h1 className="text-lg font-semibold text-zinc-900 dark:text-zinc-100">Group invite</h1>
        {!isAuthenticated ? (
          <>
            <p className="text-sm text-zinc-600 dark:text-zinc-400">Sign in with Google to accept this invite and join the Huluga group.</p>
            <Button variant="primary" size="md" className="w-full min-h-[44px]" onClick={async () => { const r = await loginWithGoogle(); if (!r.success) showToast(r.error || 'Google sign-in failed', 'error'); }} icon={<LogIn className="w-4 h-4" />}>Sign in with Google</Button>
          </>
        ) : status === 'claiming' || status === 'idle' ? (
          <p className="text-sm text-zinc-600 dark:text-zinc-400">Accepting invite...</p>
        ) : status === 'done' ? (
          <div className="flex items-start gap-2 text-emerald-700 dark:text-emerald-400 text-sm"><CheckCircle2 className="w-5 h-5 shrink-0" />{message}</div>
        ) : (
          <div className="space-y-3">
            <div className="flex items-start gap-2 text-amber-700 dark:text-amber-400 text-sm"><AlertTriangle className="w-5 h-5 shrink-0" />{message}</div>
            <Button variant="outline" size="sm" onClick={() => navigate('/login', { replace: true })}>Go to login</Button>
          </div>
        )}
      </div>
    </div>
  );
};
