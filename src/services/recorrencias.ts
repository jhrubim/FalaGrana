// src/services/recorrencias.ts
// Lançamentos recorrentes mensais: cria o modelo e mantém as previsões (pendentes) à frente.
import { supabase } from '../lib/supabase';
import { normalizarTexto } from '../utils/importacaoExtrato';
import { dataDoMes, mesesParaGerar, ymAdd, ymDe, HORIZONTE_MESES } from '../utils/recorrencia';

export type TipoRecorrencia = 'receita' | 'despesa';

export type Recorrencia = {
  id: string;
  grupo_id: string;
  tipo: TipoRecorrencia;
  descricao: string;
  valor: number;
  dia_mes: number;
  conta_id: string | null;
  categoria_id: string | null;
  grupo: string | null;
  subgrupo: string | null;
  data_inicio: string;
  ativa: boolean;
  gerado_ate: string | null;
};

export type DadosRecorrencia = {
  tipo: TipoRecorrencia;
  descricao: string;
  valor: number;
  diaMes: number;
  contaId: string;
  categoriaId: string;
  grupo: string | null;
  subgrupo: string | null;
};

async function usuarioId(): Promise<string> {
  const { data, error } = await supabase.auth.getUser();
  if (error || !data?.user?.id) throw new Error('Usuário não autenticado.');
  return data.user.id;
}

/** Linha de `transacoes` para uma ocorrência (previsão pendente) de uma recorrência. */
function linhaOcorrencia(rec: Recorrencia, userId: string, ym: string) {
  const data = dataDoMes(ym, rec.dia_mes);
  return {
    grupo_id: rec.grupo_id,
    usuario_id: userId,
    conta_id: rec.conta_id,
    categoria_id: rec.categoria_id,
    grupo: rec.grupo,
    subgrupo: rec.subgrupo,
    tipo: rec.tipo,
    data_despesa: data,
    data_caixa: data,
    descricao: rec.descricao,
    descricao_normalizada: normalizarTexto(rec.descricao),
    valor: rec.valor,
    status: 'pendente',
    // 'manual' + 'pendente' é o que a importação concilia automaticamente com o extrato
    origem: 'manual',
    eh_parcela: false,
    parcela_numero: null,
    total_parcelas: null,
    parcelamento_id: null,
    recorrencia_id: rec.id,
    recorrencia_mes: ym,
  };
}

/**
 * Garante as previsões das recorrências ativas até HORIZONTE_MESES à frente.
 * Idempotente: o índice único (recorrencia_id, recorrencia_mes) impede duplicar.
 * Retorna quantas previsões novas foram criadas.
 */
export async function garantirPrevisoes(grupoId: string): Promise<number> {
  const userId = await usuarioId();
  const { data, error } = await supabase
    .from('recorrencias')
    .select('*')
    .eq('grupo_id', grupoId)
    .eq('ativa', true);
  if (error) throw new Error(`Não foi possível carregar recorrências. (${error.message})`);

  const hoje = new Date();
  const alvo = ymAdd(ymDe(hoje), HORIZONTE_MESES);
  let criadas = 0;

  for (const rec of (data || []) as Recorrencia[]) {
    const meses = mesesParaGerar({ dataInicio: rec.data_inicio, geradoAte: rec.gerado_ate, hoje });
    if (meses.length === 0) continue;

    const rows = meses.map((ym) => linhaOcorrencia(rec, userId, ym));
    const { error: upErr } = await supabase
      .from('transacoes')
      .upsert(rows as any, { onConflict: 'recorrencia_id,recorrencia_mes', ignoreDuplicates: true });
    if (upErr) throw new Error(`Não foi possível gerar previsões de "${rec.descricao}". (${upErr.message})`);
    criadas += rows.length;

    const { error: updErr } = await supabase
      .from('recorrencias')
      .update({ gerado_ate: alvo, updated_at: new Date().toISOString() })
      .eq('id', rec.id);
    if (updErr) throw new Error(`Não foi possível atualizar a recorrência. (${updErr.message})`);
  }

  return criadas;
}

/** Cria a recorrência e já gera as previsões. `mesInicio` = 'AAAA-MM'. */
export async function criarRecorrencia(grupoId: string, d: DadosRecorrencia, mesInicio: string): Promise<void> {
  const userId = await usuarioId();
  const { error } = await supabase.from('recorrencias').insert({
    grupo_id: grupoId,
    usuario_id: userId,
    tipo: d.tipo,
    descricao: d.descricao.trim(),
    valor: Math.abs(d.valor),
    dia_mes: d.diaMes,
    conta_id: d.contaId,
    categoria_id: d.categoriaId,
    grupo: d.grupo,
    subgrupo: d.subgrupo,
    data_inicio: dataDoMes(mesInicio, d.diaMes),
    ativa: true,
  });
  if (error) throw new Error(`Não foi possível criar a recorrência. (${error.message})`);
  await garantirPrevisoes(grupoId);
}

