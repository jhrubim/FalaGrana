import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from 'react-native';
import Svg, { G, Line, Rect, Text as SvgText } from 'react-native-svg';
import { useFocusEffect } from '@react-navigation/native';
import { supabase } from '../../lib/supabase';
import { fg } from '../../theme/fgTheme';

// ─── Types ────────────────────────────────────────────────────────────────────

type Transacao = {
  id: string;
  tipo: string | null;
  valor: number | null;
  data_despesa: string | null;
  grupo: string | null;
  status: string | null;
  titular_nome: string | null;
};

type GrupoAtivo = { grupo_id: string; nome_grupo: string };
type PerguntaId = 'sobra' | 'normal' | 'onde' | 'fecha';

interface DualBarData { label: string; receita: number; despesa: number }
interface HBarItem    { label: string; value: number; pct: number; color: string }
interface MesAgg      { receita: number; despesa: number; porCategoria: Map<string, number> }

// ─── Helpers ──────────────────────────────────────────────────────────────────

const ymdStr = (d: Date) => {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
};

const fmoney = (v: number) =>
  Math.abs(v).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const fmoneyK = (v: number) => (v >= 1000 ? `${(v / 1000).toFixed(0)}k` : Math.round(v).toString());
const fsigned = (v: number) => `${v < 0 ? '-' : '+'}${fmoney(v)}`;

const MESES_SHORT = ['Jan','Fev','Mar','Abr','Mai','Jun','Jul','Ago','Set','Out','Nov','Dez'];
const MESES_LONG = ['Janeiro','Fevereiro','Março','Abril','Maio','Junho','Julho','Agosto','Setembro','Outubro','Novembro','Dezembro'];

