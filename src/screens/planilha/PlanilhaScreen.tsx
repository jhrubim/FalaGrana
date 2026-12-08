// src/screens/planilha/PlanilhaScreen.tsx
// Planilha mês a mês: lançamentos recorrentes e previsões nas linhas, meses nas colunas.
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  DeviceEventEmitter,
  Modal,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useFocusEffect, useNavigation } from '@react-navigation/native';
import { supabase } from '../../lib/supabase';
import { useAppTheme } from '../../context/ThemeContext';
import { normalizarTexto } from '../../utils/importacaoExtrato';
import { mesesEntre, ultimoDiaDoMes, ymAdd, ymDe } from '../../utils/recorrencia';
import {
  confirmarOcorrencia,
  criarRecorrencia,
  editarEAdiante,
  encerrarRecorrencia,
  garantirPrevisoes,
  type DadosRecorrencia,
  type TipoRecorrencia,
} from '../../services/recorrencias';

// ─── Tipos ────────────────────────────────────────────────────────────────────

type Conta = { id: string; nome: string; tipo: string | null };

type Categoria = {
  id: string;
  grupo: string;
  subgrupo: string;
  tipo: string | null;
  tipo_permitido: string | null;
};

type Tx = {
  id: string;
  tipo: 'receita' | 'despesa';
  valor: number | null;
  descricao: string | null;
  data_despesa: string | null;
  status: string | null;
  recorrencia_id: string | null;
  recorrencia_mes: string | null;
  conta_id: string | null;
  categoria_id: string | null;
  grupo: string | null;
  subgrupo: string | null;
};

type Celula = { valor: number; ids: string[]; confirmada: boolean };

type LinhaPlanilha = {
  key: string;
  tipo: 'receita' | 'despesa';
  descricao: string;
  dia: number;
  recorrente: boolean;
  celulas: Map<string, Celula>;
  total: number;
};

type FormState = {
  txId: string | null; // null = nova recorrência
  tipo: TipoRecorrencia;
  descricao: string;
  valor: string;
  dia: string;
  contaId: string | null;
  categoriaId: string | null;
  pendente: boolean;
};

const MESES_SHORT = ['Jan', 'Fev', 'Mar', 'Abr', 'Mai', 'Jun', 'Jul', 'Ago', 'Set', 'Out', 'Nov', 'Dez'];
const JANELAS: Array<{ n: 3 | 6 | 12; label: string }> = [
  { n: 3, label: '3 meses' },
  { n: 6, label: '6 meses' },
  { n: 12, label: '1 ano' },
];

const LABEL_W = 150;
const COL_W = 96;
const TOTAL_W = 104;

// ─── Helpers ──────────────────────────────────────────────────────────────────

const fnum = (v: number) =>
  Math.abs(v).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const fmoney = (v: number) =>
  v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

const mesCurto = (ym: string) => `${MESES_SHORT[parseInt(ym.slice(5, 7), 10) - 1]} ${ym.slice(2, 4)}`;
const mesLongo = (ym: string) => `${MESES_SHORT[parseInt(ym.slice(5, 7), 10) - 1]}/${ym.slice(0, 4)}`;

function parseValor(txt: string): number {
  const s = String(txt || '').replace(/R\$/gi, '').replace(/\s/g, '');
  const n = Number(s.replace(/\./g, '').replace(',', '.'));
  return Number.isFinite(n) ? n : 0;
}

function alertar(titulo: string, msg: string) {
  if (Platform.OS === 'web' && typeof window !== 'undefined') window.alert(`${titulo}\n\n${msg}`);
  else Alert.alert(titulo, msg);
}

function confirmar(titulo: string, msg: string): Promise<boolean> {
  if (Platform.OS === 'web' && typeof window !== 'undefined') {
    return Promise.resolve(window.confirm(`${titulo}\n\n${msg}`));
  }
  return new Promise((resolve) => {
    Alert.alert(titulo, msg, [
      { text: 'Cancelar', style: 'cancel', onPress: () => resolve(false) },
      { text: 'Confirmar', style: 'destructive', onPress: () => resolve(true) },
    ]);
  });
}

// ─── Tela ─────────────────────────────────────────────────────────────────────

