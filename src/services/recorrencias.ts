// src/services/recorrencias.ts
// Previsões (orçamento mensal): avulsas ou geradas por uma recorrência mensal.
// Ficam na tabela `previsoes`, separadas de `transacoes`: a importação não as concilia.
import { supabase } from '../lib/supabase';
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

export type DadosPrevisao = {
  tipo: TipoRecorrencia;
  descricao: string;
  valor: number;
  diaMes: number;
  categoriaId: string;
  grupo: string | null;
  subgrupo: string | null;
};

async function usuarioId(): Promise<string> {
  const { data, error } = await supabase.auth.getUser();
  if (error || !data?.user?.id) throw new Error('Usuário não autenticado.');
  return data.user.id;
}

/** Linha de `previsoes` para um mês. */
function linhaPrevisao(
  base: { grupoId: string; userId: string; recorrenciaId: string | null },
  d: DadosPrevisao,
  ym: string
) {
  return {
    grupo_id: base.grupoId,
    usuario_id: base.userId,
    recorrencia_id: base.recorrenciaId,
    mes: ym,
    data_prevista: dataDoMes(ym, d.diaMes),
    tipo: d.tipo,
    descricao: d.descricao.trim(),
    valor: Math.abs(d.valor),
    categoria_id: d.categoriaId,
    grupo: d.grupo,
    subgrupo: d.subgrupo,
  };
}

/**
 * Garante as previsões das recorrências ativas até HORIZONTE_MESES à frente.
 * Idempotente (índice único recorrencia_id + mes) e nunca recria o que o usuário apagou.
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

    const d: DadosPrevisao = {
      tipo: rec.tipo,
      descricao: rec.descricao,
      valor: rec.valor,
      diaMes: rec.dia_mes,
      categoriaId: rec.categoria_id ?? '',
      grupo: rec.grupo,
      subgrupo: rec.subgrupo,
    };
    const rows = meses.map((ym) =>
      ({ ...linhaPrevisao({ grupoId, userId, recorrenciaId: rec.id }, d, ym), conta_id: rec.conta_id, categoria_id: rec.categoria_id })
    );
    const { error: upErr } = await supabase
      .from('previsoes')
      .upsert(rows, { onConflict: 'recorrencia_id,mes', ignoreDuplicates: true });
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

/** Cria a recorrência mensal e já gera as previsões. `mesInicio` = 'AAAA-MM'. */
export async function criarRecorrencia(grupoId: string, d: DadosPrevisao, mesInicio: string): Promise<void> {
  const userId = await usuarioId();
  const { error } = await supabase.from('recorrencias').insert({
    grupo_id: grupoId,
    usuario_id: userId,
    tipo: d.tipo,
    descricao: d.descricao.trim(),
    valor: Math.abs(d.valor),
    dia_mes: d.diaMes,
    conta_id: null,
    categoria_id: d.categoriaId,
    grupo: d.grupo,
    subgrupo: d.subgrupo,
    data_inicio: dataDoMes(mesInicio, d.diaMes),
    ativa: true,
  });
  if (error) throw new Error(`Não foi possível criar a recorrência. (${error.message})`);
  await garantirPrevisoes(grupoId);
}

/** Cria uma previsão avulsa (só naquele mês). */
export async function criarPrevisaoAvulsa(grupoId: string, d: DadosPrevisao, mes: string): Promise<void> {
  const userId = await usuarioId();
  const { error } = await supabase
    .from('previsoes')
    .insert(linhaPrevisao({ grupoId, userId, recorrenciaId: null }, d, mes));
  if (error) throw new Error(`Não foi possível criar a previsão. (${error.message})`);
}

type PrevisaoRef = { id: string; recorrencia_id: string | null; mes: string };

async function carregarPrevisao(id: string): Promise<PrevisaoRef> {
  const { data, error } = await supabase.from('previsoes').select('id, recorrencia_id, mes').eq('id', id).single();
  if (error || !data) throw new Error('Previsão não encontrada.');
  return data as PrevisaoRef;
}

function camposEditaveis(d: DadosPrevisao, ym: string) {
  return {
    descricao: d.descricao.trim(),
    valor: Math.abs(d.valor),
    categoria_id: d.categoriaId,
    grupo: d.grupo,
    subgrupo: d.subgrupo,
    data_prevista: dataDoMes(ym, d.diaMes),
    updated_at: new Date().toISOString(),
  };
}

/** Edita só esta previsão. */
export async function editarSoEsta(previsaoId: string, d: DadosPrevisao): Promise<void> {
  const p = await carregarPrevisao(previsaoId);
  const { error } = await supabase.from('previsoes').update(camposEditaveis(d, p.mes)).eq('id', p.id);
  if (error) throw new Error(`Não foi possível atualizar a previsão. (${error.message})`);
}

/** Edita esta e as seguintes de uma recorrência (e o modelo, para o que ainda será gerado). */
export async function editarEAdiante(previsaoId: string, d: DadosPrevisao): Promise<void> {
  const p = await carregarPrevisao(previsaoId);
  if (!p.recorrencia_id) return editarSoEsta(previsaoId, d);

  const { error: recErr } = await supabase
    .from('recorrencias')
    .update({
      descricao: d.descricao.trim(),
      valor: Math.abs(d.valor),
      dia_mes: d.diaMes,
      categoria_id: d.categoriaId,
      grupo: d.grupo,
      subgrupo: d.subgrupo,
      updated_at: new Date().toISOString(),
    })
    .eq('id', p.recorrencia_id);
  if (recErr) throw new Error(`Não foi possível atualizar a recorrência. (${recErr.message})`);

  const { data: seguintes, error: segErr } = await supabase
    .from('previsoes')
    .select('id, mes')
    .eq('recorrencia_id', p.recorrencia_id)
    .gte('mes', p.mes);
  if (segErr) throw new Error(`Não foi possível carregar as previsões. (${segErr.message})`);

  const resultados = await Promise.all(
    (seguintes || []).map((r: { id: string; mes: string }) =>
      supabase.from('previsoes').update(camposEditaveis(d, r.mes)).eq('id', r.id)
    )
  );
  const falha = resultados.find((r) => r.error);
  if (falha?.error) throw new Error(`Não foi possível atualizar as previsões. (${falha.error.message})`);
}

/** Exclui só esta previsão (numa recorrência, o mês não é recriado). */
export async function excluirPrevisao(previsaoId: string): Promise<void> {
  const { error } = await supabase.from('previsoes').delete().eq('id', previsaoId);
  if (error) throw new Error(`Não foi possível excluir a previsão. (${error.message})`);
}

/** Encerra a recorrência: apaga as previsões deste mês em diante e para de gerar novas. */
export async function encerrarRecorrencia(previsaoId: string): Promise<void> {
  const p = await carregarPrevisao(previsaoId);
  if (!p.recorrencia_id) throw new Error('Esta previsão não é recorrente.');

  const { error: delErr } = await supabase
    .from('previsoes')
    .delete()
    .eq('recorrencia_id', p.recorrencia_id)
    .gte('mes', p.mes);
  if (delErr) throw new Error(`Não foi possível apagar as previsões. (${delErr.message})`);

  const { error } = await supabase
    .from('recorrencias')
    .update({ ativa: false, updated_at: new Date().toISOString() })
    .eq('id', p.recorrencia_id);
  if (error) throw new Error(`Não foi possível encerrar a recorrência. (${error.message})`);
}