/** Soma `delta` meses a uma chave 'AAAA-MM'. */
function shiftMes(key: string, delta: number): string {
  const y = parseInt(key.slice(0, 4), 10);
  const m = parseInt(key.slice(5, 7), 10) - 1 + delta;
  const d = new Date(y, m, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

const labelMes = (key: string) =>
  `${MESES_LONG[parseInt(key.slice(5, 7), 10) - 1]} ${key.slice(0, 4)}`;

const pctVar = (atual: number, anterior: number): number | null =>
  anterior > 0 ? ((atual - anterior) / anterior) * 100 : null;

const aggVazio = (): MesAgg => ({ receita: 0, despesa: 0, porCategoria: new Map() });

// ─── SVG Charts ───────────────────────────────────────────────────────────────

/** Barras duplas: receita (verde) vs despesa (vermelho) por mês; mês selecionado em destaque */
function DualBarChart({ data, width, destaque }: { data: DualBarData[]; width: number; destaque: number }) {
  const c = fg.colors;
  const H = 180, PL = 44, PR = 8, PT = 12, PB = 24;
  const chartW = width - PL - PR;
  const chartH = H - PT - PB;
  if (!data.length) return null;

  const maxV = Math.max(...data.map(d => Math.max(d.receita, d.despesa)), 1);
  const n = data.length;
  const groupW = chartW / n;
  const barW = Math.min(groupW * 0.3, 18);
  const sy = (v: number) => PT + chartH * (1 - v / maxV);

  return (
    <Svg width={width} height={H}>
      {([0.25, 0.5, 0.75, 1] as const).map((f, i) => (
        <G key={i}>
          <Line
            x1={PL} y1={PT + chartH * (1 - f)}
            x2={width - PR} y2={PT + chartH * (1 - f)}
            stroke={c.border} strokeWidth={0.5}
          />
          <SvgText x={PL - 3} y={PT + chartH * (1 - f) + 3.5}
            textAnchor="end" fontSize={8} fill={c.muted}>
            {fmoneyK(maxV * f)}
          </SvgText>
        </G>
      ))}

      {data.map((d, i) => {
        const cx = PL + groupW * i + groupW / 2;
        const ativo = i === destaque;
        return (
          <G key={i}>
            <Rect
              x={cx - barW - 1} y={sy(d.receita)} width={barW}
              height={(d.receita / maxV) * chartH} rx={3}
              fill={ativo ? c.accent : `${c.accent}55`}
            />
            <Rect
              x={cx + 1} y={sy(d.despesa)} width={barW}
              height={(d.despesa / maxV) * chartH} rx={3}
              fill={ativo ? c.danger : `${c.danger}55`}
            />
            <SvgText x={cx} y={H - 5} textAnchor="middle" fontSize={9}
              fontWeight={ativo ? '700' : '400'}
              fill={ativo ? c.text : c.muted}>
              {d.label}
            </SvgText>
          </G>
        );
      })}
    </Svg>
  );
}

/** Barras horizontais: para onde foi o dinheiro */
function HBarChart({ data, width }: { data: HBarItem[]; width: number }) {
  const c = fg.colors;
  const rowH = 30, PL = 90, PR = 38, PT = 4;
  const chartW = width - PL - PR;
  const H = data.length * rowH + PT + 4;
  const maxV = data[0]?.value || 1;

  return (
    <Svg width={width} height={H}>
      {data.map((d, i) => {
        const y = PT + i * rowH;
        const barH = 7, barY = y + (rowH - barH) / 2;
        const barW = (d.value / maxV) * chartW;
        return (
          <G key={i}>
            <SvgText x={PL - 6} y={barY + barH / 2 + 3.5}
              textAnchor="end" fontSize={11} fill={c.text}>
              {d.label.length > 12 ? d.label.slice(0, 11) + '…' : d.label}
            </SvgText>
            <Rect x={PL} y={barY} width={chartW} height={barH} rx={3.5} fill={c.border} />
            <Rect x={PL} y={barY} width={barW} height={barH} rx={3.5} fill={d.color} />
            <SvgText x={PL + chartW + 5} y={barY + barH / 2 + 3.5}
              textAnchor="start" fontSize={10} fill={c.muted}>
              {d.pct.toFixed(0)}%
            </SvgText>
          </G>
        );
      })}
    </Svg>
  );
}

// ─── Pergunta (acordeão) ──────────────────────────────────────────────────────

interface PerguntaProps {
  pergunta: string;
  resposta: string;
  respostaColor: string;
  aberta: boolean;
  onToggle: () => void;
  children: React.ReactNode;
  styles: ReturnType<typeof makeStyles>;
}

const Pergunta = ({ pergunta, resposta, respostaColor, aberta, onToggle, children, styles: s }: PerguntaProps) => (
  <View style={s.card}>
    <Pressable
      onPress={onToggle}
      accessibilityRole="button"
      accessibilityLabel={`${pergunta} ${resposta}`}
      accessibilityState={{ expanded: aberta }}
      style={s.perguntaHead}
    >
      <View style={{ flex: 1 }}>
        <Text style={s.eye}>{pergunta}</Text>
        <Text style={[s.resposta, { color: respostaColor }]}>{resposta}</Text>
      </View>
      <Text style={s.chevron}>{aberta ? '▾' : '▸'}</Text>
    </Pressable>
    {aberta ? <View style={s.perguntaBody}>{children}</View> : null}
  </View>
);

// ─── Main Screen ──────────────────────────────────────────────────────────────

export default function AnaliseScreen() {
  const { width: screenW } = useWindowDimensions();
  const c = fg.colors;
  const containerW = Math.min(screenW, 960);
  const chartW = containerW - 40 - 32;

  const hoje = new Date();
  const mesAtualKey = ymdStr(hoje).slice(0, 7);

  const [loading, setLoading]       = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [transacoes, setTransacoes] = useState<Transacao[]>([]);
  const [mesSel, setMesSel]         = useState<string>(mesAtualKey);
  const [aberta, setAberta]         = useState<PerguntaId | null>('sobra');
  const [titulares, setTitulares]   = useState<string[]>([]);

  const grupoIdRef = useRef<string | null>(null);

  // ── Fetch ─────────────────────────────────────────────────────────────────

  const fetchGrupo = useCallback(async (): Promise<GrupoAtivo> => {
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) throw new Error('Não autenticado');
    const { data, error } = await supabase
      .from('grupo_membros')
      .select('grupo_id, grupos_financeiros(id, nome)')
      .eq('user_id', user.id)
      .eq('status', 'ativo')
      .order('created_at', { ascending: true })
      .limit(1)
      .single();
    if (error || !data) throw new Error('Grupo não encontrado');
    const g = data as any;
    return { grupo_id: g.grupo_id, nome_grupo: g.grupos_financeiros?.nome ?? 'Meu grupo' };
  }, []);

  // Janela fixa: ano anterior + ano atual até hoje (cobre 12 meses de gráfico e comparativos)
  const fetchTransacoes = useCallback(async (grupoId: string): Promise<Transacao[]> => {
    const PAGE = 1000;
    const fim = ymdStr(new Date());
    const ini = `${new Date().getFullYear() - 1}-01-01`;
    let all: Transacao[] = [];
    let from = 0;
    while (true) {
      const { data, error } = await supabase
        .from('transacoes')
        .select('id,tipo,valor,data_despesa,grupo,status,titular_nome')
        .eq('grupo_id', grupoId)
        .in('tipo', ['despesa', 'receita'])
        .gte('data_despesa', ini)
        .lte('data_despesa', fim)
        .order('data_despesa', { ascending: true })
        .range(from, from + PAGE - 1);
      if (error) throw error;
      all = all.concat((data || []) as Transacao[]);
      if (!data || data.length < PAGE) break;
      from += PAGE;
    }
    return all;
  }, []);

  const recarregar = useCallback(async () => {
    const gid = grupoIdRef.current;
    if (!gid) return;
    try {
      setTransacoes(await fetchTransacoes(gid));
    } catch (e) {
      console.error('AnaliseScreen.recarregar:', e);
    }
  }, [fetchTransacoes]);

  useEffect(() => {
    (async () => {
      setLoading(true);
      try {
        const grupo = await fetchGrupo();
        grupoIdRef.current = grupo.grupo_id;
        setTransacoes(await fetchTransacoes(grupo.grupo_id));
      } catch (e) {
        console.error('AnaliseScreen.mount:', e);
      } finally {
        setLoading(false);
      }
    })();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  useFocusEffect(useCallback(() => { recarregar(); }, [recarregar]));

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    await recarregar();
    setRefreshing(false);
  }, [recarregar]);

  // ─── Dados derivados ──────────────────────────────────────────────────────

  // Titulares de cartão presentes nos dados (faturas importadas com titularidade)
  const opcoesTitular = useMemo(() => {
    const set = new Set<string>();
    for (const t of transacoes) if (t.titular_nome) set.add(t.titular_nome);
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'pt-BR'));
  }, [transacoes]);

  const toggleTitular = (nome: string) =>
    setTitulares((prev) => (prev.includes(nome) ? prev.filter((x) => x !== nome) : [...prev, nome]));

  // Com titular selecionado, entram só lançamentos desse(s) titular(es)
  const transacoesFiltradas = useMemo(
    () => (titulares.length === 0
      ? transacoes
      : transacoes.filter((t) => t.titular_nome != null && titulares.includes(t.titular_nome))),
    [transacoes, titulares]
  );

  const porMes = useMemo(() => {
    const map = new Map<string, MesAgg>();
    for (const t of transacoesFiltradas) {
      const k = (t.data_despesa || '').slice(0, 7);
      if (!k) continue;
      const agg = map.get(k) ?? aggVazio();
      const v = Math.abs(Number(t.valor || 0));
      const tipo = (t.tipo || '').toLowerCase();
      if (tipo === 'receita') agg.receita += v;
      else if (tipo === 'despesa') {
        agg.despesa += v;
        const g = (t.grupo || 'Sem categoria').trim() || 'Sem categoria';
        agg.porCategoria.set(g, (agg.porCategoria.get(g) || 0) + v);
      }
      map.set(k, agg);
    }
    return map;
  }, [transacoesFiltradas]);

  const primeiroMes = useMemo(() => {
    const keys = Array.from(porMes.keys()).sort();
    return keys[0] ?? mesAtualKey;
  }, [porMes, mesAtualKey]);

  const aggDe = useCallback((key: string) => porMes.get(key) ?? aggVazio(), [porMes]);

  const isAtual = mesSel === mesAtualKey;
  const podeVoltar = mesSel > primeiroMes;
  const podeAvancar = mesSel < mesAtualKey;

  const cur = aggDe(mesSel);
  const prev = aggDe(shiftMes(mesSel, -1));
  const sobra = cur.receita - cur.despesa;
  const taxa = cur.receita > 0 ? (sobra / cur.receita) * 100 : null;
  const temMovimento = cur.receita > 0 || cur.despesa > 0;

  const varReceita = pctVar(cur.receita, prev.receita);
  const varDespesa = pctVar(cur.despesa, prev.despesa);

  // Projeção só faz sentido no mês corrente
  const projecao = useMemo(() => {
    if (!isAtual || cur.despesa <= 0) return null;
    const diasPassados = hoje.getDate();
    const diasTotal = new Date(hoje.getFullYear(), hoje.getMonth() + 1, 0).getDate();
    const mediaDia = cur.despesa / diasPassados;
    const projetado = mediaDia * diasTotal;
    const anteriores = [1, 2, 3]
      .map((i) => aggDe(shiftMes(mesSel, -i)).receita)
      .filter((r) => r > 0);
    const recEstimada = anteriores.length > 0
      ? anteriores.reduce((s, r) => s + r, 0) / anteriores.length
      : cur.receita;
    return {
      mediaDia, projetado, recEstimada,
      resultado: recEstimada - projetado,
      vsAnterior: pctVar(projetado, prev.despesa),
      diasPassados, diasTotal,
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isAtual, cur.despesa, cur.receita, prev.despesa, mesSel, aggDe]);

  // "Gastando mais que o normal?": mês (ou projeção) vs média dos 3 meses anteriores
  const normal = useMemo(() => {
    const anteriores = [1, 2, 3]
      .map((i) => aggDe(shiftMes(mesSel, -i)).despesa)
      .filter((d) => d > 0);
    if (anteriores.length === 0) return null;
    const media = anteriores.reduce((s, d) => s + d, 0) / anteriores.length;
    const referencia = projecao ? projecao.projetado : cur.despesa;
    return { media, referencia, pct: pctVar(referencia, media), meses: anteriores.length };
  }, [mesSel, aggDe, projecao, cur.despesa]);

  // Categorias que mais subiram vs mês anterior
  const subidas = useMemo(() => {
    const out: Array<{ nome: string; delta: number }> = [];
    cur.porCategoria.forEach((valor, nome) => {
      const antes = prev.porCategoria.get(nome) || 0;
      const delta = valor - antes;
      if (antes > 0 && delta > 0) out.push({ nome, delta });
    });
    return out.sort((a, b) => b.delta - a.delta).slice(0, 3);
  }, [cur, prev]);

  const categoriaData = useMemo((): HBarItem[] => {
    const total = cur.despesa;
    if (!total) return [];
    const arr = Array.from(cur.porCategoria.entries()).sort(([, a], [, b]) => b - a);
    const top = arr.slice(0, 5).map(([label, value]) => ({
      label, value, pct: (value / total) * 100, color: c.accent,
    }));
    const rest = arr.slice(5).reduce((s, [, v]) => s + v, 0);
    if (rest > 0) top.push({ label: 'Outros', value: rest, pct: (rest / total) * 100, color: `${c.muted}88` });
    return top;
  }, [cur, c.accent, c.muted]);

  // Últimos 12 meses terminando no mês selecionado
  const serie12 = useMemo(() => {
    const out: DualBarData[] = [];
    for (let i = 11; i >= 0; i--) {
      const k = shiftMes(mesSel, -i);
      const a = aggDe(k);
      out.push({ label: MESES_SHORT[parseInt(k.slice(5, 7), 10) - 1], receita: a.receita, despesa: a.despesa });
    }
    return out;
  }, [mesSel, aggDe]);

  const mesesPositivos = serie12.filter((d) => d.receita > 0 && d.receita >= d.despesa).length;
  const mesesComDados = serie12.filter((d) => d.receita > 0 || d.despesa > 0).length;

  const alternar = (id: PerguntaId) => setAberta((prevId) => (prevId === id ? null : id));

  // ─── Render ───────────────────────────────────────────────────────────────

  const s = makeStyles(c);

  const respostaNormalFinal = (() => {
    if (!normal || normal.pct === null) return 'Sem histórico para comparar';
    if (normal.pct > 10) return `Sim, ${normal.pct.toFixed(0)}% acima do normal`;
    if (normal.pct < -10) return `Não, ${Math.abs(normal.pct).toFixed(0)}% abaixo do normal`;
    return 'Dentro do normal';
  })();
  const corNormal = !normal || normal.pct === null
    ? c.muted
    : normal.pct > 10 ? c.danger : normal.pct < -10 ? c.accent : c.text;

  const top3 = categoriaData.filter((x) => x.label !== 'Outros').slice(0, 3);
  const respostaOnde = top3.length > 0
    ? top3.map((x) => `${x.label} ${x.pct.toFixed(0)}%`).join(' · ')
    : 'Sem gastos no mês';

  const deltaTag = (v: number | null, bomQuandoSobe: boolean) => {
    if (v === null) return null;
    const bom = bomQuandoSobe ? v >= 0 : v <= 0;
    return (
      <Text style={[s.delta, { color: bom ? c.accent : c.danger }]}>
        {v >= 0 ? '▲' : '▼'} {Math.abs(v).toFixed(0)}% vs mês anterior
      </Text>
    );
  };

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: c.bg }}
      contentContainerStyle={s.container}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={c.accent} />}
      showsVerticalScrollIndicator={false}
    >
      {/* Navegação de mês */}
      <View style={s.mesRow}>
        <Pressable
          onPress={() => podeVoltar && setMesSel(shiftMes(mesSel, -1))}
          disabled={!podeVoltar}
          accessibilityRole="button"
          accessibilityLabel="Mês anterior"
          style={[s.navBtn, !podeVoltar && s.navBtnOff]}
        >
          <Text style={s.navTxt}>‹</Text>
        </Pressable>
        <Text style={s.mesLabel}>{labelMes(mesSel)}</Text>
        <Pressable
          onPress={() => podeAvancar && setMesSel(shiftMes(mesSel, 1))}
          disabled={!podeAvancar}
          accessibilityRole="button"
          accessibilityLabel="Próximo mês"
          style={[s.navBtn, !podeAvancar && s.navBtnOff]}
        >
          <Text style={s.navTxt}>›</Text>
        </Pressable>
      </View>

      {opcoesTitular.length > 0 && (
        <View style={s.titularBox}>
          <Text style={s.eye}>TITULAR DO CARTÃO</Text>
          <View style={s.titularRow}>
            {(['__todos__', ...opcoesTitular]).map((nome) => {
              const todos = nome === '__todos__';
              const ativo = todos ? titulares.length === 0 : titulares.includes(nome);
              return (
                <Pressable
                  key={nome}
                  onPress={() => (todos ? setTitulares([]) : toggleTitular(nome))}
                  accessibilityRole="button"
                  accessibilityLabel={todos ? 'Todos os titulares' : `Titular ${nome}`}
                  accessibilityState={{ selected: ativo }}
                  style={[s.chip, ativo && s.chipActive]}
                >
                  <Text style={[s.chipLabel, ativo && s.chipLabelActive]}>{todos ? 'Todos' : nome}</Text>
                </Pressable>
              );
            })}
          </View>
        </View>
      )}

      {loading && (
        <View style={s.loadingBox}>
          <ActivityIndicator size="large" color={c.accent} />
          <Text style={s.loadingText}>Processando dados…</Text>
        </View>
      )}

      {!loading && !temMovimento && (
        <View style={s.loadingBox}>
          <Text style={s.loadingText}>Nenhum lançamento em {labelMes(mesSel)}</Text>
        </View>
      )}

      {!loading && temMovimento && (
        <>
          {/* Veredito do mês */}
          <View style={[s.hero, { borderColor: sobra >= 0 ? c.borderSoft : `${c.danger}66` }]}>
            <Text style={s.eye}>{isAtual ? 'ATÉ AGORA NESTE MÊS' : 'RESULTADO DO MÊS'}</Text>
            <Text style={[s.heroVal, { color: sobra >= 0 ? c.accent : c.danger }]} numberOfLines={1} adjustsFontSizeToFit>
              {sobra >= 0 ? 'Sobrou ' : 'Faltou '}{fmoney(sobra)}
            </Text>
            <Text style={s.heroSub}>
              {taxa !== null
                ? sobra >= 0
                  ? `${taxa.toFixed(0)}% da receita ficou com você`
                  : 'Os gastos passaram da receita'
                : 'Sem receita lançada neste mês'}
            </Text>
          </View>

          {/* Indicadores */}
          <View style={s.kpiRow}>
            <View style={s.kpi}>
              <Text style={s.kpiLabel}>Receitas</Text>
              <Text style={[s.kpiVal, { color: c.accent }]} numberOfLines={1} adjustsFontSizeToFit>
                {fmoney(cur.receita)}
              </Text>
              {deltaTag(varReceita, true)}
            </View>
            <View style={s.kpi}>
              <Text style={s.kpiLabel}>Gastos</Text>
              <Text style={[s.kpiVal, { color: c.danger }]} numberOfLines={1} adjustsFontSizeToFit>
                {fmoney(cur.despesa)}
              </Text>
              {deltaTag(varDespesa, false)}
            </View>
          </View>

          {/* Perguntas */}
          <Pergunta
            styles={s}
            pergunta="QUANTO SOBROU AO LONGO DO TEMPO?"
            resposta={mesesComDados > 0 ? `${mesesPositivos} de ${mesesComDados} meses no azul` : 'Sem dados'}
            respostaColor={mesesComDados > 0 && mesesPositivos >= mesesComDados / 2 ? c.accent : c.danger}
            aberta={aberta === 'sobra'}
            onToggle={() => alternar('sobra')}
          >
            <DualBarChart data={serie12} width={chartW} destaque={serie12.length - 1} />
            <View style={s.legend}>
              <View style={s.legendItem}>
                <View style={[s.legendDot, { backgroundColor: c.accent }]} />
                <Text style={s.legendText}>Receita</Text>
              </View>
              <View style={s.legendItem}>
                <View style={[s.legendDot, { backgroundColor: c.danger }]} />
                <Text style={s.legendText}>Gastos</Text>
              </View>
              <Text style={s.legendText}>Últimos 12 meses · mês selecionado em destaque</Text>
            </View>
          </Pergunta>

          <Pergunta
            styles={s}
            pergunta="ESTOU GASTANDO MAIS QUE O NORMAL?"
            resposta={respostaNormalFinal}
            respostaColor={corNormal}
            aberta={aberta === 'normal'}
            onToggle={() => alternar('normal')}
          >
            {normal ? (
              <View style={s.projGrid}>
                <View style={s.projCard}>
                  <Text style={s.projLabel}>{projecao ? 'Projeção do mês' : 'Gastos do mês'}</Text>
                  <Text style={[s.projVal, { color: c.danger }]}>{fmoney(normal.referencia)}</Text>
                </View>
                <View style={s.projCard}>
                  <Text style={s.projLabel}>Média {normal.meses} meses anteriores</Text>
                  <Text style={[s.projVal, { color: c.text }]}>{fmoney(normal.media)}</Text>
                </View>
              </View>
            ) : (
              <Text style={s.cardSub}>Ainda não há meses anteriores com gastos para comparar.</Text>
            )}
            {subidas.length > 0 ? (
              <View style={{ marginTop: 14 }}>
                <Text style={s.kpiLabel}>O que mais subiu vs mês anterior</Text>
                {subidas.map((x) => (
                  <View key={x.nome} style={s.subidaRow}>
                    <Text style={s.subidaNome} numberOfLines={1}>{x.nome}</Text>
                    <Text style={[s.subidaVal, { color: c.danger }]}>+{fmoney(x.delta)}</Text>
                  </View>
                ))}
              </View>
            ) : null}
          </Pergunta>

          <Pergunta
            styles={s}
            pergunta="PARA ONDE FOI O DINHEIRO?"
            resposta={respostaOnde}
            respostaColor={c.text}
            aberta={aberta === 'onde'}
            onToggle={() => alternar('onde')}
          >
            {categoriaData.length > 0
              ? <HBarChart data={categoriaData} width={chartW} />
              : <Text style={s.cardSub}>Sem gastos neste mês.</Text>}
          </Pergunta>

          {projecao ? (
            <Pergunta
              styles={s}
              pergunta="COMO O MÊS FECHA?"
              resposta={`Gastos ~${fmoney(projecao.projetado)} · ${projecao.resultado >= 0 ? 'sobra' : 'falta'} ~${fmoney(projecao.resultado)}`}
              respostaColor={projecao.resultado >= 0 ? c.accent : c.danger}
              aberta={aberta === 'fecha'}
              onToggle={() => alternar('fecha')}
            >
              <Text style={s.cardSub}>
                Dia {projecao.diasPassados} de {projecao.diasTotal} · média de{' '}
                <Text style={{ color: c.text, fontWeight: '600' }}>{fmoney(projecao.mediaDia)}/dia</Text>
              </Text>
              <View style={s.progTrack}>
                <View style={[s.progFill, { width: `${(projecao.diasPassados / projecao.diasTotal) * 100}%` }]} />
              </View>
              <View style={s.projGrid}>
                <View style={s.projCard}>
                  <Text style={s.projLabel}>Gastos projetados</Text>
                  <Text style={[s.projVal, { color: c.danger }]}>{fmoney(projecao.projetado)}</Text>
                </View>
                <View style={s.projCard}>
                  <Text style={s.projLabel}>Receita estimada</Text>
                  <Text style={[s.projVal, { color: c.accent }]}>{fmoney(projecao.recEstimada)}</Text>
                </View>
                <View style={s.projCard}>
                  <Text style={s.projLabel}>Resultado esperado</Text>
                  <Text style={[s.projVal, { color: projecao.resultado >= 0 ? c.accent : c.danger }]}>
                    {fsigned(projecao.resultado)}
                  </Text>
                </View>
                {projecao.vsAnterior !== null ? (
                  <View style={s.projCard}>
                    <Text style={s.projLabel}>Gastos vs mês anterior</Text>
                    <Text style={[s.projVal, { color: projecao.vsAnterior <= 0 ? c.accent : c.danger }]}>
                      {projecao.vsAnterior >= 0 ? '+' : ''}{projecao.vsAnterior.toFixed(0)}%
                    </Text>
                  </View>
                ) : null}
              </View>
            </Pergunta>
          ) : null}
        </>
      )}
    </ScrollView>
  );
}