export default function PlanilhaScreen() {
  const navigation = useNavigation<any>();
  const { colors: c } = useAppTheme();
  const s = useMemo(() => makeStyles(c), [c]);

  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [erro, setErro] = useState<string | null>(null);

  const [grupoId, setGrupoId] = useState<string | null>(null);
  const [isViewer, setIsViewer] = useState(false);
  const [contas, setContas] = useState<Conta[]>([]);
  const [categorias, setCategorias] = useState<Categoria[]>([]);
  const [txs, setTxs] = useState<Tx[]>([]);

  const [startYm, setStartYm] = useState(() => ymDe(new Date()));
  const [nMeses, setNMeses] = useState<3 | 6 | 12>(6);

  const [form, setForm] = useState<FormState | null>(null);
  const [buscaCat, setBuscaCat] = useState('');
  const [salvando, setSalvando] = useState(false);

  const meses = useMemo(() => mesesEntre(startYm, ymAdd(startYm, nMeses - 1)), [startYm, nMeses]);

  // ── Carga ───────────────────────────────────────────────────────────────────

  const carregarJanela = useCallback(async (gid: string, ini: string, fim: string) => {
    const PAGE = 1000;
    const todas: Tx[] = [];
    for (let from = 0; from < 50 * PAGE; from += PAGE) {
      const { data, error } = await supabase
        .from('transacoes')
        .select('id,tipo,valor,descricao,data_despesa,status,recorrencia_id,recorrencia_mes,conta_id,categoria_id,grupo,subgrupo')
        .eq('grupo_id', gid)
        .in('tipo', ['receita', 'despesa'])
        .gte('data_despesa', `${ini}-01`)
        .lte('data_despesa', `${fim}-${String(ultimoDiaDoMes(fim)).padStart(2, '0')}`)
        // só o que é planejamento: recorrências (pendentes ou já pagas) e previsões avulsas pendentes
        .or('recorrencia_id.not.is.null,status.eq.pendente')
        .order('data_despesa', { ascending: true })
        .order('id', { ascending: true })
        .range(from, from + PAGE - 1);
      if (error) throw new Error(`Não foi possível carregar a planilha. (${error.message})`);
      todas.push(...((data || []) as Tx[]));
      if (!data || data.length < PAGE) break;
    }
    setTxs(todas);
  }, []);

  const carregarTudo = useCallback(async () => {
    setErro(null);
    try {
      const { data: auth, error: authErr } = await supabase.auth.getUser();
      if (authErr || !auth?.user?.id) throw new Error('Usuário não autenticado.');

      const { data: gm, error: gmErr } = await supabase
        .from('grupo_membros')
        .select('grupo_id, papel')
        .eq('user_id', auth.user.id)
        .eq('status', 'ativo')
        .order('created_at', { ascending: true })
        .limit(1)
        .single();
      if (gmErr || !gm) throw new Error('Nenhuma carteira ativa encontrada.');
      const gid = (gm as any).grupo_id as string;
      const viewer = (gm as any).papel === 'viewer';
      setGrupoId(gid);
      setIsViewer(viewer);

      const [ct, cat] = await Promise.all([
        supabase.from('contas').select('id, nome, tipo').eq('grupo_id', gid).order('nome'),
        supabase
          .from('categorias')
          .select('id, grupo, subgrupo, tipo, tipo_permitido, ativa')
          .eq('grupo_id', gid)
          .eq('ativa', true)
          .order('grupo')
          .order('subgrupo'),
      ]);
      if (ct.error) throw new Error(`Não foi possível carregar contas. (${ct.error.message})`);
      if (cat.error) throw new Error(`Não foi possível carregar categorias. (${cat.error.message})`);
      setContas((ct.data || []) as Conta[]);
      setCategorias((cat.data || []) as Categoria[]);

      // Mantém as previsões das recorrências em dia (até 6 meses à frente)
      if (!viewer) {
        try {
          await garantirPrevisoes(gid);
        } catch (e: any) {
          setErro(e?.message || 'Não foi possível atualizar as previsões.');
        }
      }

      await carregarJanela(gid, meses[0], meses[meses.length - 1]);
    } catch (e: any) {
      setErro(e?.message || 'Erro ao carregar a planilha.');
      setTxs([]);
    }
  }, [carregarJanela, meses]);

  useEffect(() => {
    let vivo = true;
    (async () => {
      setLoading(true);
      await carregarTudo();
      if (vivo) setLoading(false);
    })();
    return () => { vivo = false; };
  }, [carregarTudo]);

  useFocusEffect(
    useCallback(() => {
      if (!loading) carregarTudo();
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [])
  );

  useEffect(() => {
    const sub = DeviceEventEmitter.addListener('FG_REFRESH_ALL', carregarTudo);
    return () => sub.remove();
  }, [carregarTudo]);

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    await carregarTudo();
    setRefreshing(false);
  }, [carregarTudo]);

  // ── Modelo da planilha ──────────────────────────────────────────────────────

  const mapaTx = useMemo(() => new Map(txs.map((t) => [t.id, t])), [txs]);

  const linhas = useMemo<LinhaPlanilha[]>(() => {
    const map = new Map<string, LinhaPlanilha>();
    for (const t of txs) {
      const ym = (t.data_despesa || '').slice(0, 7);
      if (!meses.includes(ym)) continue;
      const desc = (t.descricao || '(Sem descrição)').trim();
      const key = t.recorrencia_id ?? `${t.tipo}|${normalizarTexto(desc)}`;
      let l = map.get(key);
      if (!l) {
        l = {
          key,
          tipo: t.tipo,
          descricao: desc,
          dia: parseInt((t.data_despesa || '').slice(8, 10), 10) || 1,
          recorrente: !!t.recorrencia_id,
          celulas: new Map(),
          total: 0,
        };
        map.set(key, l);
      }
      const v = Math.abs(Number(t.valor || 0));
      const cel = l.celulas.get(ym) ?? { valor: 0, ids: [], confirmada: true };
      cel.valor += v;
      cel.ids.push(t.id);
      if ((t.status || 'confirmada') === 'pendente') cel.confirmada = false;
      l.celulas.set(ym, cel);
      l.total += v;
    }
    return Array.from(map.values()).sort((a, b) => a.dia - b.dia || a.descricao.localeCompare(b.descricao, 'pt-BR'));
  }, [txs, meses]);

  const totais = useMemo(() => {
    let acumulado = 0;
    return meses.map((ym) => {
      let receitas = 0;
      let despesas = 0;
      for (const l of linhas) {
        const v = l.celulas.get(ym)?.valor ?? 0;
        if (l.tipo === 'receita') receitas += v;
        else despesas += v;
      }
      const previsto = receitas - despesas;
      acumulado += previsto;
      return { ym, receitas, despesas, previsto, acumulado };
    });
  }, [linhas, meses]);

  const somaPeriodo = useMemo(
    () => totais.reduce(
      (a, t) => ({ receitas: a.receitas + t.receitas, despesas: a.despesas + t.despesas, previsto: a.previsto + t.previsto }),
      { receitas: 0, despesas: 0, previsto: 0 }
    ),
    [totais]
  );

  // ── Ações ───────────────────────────────────────────────────────────────────

  const abrirNova = () => {
    setBuscaCat('');
    setForm({
      txId: null,
      tipo: 'despesa',
      descricao: '',
      valor: '',
      dia: String(new Date().getDate()),
      contaId: contas.find((x) => (x.tipo || '').toLowerCase() !== 'cartao')?.id ?? null,
      categoriaId: null,
      pendente: true,
    });
  };

  const abrirCelula = (l: LinhaPlanilha, ym: string) => {
    if (isViewer) return;
    const cel = l.celulas.get(ym);
    const tx = cel ? mapaTx.get(cel.ids[0]) : undefined;
    if (!tx) return;
    // Previsão avulsa: usa a tela de edição de lançamento existente
    if (!tx.recorrencia_id) {
      navigation.navigate('EditarLancamento', { id: tx.id });
      return;
    }
    setBuscaCat('');
    setForm({
      txId: tx.id,
      tipo: tx.tipo,
      descricao: tx.descricao || '',
      valor: fnum(Number(tx.valor || 0)),
      dia: String(parseInt((tx.data_despesa || '').slice(8, 10), 10) || 1),
      contaId: tx.conta_id,
      categoriaId: tx.categoria_id,
      pendente: (tx.status || 'confirmada') === 'pendente',
    });
  };

  const categoriaSel = useMemo(
    () => categorias.find((x) => x.id === form?.categoriaId) ?? null,
    [categorias, form?.categoriaId]
  );

  const categoriasFiltradas = useMemo(() => {
    const termo = normalizarTexto(buscaCat);
    const tipo = form?.tipo;
    return categorias
      .filter((x) => {
        const tp = x.tipo_permitido ?? x.tipo ?? 'ambos';
        if (tp !== 'ambos' && tp !== tipo) return false;
        return !termo || normalizarTexto(`${x.grupo} ${x.subgrupo}`).includes(termo);
      })
      .slice(0, 40);
  }, [categorias, buscaCat, form?.tipo]);

  const dadosDoForm = (): DadosRecorrencia | string => {
    if (!form) return 'Formulário vazio.';
    const descricao = form.descricao.trim();
    const valor = parseValor(form.valor);
    const dia = parseInt(form.dia, 10);
    if (!descricao) return 'Informe a descrição.';
    if (!(valor > 0)) return 'Informe um valor maior que zero.';
    if (!(dia >= 1 && dia <= 31)) return 'O dia do mês deve estar entre 1 e 31.';
    if (!form.contaId) return 'Escolha a conta.';
    if (!form.categoriaId) return 'Escolha a categoria.';
    return {
      tipo: form.tipo,
      descricao,
      valor,
      diaMes: dia,
      contaId: form.contaId,
      categoriaId: form.categoriaId,
      grupo: categoriaSel?.grupo ?? null,
      subgrupo: categoriaSel?.subgrupo ?? null,
    };
  };

  const executar = async (fn: () => Promise<void>, okMsg?: string) => {
    if (salvando) return;
    setSalvando(true);
    try {
      await fn();
      setForm(null);
      await carregarTudo();
      DeviceEventEmitter.emit('FG_REFRESH_ALL');
      if (okMsg) alertar('Pronto', okMsg);
    } catch (e: any) {
      alertar('Erro', e?.message || 'Não foi possível concluir.');
    } finally {
      setSalvando(false);
    }
  };

  const salvar = async () => {
    if (!grupoId || !form) return;
    const d = dadosDoForm();
    if (typeof d === 'string') {
      alertar('Validação', d);
      return;
    }
    if (form.txId === null) {
      await executar(() => criarRecorrencia(grupoId, d, ymDe(new Date())));
    } else {
      const txId = form.txId;
      await executar(() => editarEAdiante(txId, d));
    }
  };

  const marcarPago = async () => {
    if (!form?.txId) return;
    const txId = form.txId;
    await executar(() => confirmarOcorrencia(txId));
  };

  const encerrar = async () => {
    if (!form?.txId) return;
    const ok = await confirmar(
      'Encerrar recorrência?',
      'As previsões pendentes deste mês em diante serão apagadas e novas não serão geradas. O que já foi pago ou recebido continua no histórico.'
    );
    if (!ok) return;
    const txId = form.txId;
    await executar(() => encerrarRecorrencia(txId));
  };

  // ── Render ──────────────────────────────────────────────────────────────────

  if (loading) {
    return (
      <View style={[s.root, s.centro]}>
        <ActivityIndicator size="large" color={c.accent} />
        <Text style={s.muted}>Carregando planilha…</Text>
      </View>
    );
  }

  const tabelaW = LABEL_W + meses.length * COL_W + TOTAL_W;

  return (
    <View style={s.root}>
      <ScrollView
        contentContainerStyle={s.container}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={c.accent} />}
      >
        <View style={s.cabecalho}>
          <View style={{ flex: 1 }}>
            <Text style={s.titulo}>Planilha</Text>
            <Text style={s.muted}>{mesLongo(meses[0])} a {mesLongo(meses[meses.length - 1])}</Text>
          </View>
          {!isViewer && (
            <Pressable onPress={abrirNova} accessibilityRole="button" accessibilityLabel="Nova recorrência" style={s.botaoPrimario}>
              <Text style={s.botaoPrimarioTxt}>+ Recorrência</Text>
            </Pressable>
          )}
        </View>

        <View style={s.controles}>
          <View style={s.grupoBotoes}>
            {JANELAS.map((j) => {
              const ativo = nMeses === j.n;
              return (
                <Pressable
                  key={j.n}
                  onPress={() => setNMeses(j.n)}
                  accessibilityRole="button"
                  accessibilityLabel={j.label}
                  accessibilityState={{ selected: ativo }}
                  style={[s.chip, ativo && s.chipAtivo]}
                >
                  <Text style={[s.chipTxt, ativo && s.chipTxtAtivo]}>{j.label}</Text>
                </Pressable>
              );
            })}
          </View>
          <View style={s.grupoBotoes}>
            <Pressable onPress={() => setStartYm((m) => ymAdd(m, -1))} accessibilityRole="button" accessibilityLabel="Mês anterior" style={s.setaBtn}>
              <Text style={s.setaTxt}>‹</Text>
            </Pressable>
            <Pressable onPress={() => setStartYm(ymDe(new Date()))} accessibilityRole="button" accessibilityLabel="Voltar para o mês atual" style={s.chip}>
              <Text style={s.chipTxt}>Hoje</Text>
            </Pressable>
            <Pressable onPress={() => setStartYm((m) => ymAdd(m, 1))} accessibilityRole="button" accessibilityLabel="Próximo mês" style={s.setaBtn}>
              <Text style={s.setaTxt}>›</Text>
            </Pressable>
          </View>
        </View>

        {erro ? <View style={s.erroBox}><Text style={s.erroTxt}>{erro}</Text></View> : null}

        {linhas.length === 0 ? (
          <View style={s.vazio}>
            <Text style={s.vazioTitulo}>Nada planejado neste período</Text>
            <Text style={s.muted}>
              Cadastre uma recorrência (aluguel, salário, assinatura…) e as previsões dos próximos 6 meses aparecem aqui.
            </Text>
          </View>
        ) : (
          <ScrollView horizontal showsHorizontalScrollIndicator>
            <View style={{ width: tabelaW }}>
              {/* Cabeçalho */}
              <View style={[s.linha, s.linhaCab]}>
                <Text style={[s.celLabel, s.cabTxt]}>LANÇAMENTO</Text>
                {meses.map((ym) => (
                  <Text key={ym} style={[s.celValor, s.cabTxt, ym === ymDe(new Date()) && { color: c.accent }]}>{mesCurto(ym)}</Text>
                ))}
                <Text style={[s.celTotal, s.cabTxt]}>TOTAL</Text>
              </View>

              {/* Lançamentos */}
              {linhas.map((l) => (
                <View key={l.key} style={s.linha}>
                  <View style={s.celLabel}>
                    <Text style={s.nome} numberOfLines={1}>{l.descricao}</Text>
                    <Text style={s.sub}>{l.recorrente ? '↻ ' : ''}dia {l.dia}</Text>
                  </View>
                  {meses.map((ym) => {
                    const cel = l.celulas.get(ym);
                    const cor = l.tipo === 'receita' ? c.accent : c.text;
                    return (
                      <Pressable
                        key={ym}
                        disabled={!cel || isViewer}
                        onPress={() => abrirCelula(l, ym)}
                        accessibilityRole="button"
                        accessibilityLabel={cel ? `${l.descricao} em ${mesCurto(ym)}: ${fmoney(cel.valor)}` : `${l.descricao} em ${mesCurto(ym)}: sem previsão`}
                        style={s.celValor}
                      >
                        {cel ? (
                          <Text style={[s.valorTxt, { color: cor }]} numberOfLines={1}>
                            {l.tipo === 'receita' ? '+ ' : ''}{fnum(cel.valor)}{cel.confirmada ? ' ✓' : ''}
                          </Text>
                        ) : null}
                      </Pressable>
                    );
                  })}
                  <Text style={[s.celTotal, s.valorTxt, { color: l.tipo === 'receita' ? c.accent : c.text }]} numberOfLines={1}>
                    {l.tipo === 'receita' ? '+ ' : ''}{fnum(l.total)}
                  </Text>
                </View>
              ))}

              {/* Totais */}
              <View style={s.separador} />
              {([
                { label: 'Receitas', pick: (t: typeof totais[number]) => t.receitas, soma: somaPeriodo.receitas, cor: c.accent },
                { label: 'Despesas', pick: (t: typeof totais[number]) => t.despesas, soma: somaPeriodo.despesas, cor: c.danger },
                { label: 'Previsto do mês', pick: (t: typeof totais[number]) => t.previsto, soma: somaPeriodo.previsto, cor: null },
                { label: 'Previsto acumulado', pick: (t: typeof totais[number]) => t.acumulado, soma: null, cor: null },
              ] as const).map((row) => (
                <View key={row.label} style={[s.linha, s.linhaTotal]}>
                  <Text style={[s.celLabel, s.totalNome]}>{row.label}</Text>
                  {totais.map((t) => {
                    const v = row.pick(t);
                    const cor = row.cor ?? (v >= 0 ? c.accent : c.danger);
                    return (
                      <Text key={t.ym} style={[s.celValor, s.totalVal, { color: cor }]} numberOfLines={1}>
                        {v < 0 ? '-' : ''}{fnum(v)}
                      </Text>
                    );
                  })}
                  <Text style={[s.celTotal, s.totalVal, { color: row.cor ?? ((row.soma ?? 0) >= 0 ? c.accent : c.danger) }]} numberOfLines={1}>
                    {row.soma === null ? '' : `${row.soma < 0 ? '-' : ''}${fnum(row.soma)}`}
                  </Text>
                </View>
              ))}
            </View>
          </ScrollView>
        )}

        <Text style={[s.muted, { marginTop: 14 }]}>
          Mostra recorrências (↻) e previsões pendentes; ✓ = já pago ou recebido. Toque em um valor para editar:
          em uma recorrência a alteração vale para esta e as seguintes. Compras do cartão e lançamentos já
          conciliados que não são recorrentes ficam fora. O acumulado parte do primeiro mês exibido, sem o saldo atual.
        </Text>
      </ScrollView>

      {/* ── Modal: nova recorrência / editar esta e as seguintes ─────────── */}
      <Modal visible={!!form} transparent animationType="fade" onRequestClose={() => setForm(null)}>
        <View style={s.backdrop}>
          <View style={s.modal}>
            {form ? (
              <ScrollView keyboardShouldPersistTaps="handled">
                <Text style={s.modalTitulo}>
                  {form.txId === null ? 'Nova recorrência mensal' : 'Editar esta e as seguintes'}
                </Text>
                {form.txId !== null && (
                  <Text style={[s.muted, { marginBottom: 8 }]}>
                    A alteração vale para esta ocorrência e as próximas ainda pendentes. O que já foi pago não muda.
                  </Text>
                )}

                {form.txId === null && (
                  <View style={[s.grupoBotoes, { marginBottom: 10 }]}>
                    {(['despesa', 'receita'] as const).map((tp) => (
                      <Pressable
                        key={tp}
                        onPress={() => setForm({ ...form, tipo: tp, categoriaId: null })}
                        accessibilityRole="button"
                        accessibilityState={{ selected: form.tipo === tp }}
                        style={[s.chip, form.tipo === tp && s.chipAtivo]}
                      >
                        <Text style={[s.chipTxt, form.tipo === tp && s.chipTxtAtivo]}>{tp === 'despesa' ? 'Despesa' : 'Receita'}</Text>
                      </Pressable>
                    ))}
                  </View>
                )}

                <Text style={s.label}>Descrição</Text>
                <TextInput
                  value={form.descricao}
                  onChangeText={(v) => setForm({ ...form, descricao: v })}
                  placeholder="Ex.: Aluguel"
                  placeholderTextColor={c.muted}
                  accessibilityLabel="Descrição"
                  style={s.input}
                />

                <View style={{ flexDirection: 'row', gap: 10 }}>
                  <View style={{ flex: 2 }}>
                    <Text style={s.label}>Valor (R$)</Text>
                    <TextInput
                      value={form.valor}
                      onChangeText={(v) => setForm({ ...form, valor: v })}
                      keyboardType="numeric"
                      placeholder="0,00"
                      placeholderTextColor={c.muted}
                      accessibilityLabel="Valor"
                      style={s.input}
                    />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={s.label}>Dia do mês</Text>
                    <TextInput
                      value={form.dia}
                      onChangeText={(v) => setForm({ ...form, dia: v.replace(/\D/g, '').slice(0, 2) })}
                      keyboardType="numeric"
                      placeholder="5"
                      placeholderTextColor={c.muted}
                      accessibilityLabel="Dia do mês"
                      style={s.input}
                    />
                  </View>
                </View>

                <Text style={s.label}>Conta</Text>
                <View style={s.chipsWrap}>
                  {contas
                    .filter((x) => (x.tipo || '').toLowerCase() !== 'cartao')
                    .map((ct) => (
                      <Pressable
                        key={ct.id}
                        onPress={() => setForm({ ...form, contaId: ct.id })}
                        accessibilityRole="button"
                        accessibilityState={{ selected: form.contaId === ct.id }}
                        style={[s.chip, form.contaId === ct.id && s.chipAtivo]}
                      >
                        <Text style={[s.chipTxt, form.contaId === ct.id && s.chipTxtAtivo]}>{ct.nome}</Text>
                      </Pressable>
                    ))}
                </View>

                <Text style={s.label}>Categoria</Text>
                {categoriaSel ? (
                  <Text style={[s.nome, { marginBottom: 6 }]}>{categoriaSel.grupo} › {categoriaSel.subgrupo}</Text>
                ) : null}
                <TextInput
                  value={buscaCat}
                  onChangeText={setBuscaCat}
                  placeholder="Buscar categoria…"
                  placeholderTextColor={c.muted}
                  accessibilityLabel="Buscar categoria"
                  style={s.input}
                />
                <View style={s.listaCat}>
                  <ScrollView nestedScrollEnabled keyboardShouldPersistTaps="handled">
                    {categoriasFiltradas.map((x) => (
                      <Pressable
                        key={x.id}
                        onPress={() => setForm({ ...form, categoriaId: x.id })}
                        accessibilityRole="button"
                        accessibilityState={{ selected: form.categoriaId === x.id }}
                        style={[s.itemCat, form.categoriaId === x.id && { backgroundColor: c.accentSoft }]}
                      >
                        <Text style={s.itemCatTxt}>{x.grupo} › {x.subgrupo}</Text>
                      </Pressable>
                    ))}
                    {categoriasFiltradas.length === 0 ? <Text style={[s.muted, { padding: 10 }]}>Nenhuma categoria encontrada.</Text> : null}
                  </ScrollView>
                </View>

                <View style={s.acoes}>
                  <Pressable onPress={() => setForm(null)} disabled={salvando} accessibilityRole="button" style={s.botaoSec}>
                    <Text style={s.botaoSecTxt}>Fechar</Text>
                  </Pressable>
                  <Pressable onPress={salvar} disabled={salvando} accessibilityRole="button" accessibilityLabel="Salvar" style={[s.botaoPrimario, salvando && { opacity: 0.6 }]}>
                    <Text style={s.botaoPrimarioTxt}>{salvando ? 'Salvando…' : form.txId === null ? 'Criar' : 'Salvar (esta e as seguintes)'}</Text>
                  </Pressable>
                </View>

                {form.txId !== null && (
                  <View style={{ marginTop: 10, gap: 8 }}>
                    {form.pendente && (
                      <Pressable onPress={marcarPago} disabled={salvando} accessibilityRole="button" style={s.botaoSec}>
                        <Text style={s.botaoSecTxt}>{form.tipo === 'receita' ? 'Marcar como recebido (só esta)' : 'Marcar como pago (só esta)'}</Text>
                      </Pressable>
                    )}
                    <Pressable onPress={encerrar} disabled={salvando} accessibilityRole="button" style={[s.botaoSec, { borderColor: c.danger + '88' }]}>
                      <Text style={[s.botaoSecTxt, { color: c.danger }]}>Encerrar recorrência daqui em diante</Text>
                    </Pressable>
                  </View>
                )}
              </ScrollView>
            ) : null}
          </View>
        </View>
      </Modal>
    </View>
  );
}

