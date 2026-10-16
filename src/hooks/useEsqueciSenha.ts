import { useCallback, useState } from 'react';
import { enviarLinkRedefinicao } from '../services/senhaService';

export const useEsqueciSenha = () => {
  const [enviando, setEnviando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [enviado, setEnviado] = useState(false);

  const enviar = useCallback(async (email: string): Promise<void> => {
    setErro(null);
    setEnviado(false);
    setEnviando(true);
    try {
      await enviarLinkRedefinicao(email);
      // Mensagem neutra mesmo se o e-mail não existir, para não revelar quem tem conta
      setEnviado(true);
    } catch (e) {
      setErro(e instanceof Error ? e.message : 'Não foi possível concluir agora.');
    } finally {
      setEnviando(false);
    }
  }, []);

  const limpar = useCallback(() => {
    setErro(null);
    setEnviado(false);
  }, []);

  return { enviar, enviando, erro, enviado, limpar };
};