// ─── Styles ───────────────────────────────────────────────────────────────────

function makeStyles(c: typeof fg.colors) {
  return StyleSheet.create({
    container: {
      paddingHorizontal: 20,
      paddingTop: 16,
      paddingBottom: 48,
      width: '100%',
      maxWidth: 960,
      alignSelf: 'center',
    },
    mesRow: {
      flexDirection: 'row', alignItems: 'center',
      justifyContent: 'space-between', marginBottom: 16,
    },
    mesLabel: { fontSize: 18, fontWeight: '600', color: c.text },
    navBtn: {
      width: 40, height: 40, borderRadius: 12, borderWidth: 1,
      alignItems: 'center', justifyContent: 'center',
      backgroundColor: c.surface, borderColor: c.border,
    },
    navBtnOff: { opacity: 0.35 },
    navTxt: { fontSize: 22, color: c.text, lineHeight: 24 },
    titularBox: { marginBottom: 14 },
    titularRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 2 },
    chip: {
      paddingHorizontal: 12, paddingVertical: 7,
      borderRadius: 8, borderWidth: 1,
      backgroundColor: c.surface, borderColor: c.border,
    },
    chipActive: { backgroundColor: c.elevated, borderColor: c.accent },
    chipLabel: { fontSize: 12, fontWeight: '500', color: c.muted },
    chipLabelActive: { color: c.accent },
    loadingBox: { alignItems: 'center', paddingVertical: 60 },
    loadingText: { color: c.muted, fontSize: 13, marginTop: 12 },
    hero: {
      backgroundColor: c.elevated, borderWidth: 1,
      borderRadius: 16, padding: 18, marginBottom: 12,
    },
    heroVal: { fontSize: 30, fontWeight: '700', marginTop: 4 },
    heroSub: { fontSize: 13, color: c.muted, marginTop: 6 },
    kpiRow: { flexDirection: 'row', gap: 10, marginBottom: 12 },
    kpi: {
      flex: 1, backgroundColor: c.surface,
      borderWidth: 1, borderColor: c.border,
      borderRadius: 12, padding: 12,
    },
    kpiLabel: {
      fontSize: 10, color: c.muted,
      letterSpacing: 0.5, textTransform: 'uppercase', marginBottom: 4,
    },
    kpiVal: { fontSize: 17, fontWeight: '700' },
    delta: { fontSize: 11, marginTop: 4 },
    card: {
      backgroundColor: c.surface, borderWidth: 1,
      borderColor: c.border, borderRadius: 14,
      marginBottom: 10, overflow: 'hidden',
    },
    perguntaHead: {
      flexDirection: 'row', alignItems: 'center',
      padding: 16, gap: 10,
    },
    perguntaBody: { paddingHorizontal: 16, paddingBottom: 16 },
    eye: {
      fontSize: 10, letterSpacing: 0.8,
      textTransform: 'uppercase', color: c.muted, marginBottom: 4,
    },
    resposta: { fontSize: 15, fontWeight: '600' },
    chevron: { fontSize: 16, color: c.muted },
    cardSub: { fontSize: 12, color: c.muted, lineHeight: 17 },
    legend: {
      flexDirection: 'row', flexWrap: 'wrap', gap: 14,
      marginTop: 8, alignItems: 'center',
    },
    legendItem: { flexDirection: 'row', alignItems: 'center', gap: 5 },
    legendDot: { width: 10, height: 6, borderRadius: 3 },
    legendText: { fontSize: 10, color: c.muted },
    projGrid: {
      flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 12,
    },
    projCard: {
      flex: 1, minWidth: '45%',
      backgroundColor: c.bg, borderWidth: 1,
      borderColor: c.border, borderRadius: 10, padding: 12,
    },
    projLabel: {
      fontSize: 10, color: c.muted,
      letterSpacing: 0.3, textTransform: 'uppercase', marginBottom: 4,
    },
    projVal: { fontSize: 16, fontWeight: '700' },
    subidaRow: {
      flexDirection: 'row', justifyContent: 'space-between',
      paddingVertical: 8, borderBottomWidth: 1, borderBottomColor: c.border,
    },
    subidaNome: { flex: 1, color: c.text, fontSize: 13 },
    subidaVal: { fontSize: 13, fontWeight: '700' },
    progTrack: {
      height: 6, backgroundColor: c.border, borderRadius: 3,
      marginTop: 10, overflow: 'hidden',
    },
    progFill: { height: 6, backgroundColor: c.accent, borderRadius: 3 },
  });
}