type Ocorrencia = { id: string; recorrencia_id: string | null; recorrencia_mes: string | null; status: string | null };

async function carregarOcorrencia(transacaoId: string): Promise<Ocorrencia> {
  const { data, error } = await supabase
    .from('transacoes')
    .select('id, recorrencia_id, recorrencia_mes, status')
    .eq('id', transacaoId)
    .single();
  if (error || !data) throw new Error('Lançamento não encontrado.');
  return data as Ocorrencia;
}

/**
 * Edita esta ocorrência e as seguintes: atualiza o modelo (para o que ainda será gerado) e as
 * ocorrências pendentes de hoje em diante. Ocorrências já pagas/recebidas depois desta não mudam.
 */
export async function editarEAdiante(transacaoId: string, d: DadosRecorrencia): Promise<void> {
  const oc = await carregarOcorrencia(transacaoId);
  if (!oc.recorrencia_id || !oc.recorrencia_mes) throw new Error('Este lançamento não é recorrente.');

  const { error: recErr } = await supabase
    .from('recorrencias')
    .update({
      descricao: d.descricao.trim(),
      valor: Math.abs(d.valor),
      dia_mes: d.diaMes,
      conta_id: d.contaId,
      categoria_id: d.categoriaId,
      grupo: d.grupo,
      subgrupo: d.subgrupo,
      updated_at: new Date().toISOString(),
    })
    .eq('id', oc.recorrencia_id);
  if (recErr) throw new Error(`Não foi possível atualizar a recorrência. (${recErr.message})`);

  const { data: seguintes, error: segErr } = await supabase
    .from('transacoes')
    .select('id, recorrencia_mes, status')
    .eq('recorrencia_id', oc.recorrencia_id)
    .gte('recorrencia_mes', oc.recorrencia_mes);
  if (segErr) throw new Error(`Não foi possível carregar as ocorrências. (${segErr.message})`);

  const alvo = (seguintes || []).filter(
    (r: any) => r.id === oc.id || (r.status || 'confirmada') === 'pendente'
  );

  const resultados = await Promise.all(
    alvo.map((r: any) => {
      const data = dataDoMes(r.recorrencia_mes, d.diaMes);
      return supabase
        .from('transacoes')
        .update({
          descricao: d.descricao.trim(),
          descricao_normalizada: normalizarTexto(d.descricao),
          valor: Math.abs(d.valor),
          conta_id: d.contaId,
          categoria_id: d.categoriaId,
          grupo: d.grupo,
          subgrupo: d.subgrupo,
          data_despesa: data,
          data_caixa: data,
        })
        .eq('id', r.id);
    })
  );
  const falha = resultados.find((r) => r.error);
  if (falha?.error) throw new Error(`Não foi possível atualizar as ocorrências. (${falha.error.message})`);
}

/** Marca esta ocorrência como paga/recebida (vira efetivado). */
export async function confirmarOcorrencia(transacaoId: string): Promise<void> {
  const { error } = await supabase.from('transacoes').update({ status: 'confirmada' }).eq('id', transacaoId);
  if (error) throw new Error(`Não foi possível confirmar. (${error.message})`);
}

/**
 * Encerra a recorrência a partir desta ocorrência: apaga as previsões pendentes daqui em diante
 * e para de gerar novas. O que já foi pago/recebido fica no histórico.
 */
export async function encerrarRecorrencia(transacaoId: string): Promise<void> {
  const oc = await carregarOcorrencia(transacaoId);
  if (!oc.recorrencia_id || !oc.recorrencia_mes) throw new Error('Este lançamento não é recorrente.');

  const { error: delErr } = await supabase
    .from('transacoes')
    .delete()
    .eq('recorrencia_id', oc.recorrencia_id)
    .eq('status', 'pendente')
    .gte('recorrencia_mes', oc.recorrencia_mes);
  if (delErr) throw new Error(`Não foi possível apagar as previsões. (${delErr.message})`);

  const { error } = await supabase
    .from('recorrencias')
    .update({ ativa: false, updated_at: new Date().toISOString() })
    .eq('id', oc.recorrencia_id);
  if (error) throw new Error(`Não foi possível encerrar a recorrência. (${error.message})`);
}
