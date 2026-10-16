import React, { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, AppState, View } from 'react-native';
import { Session } from '@supabase/supabase-js';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { abertoPorLinkDeSenha, supabase } from '../lib/supabase';
import AuthStack from './AuthStack';
import AppStack from './AppStack';
import DefinirNovaSenhaScreen from '../screens/auth/DefinirNovaSenhaScreen';

const LAST_ACTIVE_KEY = '@falagrana:last_active';
// Exige novo login após 7 dias sem abrir o app
const SESSION_TIMEOUT_MS = 3 * 24 * 60 * 60 * 1000;

export default function RootNavigator() {
  const [session, setSession] = useState<Session | null>(null);
  const [loading, setLoading] = useState(true);
  // Sessão aberta pelo link de troca de senha: mostra a tela de nova senha antes do app
  const [definindoSenha, setDefinindoSenha] = useState(abertoPorLinkDeSenha);

  // Ref para acessar a sessão atual sem criar closures stale nos handlers de AppState
  const sessionRef = useRef<Session | null>(null);
  sessionRef.current = session;

  const checkSessionTimeout = async () => {
    if (!sessionRef.current) return;

    try {
      const stored = await AsyncStorage.getItem(LAST_ACTIVE_KEY);
      if (stored && Date.now() - Number(stored) > SESSION_TIMEOUT_MS) {
        await supabase.auth.signOut();
        await AsyncStorage.removeItem(LAST_ACTIVE_KEY);
        return;
      }
    } catch {}

    await AsyncStorage.setItem(LAST_ACTIVE_KEY, String(Date.now()));
  };

  useEffect(() => {
    let mounted = true;

    supabase.auth.getSession().then(({ data, error }) => {
      if (error) console.log('Erro getSession:', error.message);
      if (mounted) {
        setSession(data.session ?? null);
        setLoading(false);
      }
    });

    const { data: listener } = supabase.auth.onAuthStateChange((event, newSession) => {
      if (!mounted) return;
      setSession(newSession ?? null);
      if (event === 'PASSWORD_RECOVERY') setDefinindoSenha(true);
    });

    return () => {
      mounted = false;
      listener.subscription.unsubscribe();
    };
  }, []);

  // Verifica timeout quando a sessão é (re)estabelecida
  useEffect(() => {
    if (session) {
      checkSessionTimeout();
    } else {
      AsyncStorage.removeItem(LAST_ACTIVE_KEY).catch(() => {});
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session]);

  // Verifica timeout ao voltar para o foreground
  useEffect(() => {
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') checkSessionTimeout();
    });
    return () => sub.remove();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (loading) {
    return (
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}>
        <ActivityIndicator size="large" />
      </View>
    );
  }

  if (session && definindoSenha) {
    return (
      <DefinirNovaSenhaScreen
        onConcluido={() => setDefinindoSenha(false)}
        onCancelar={() => {
          // O link abriu uma sessão sem senha: ao desistir, encerra para não deixar o app logado
          setDefinindoSenha(false);
          supabase.auth.signOut().catch(() => {});
        }}
      />
    );
  }

  return session ? <AppStack /> : <AuthStack />;
}