// ─── Estilos ──────────────────────────────────────────────────────────────────

function makeStyles(c: ReturnType<typeof useAppTheme>['colors']) {
  return StyleSheet.create({
    root: { flex: 1, backgroundColor: c.bg },
    centro: { alignItems: 'center', justifyContent: 'center', gap: 10 },
    container: { padding: 20, paddingBottom: 60, width: '100%', maxWidth: 1200, alignSelf: 'center' },
    cabecalho: { flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 12 },
    titulo: { color: c.text, fontSize: 20, fontWeight: '500' },
    muted: { color: c.muted, fontSize: 12, lineHeight: 17 },
    controles: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', gap: 8, marginBottom: 12 },
    grupoBotoes: { flexDirection: 'row', gap: 6, alignItems: 'center' },
    chip: {
      paddingHorizontal: 12, paddingVertical: 7, borderRadius: 10, borderWidth: 1,
      borderColor: c.border, backgroundColor: c.surface,
    },
    chipAtivo: { borderColor: c.accent, backgroundColor: c.accentSoft },
    chipTxt: { color: c.muted, fontSize: 12, fontWeight: '500' },
    chipTxtAtivo: { color: c.accent },
    setaBtn: {
      width: 34, height: 34, borderRadius: 10, borderWidth: 1, borderColor: c.border,
      backgroundColor: c.surface, alignItems: 'center', justifyContent: 'center',
    },
    setaTxt: { color: c.text, fontSize: 18 },
    botaoPrimario: {
      backgroundColor: c.accent, borderRadius: 12, paddingHorizontal: 16, paddingVertical: 10,
      alignItems: 'center', justifyContent: 'center',
    },
    botaoPrimarioTxt: { color: c.onLight, fontWeight: '700', fontSize: 13 },
    botaoSec: {
      borderWidth: 1, borderColor: c.border, borderRadius: 12, paddingHorizontal: 16, paddingVertical: 10,
      alignItems: 'center', justifyContent: 'center', backgroundColor: c.surface,
    },
    botaoSecTxt: { color: c.text, fontWeight: '600', fontSize: 13 },
    erroBox: {
      backgroundColor: c.dangerSoft, borderColor: c.danger + '66', borderWidth: 1,
      borderRadius: 12, padding: 12, marginBottom: 12,
    },
    erroTxt: { color: c.danger, fontSize: 12 },
    vazio: {
      backgroundColor: c.surface, borderColor: c.border, borderWidth: 1, borderRadius: 14,
      padding: 20, gap: 6,
    },
    vazioTitulo: { color: c.text, fontSize: 14, fontWeight: '600' },

    linha: { flexDirection: 'row', alignItems: 'center', minHeight: 48, borderBottomWidth: 1, borderBottomColor: c.border },
    linhaCab: { backgroundColor: c.surface, minHeight: 36 },
    linhaTotal: { minHeight: 36 },
    separador: { height: 2, backgroundColor: c.border, marginTop: 2 },
    celLabel: { width: LABEL_W, paddingHorizontal: 10, paddingVertical: 6 },
    celValor: { width: COL_W, paddingHorizontal: 6, textAlign: 'right', alignItems: 'flex-end', justifyContent: 'center', minHeight: 36 },
    celTotal: { width: TOTAL_W, paddingHorizontal: 8, textAlign: 'right' },
    cabTxt: { color: c.muted, fontSize: 10, fontWeight: '700', letterSpacing: 0.6, textAlign: 'right' },
    nome: { color: c.text, fontSize: 13, fontWeight: '600' },
    sub: { color: c.muted, fontSize: 10, marginTop: 1 },
    valorTxt: { fontSize: 12, fontWeight: '500', textAlign: 'right' },
    totalNome: { color: c.text, fontSize: 12, fontWeight: '700' },
    totalVal: { fontSize: 12, fontWeight: '700', textAlign: 'right' },

    backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.6)', alignItems: 'center', justifyContent: 'center', padding: 16 },
    modal: {
      width: '100%', maxWidth: 520, maxHeight: '92%', backgroundColor: c.surface,
      borderRadius: 16, borderWidth: 1, borderColor: c.border, padding: 18,
    },
    modalTitulo: { color: c.text, fontSize: 16, fontWeight: '600', marginBottom: 6 },
    label: { color: c.muted, fontSize: 10, fontWeight: '700', letterSpacing: 0.6, textTransform: 'uppercase', marginTop: 10, marginBottom: 5 },
    input: {
      backgroundColor: c.bg, borderColor: c.border, borderWidth: 1, borderRadius: 10,
      paddingHorizontal: 12, paddingVertical: 9, color: c.text, fontSize: 14,
    },
    chipsWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
    listaCat: { maxHeight: 170, borderWidth: 1, borderColor: c.border, borderRadius: 10, marginTop: 6, overflow: 'hidden' },
    itemCat: { paddingHorizontal: 12, paddingVertical: 9, borderBottomWidth: 1, borderBottomColor: c.border },
    itemCatTxt: { color: c.text, fontSize: 13 },
    acoes: { flexDirection: 'row', justifyContent: 'flex-end', gap: 8, marginTop: 16 },
  });
}
