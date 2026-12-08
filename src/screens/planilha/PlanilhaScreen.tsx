// src/screens/planilha/PlanilhaScreen.tsx
// Orçamento mensal: previsões mês a mês e comparação Previsto × Realizado por categoria.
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
  criarPrevisaoAvulsa,
  criarRecorrencia,
  editarEAdiante,
  editarSoEsta,
  encerrarRecorrencia,
  excluirPrevisao,
  garantirPrevisoes,
  type DadosPrevisao,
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

type Previsao = {
  id: string;
  recorrencia_id: string | null;
  mes: string;
  data_prevista: string;
  tipo: TipoRecorrencia;
  descricao: string;
  valor: number;
  categoria_id: string | null;
  grupo: string | null;
  subgrupo: string | null;
};

type Realizado = {
  id: string;
  descricao: string | null;
  data_despesa: string | null;
  data_caixa: string | null;
  status: string | null;
  tipo: TipoRecorrencia;
  valor: number | null;
  conta_id: string | null;
  categoria_id: string | null;
  grupo: string | null;
  subgrupo: string | null;
};

type Celula = { valor: number; id: string };

type LinhaPlanilha = {
  key: string;
  tipo: TipoRecorrencia;
  descricao: string;
  dia: number;
  recorrente: boolean;
  celulas: Map<string, Celula>;
  total: number;
};

type LinhaComparar = {
  key: string;
  tipo: TipoRecorrencia;
  grupoNome: string;
  subNome: string;
  previsto: number;
  realizado: number;
};

type GrupoComparar = {
  key: string;
  tipo: TipoRecorrencia;
  nome: string;
  previsto: number;
  realizado: number;
  itens: LinhaComparar[];
};

type FormState = {
  prevId: string | null; // null = nova
  recorrente: boolean; // nova: repetir todo mês | edição: previsão pertence a uma recorrência
  tipo: TipoRecorrencia;
  descricao: string;
  valor: string;
  dia: string;
  mes: string; // 'AAAA-MM' (previsão avulsa)
  categoriaId: string | null;
};

type ItemGrid = { key: string; nome: string; vals: Map<string, number>; total: number };

type GrupoGrid = {
  key: string;
  tipo: TipoRecorrencia;
  nome: string;
  vals: Map<string, number>;
  total: number;
  itens: ItemGrid[];
};

type Modo = 'previsoes' | 'realizado' | 'comparar';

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
const fsig = (v: number) => `${v < 0 ? '-' : ''}${fnum(v)}`;
const fmoney = (v: number) => v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

const mesCurto = (ym: string) => `${MESES_SHORT[parseInt(ym.slice(5, 7), 10) - 1]} ${ym.slice(2, 4)}`;
const mesLongo = (ym: string) => `${MESES_SHORT[parseInt(ym.slice(5, 7), 10) - 1]}/${ym.slice(0, 4)}`;
const fimDoMes = (ym: string) => `${ym}-${String(ultimoDiaDoMes(ym)).padStart(2, '0')}`;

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
  const [previsoes, setPrevisoes] = useState<Previsao[]>([]);
  const [realizados, setRealizados] = useState<Realizado[]>([]);

  const [modo, setModo] = useState<Modo>('previsoes');
  const [startYm, setStartYm] = useState(() => ymDe(new Date()));
  const [nMeses, setNMeses] = useState<3 | 6 | 12>(6);

  const [gruposFechados, setGruposFechados] = useState<Record<string, boolean>>({});
  const [form, setForm] = useState<FormState | null>(null);
  const [buscaCat, setBuscaCat] = useState('');
  const [salvando, setSalvando] = useState(false);

  const meses = useMemo(() => mesesEntre(startYm, ymAdd(startYm, nMeses - 1)), [startYm, nMeses]);

  // ── Carga ───────────────────────────────────────────────────────────────────

  const carregarPrevisoes = useCallback(async (gid: string, ini: string, fim: string) => {
    const PAGE = 1000;
    const todas: Previsao[] = [];
    for (let from = 0; from < 20 * PAGE; from += PAGE) {
      const { data, error } = await supabase
        .from('previsoes')
        .select('id,recorrencia_id,mes,data_prevista,tipo,descricao,valor,categoria_id,grupo,subgrupo')
        .eq('grupo_id', gid)
        .gte('mes', ini)
        .lte('mes', fim)
        .order('mes', { ascending: true })
        .order('id', { ascending: true })
        .range(from, from + PAGE - 1);
      if (error) throw new Error(`Não foi possível carregar as previsões. (${error.message})`);
      todas.push(...((data || []) as Previsao[]));
      if (!data || data.length < PAGE) break;
    }
    setPrevisoes(todas);
  }, []);

  const carregarRealizados = useCallback(async (gid: string, ini: string, fim: string) => {
    const PAGE = 1000;
    const todas: Realizado[] = [];
    for (let from = 0; from < 50 * PAGE; from += PAGE) {
      const { data, error } = await supabase
        .from('transacoes')
        .select('id,descricao,data_despesa,data_caixa,status,tipo,valor,conta_id,categoria_id,grupo,subgrupo')
        .eq('grupo_id', gid)
        .in('tipo', ['receita', 'despesa'])
        .or('status.is.null,status.eq.confirmada')
        .gte('data_despesa', `${ini}-01`)
        .lte('data_despesa', fimDoMes(fim))
        .order('id', { ascending: true })
        .range(from, from + PAGE - 1);
      if (error) throw new Error(`Não foi possível carregar o realizado. (${error.message})`);
      todas.push(...((data || []) as Realizado[]));
      if (!data || data.length < PAGE) break;
    }
    setRealizados(todas);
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
        supabase.from('contas').select('id, nome, tipo').eq('grupo_id', gid),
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

      if (modo === 'previsoes') {
        await carregarPrevisoes(gid, meses[0], meses[meses.length - 1]);
      } else if (modo === 'realizado') {
        await carregarRealizados(gid, meses[0], meses[meses.length - 1]);
      } else {
        await Promise.all([carregarPrevisoes(gid, startYm, startYm), carregarRealizados(gid, startYm, startYm)]);
      }
    } catch (e: any) {
      setErro(e?.message || 'Erro ao carregar a planilha.');
      setPrevisoes([]);
      setRealizados([]);
    }
  }, [carregarPrevisoes, carregarRealizados, meses, modo, startYm]);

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

  // ── Modelo: grade de previsões ──────────────────────────────────────────────

  const mapaPrev = useMemo(() => new Map(previsoes.map((p) => [p.id, p])), [previsoes]);

  const linhas = useMemo<LinhaPlanilha[]>(() => {
    const map = new Map<string, LinhaPlanilha>();
    for (const p of previsoes) {
      if (!meses.includes(p.mes)) continue;
      const desc = (p.descricao || '(Sem descrição)').trim();
      const key = p.recorrencia_id ?? `${p.tipo}|${normalizarTexto(desc)}`;
      let l = map.get(key);
      if (!l) {
        l = {
          key,
          tipo: p.tipo,
          descricao: desc,
          dia: parseInt((p.data_prevista || '').slice(8, 10), 10) || 1,
          recorrente: !!p.recorrencia_id,
          celulas: new Map(),
          total: 0,
        };
        map.set(key, l);
      }
      const v = Math.abs(Number(p.valor || 0));
      const cel = l.celulas.get(p.mes);
      l.celulas.set(p.mes, { valor: (cel?.valor ?? 0) + v, id: cel?.id ?? p.id });
      l.total += v;
    }
    return Array.from(map.values()).sort((a, b) => a.dia - b.dia || a.descricao.localeCompare(b.descricao, 'pt-BR'));
  }, [previsoes, meses]);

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
      const resultado = receitas - despesas;
      acumulado += resultado;
      return { ym, receitas, despesas, resultado, acumulado };
    });
  }, [linhas, meses]);

  const somaPeriodo = useMemo(
    () => totais.reduce(
      (a, t) => ({ receitas: a.receitas + t.receitas, despesas: a.despesas + t.despesas, resultado: a.resultado + t.resultado }),
      { receitas: 0, despesas: 0, resultado: 0 }
    ),
    [totais]
  );

  // ── Modelo: comparação por categoria (mês único) ────────────────────────────

  const comparar = useMemo(() => {
    const tipoConta = new Map(contas.map((x) => [x.id, (x.tipo || '').toLowerCase()]));
    const catPorId = new Map(categorias.map((x) => [x.id, x]));
    const map = new Map<string, LinhaComparar>();

    const linha = (tipo: TipoRecorrencia, catId: string | null, grupo: string | null, sub: string | null) => {
      const key = `${tipo}|${catId ?? 'sem'}`;
      let l = map.get(key);
      if (!l) {
        const cat = catId ? catPorId.get(catId) : undefined;
        l = {
          key,
          tipo,
          grupoNome: grupo ?? cat?.grupo ?? 'Sem categoria',
          subNome: sub ?? cat?.subgrupo ?? '',
          previsto: 0,
          realizado: 0,
        };
        map.set(key, l);
      }
      return l;
    };

    for (const p of previsoes) {
      if (p.mes !== startYm) continue;
      linha(p.tipo, p.categoria_id, p.grupo, p.subgrupo).previsto += Math.abs(Number(p.valor || 0));
    }
    for (const r of realizados) {
      const v = Number(r.valor || 0);
      // Cartão: valor negativo é crédito (abate a despesa); nas demais contas vale o módulo.
      const efetivo = tipoConta.get(r.conta_id || '') === 'cartao' ? v : Math.abs(v);
      linha(r.tipo, r.categoria_id, r.grupo, r.subgrupo).realizado += efetivo;
    }

    const ordenar = <T extends { previsto: number; realizado: number }>(a: T, b: T) =>
      Math.max(b.previsto, b.realizado) - Math.max(a.previsto, a.realizado);

    const agrupar = (tipo: TipoRecorrencia): GrupoComparar[] => {
      const grupos = new Map<string, GrupoComparar>();
      for (const l of map.values()) {
        if (l.tipo !== tipo) continue;
        const key = `${tipo}|${l.grupoNome}`;
        let g = grupos.get(key);
        if (!g) {
          g = { key, tipo, nome: l.grupoNome, previsto: 0, realizado: 0, itens: [] };
          grupos.set(key, g);
        }
        g.previsto += l.previsto;
        g.realizado += l.realizado;
        g.itens.push(l);
      }
      const out = Array.from(grupos.values()).sort(ordenar);
      out.forEach((g) => g.itens.sort(ordenar));
      return out;
    };

    const despesas = agrupar('despesa');
    const receitas = agrupar('receita');
    const soma = (gs: GrupoComparar[], k: 'previsto' | 'realizado') => gs.reduce((a, g) => a + g[k], 0);
    return {
      despesas,
      receitas,
      tot: {
        recPrev: soma(receitas, 'previsto'),
        recReal: soma(receitas, 'realizado'),
        desPrev: soma(despesas, 'previsto'),
        desReal: soma(despesas, 'realizado'),
      },
    };
  }, [previsoes, realizados, contas, categorias, startYm]);

  // ── Modelo: realizado mês a mês por grupo e subcategoria ────────────────────

  const gridReal = useMemo(() => {
    const tipoConta = new Map(contas.map((x) => [x.id, (x.tipo || '').toLowerCase()]));
    const catPorId = new Map(categorias.map((x) => [x.id, x]));
    const somar = (m: Map<string, number>, ym: string, v: number) => m.set(ym, (m.get(ym) ?? 0) + v);

    const grupos = new Map<string, Omit<GrupoGrid, 'itens'> & { itens: Map<string, ItemGrid> }>();
    for (const r of realizados) {
      const ym = (r.data_despesa || '').slice(0, 7);
      if (!meses.includes(ym)) continue;
      const cat = r.categoria_id ? catPorId.get(r.categoria_id) : undefined;
      const gNome = r.grupo ?? cat?.grupo ?? 'Sem categoria';
      const sNome = r.subgrupo ?? cat?.subgrupo ?? '';
      const v0 = Number(r.valor || 0);
      // Cartão: valor negativo é crédito (abate a despesa); nas demais contas vale o módulo.
      const v = tipoConta.get(r.conta_id || '') === 'cartao' ? v0 : Math.abs(v0);

      const gk = `${r.tipo}|${gNome}`;
      let g = grupos.get(gk);
      if (!g) {
        g = { key: `r|${gk}`, tipo: r.tipo, nome: gNome, vals: new Map(), total: 0, itens: new Map() };
        grupos.set(gk, g);
      }
      somar(g.vals, ym, v);
      g.total += v;

      let it = g.itens.get(sNome);
      if (!it) {
        it = { key: `${g.key}|${sNome}`, nome: sNome, vals: new Map(), total: 0 };
        g.itens.set(sNome, it);
      }
      somar(it.vals, ym, v);
      it.total += v;
    }

    const porTotal = <T extends { total: number }>(a: T, b: T) => b.total - a.total;
    const montar = (tipo: TipoRecorrencia): GrupoGrid[] =>
      Array.from(grupos.values())
        .filter((g) => g.tipo === tipo)
        .map((g) => ({ ...g, itens: Array.from(g.itens.values()).sort(porTotal) }))
        .sort(porTotal);

    const despesas = montar('despesa');
    const receitas = montar('receita');
    let acumulado = 0;
    const porMes = meses.map((ym) => {
      const rec = receitas.reduce((a, g) => a + (g.vals.get(ym) ?? 0), 0);
      const des = despesas.reduce((a, g) => a + (g.vals.get(ym) ?? 0), 0);
      acumulado += rec - des;
      return { ym, receitas: rec, despesas: des, resultado: rec - des, acumulado };
    });
    const soma = porMes.reduce(
      (a, t) => ({ receitas: a.receitas + t.receitas, despesas: a.despesas + t.despesas }),
      { receitas: 0, despesas: 0 }
    );
    return { despesas, receitas, porMes, soma };
  }, [realizados, contas, categorias, meses]);

  // Lista individual dos lançamentos por trás de um valor (grupo/subcategoria, num mês ou no período)
  const abrirDrill = (tipo: TipoRecorrencia, grupoNome: string, subNome: string | null, ym: string | null) => {
    const catPorId = new Map(categorias.map((x) => [x.id, x]));
    const itens = realizados.filter((r) => {
      if (r.tipo !== tipo) return false;
      const cat = r.categoria_id ? catPorId.get(r.categoria_id) : undefined;
      if ((r.grupo ?? cat?.grupo ?? 'Sem categoria') !== grupoNome) return false;
      if (subNome !== null && (r.subgrupo ?? cat?.subgrupo ?? '') !== subNome) return false;
      return ym === null || (r.data_despesa || '').slice(0, 7) === ym;
    });
    const contaNomes: Record<string, string> = {};
    contas.forEach((x) => { contaNomes[x.id] = x.nome; });
    navigation.navigate('DrillDownLancamentos', {
      items: itens,
      titulo: subNome ? `${grupoNome} › ${subNome}` : grupoNome,
      subtitulo: ym ? mesLongo(ym) : `${mesLongo(meses[0])} a ${mesLongo(meses[meses.length - 1])}`,
      contaNomes,
    });
  };

  // ── Formulário ──────────────────────────────────────────────────────────────

  const abrirNova = () => {
    setBuscaCat('');
    setForm({
      prevId: null,
      recorrente: true,
      tipo: 'despesa',
      descricao: '',
      valor: '',
      dia: String(new Date().getDate()),
      mes: startYm,
      categoriaId: null,
    });
  };

  const abrirCelula = (l: LinhaPlanilha, ym: string) => {
    if (isViewer) return;
    const cel = l.celulas.get(ym);
    const p = cel ? mapaPrev.get(cel.id) : undefined;
    if (!p) return;
    setBuscaCat('');
    setForm({
      prevId: p.id,
      recorrente: !!p.recorrencia_id,
      tipo: p.tipo,
      descricao: p.descricao || '',
      valor: fnum(Number(p.valor || 0)),
      dia: String(parseInt((p.data_prevista || '').slice(8, 10), 10) || 1),
      mes: p.mes,
      categoriaId: p.categoria_id,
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

  const dadosDoForm = (): DadosPrevisao | string => {
    if (!form) return 'Formulário vazio.';
    const descricao = form.descricao.trim();
    const valor = parseValor(form.valor);
    const dia = parseInt(form.dia, 10);
    if (!descricao) return 'Informe a descrição.';
    if (!(valor > 0)) return 'Informe um valor maior que zero.';
    if (!(dia >= 1 && dia <= 31)) return 'O dia do mês deve estar entre 1 e 31.';
    if (!form.categoriaId) return 'Escolha a categoria: é por ela que o previsto é comparado com o realizado.';
    return {
      tipo: form.tipo,
      descricao,
      valor,
      diaMes: dia,
      categoriaId: form.categoriaId,
      grupo: categoriaSel?.grupo ?? null,
      subgrupo: categoriaSel?.subgrupo ?? null,
    };
  };

  const executar = async (fn: () => Promise<void>) => {
    if (salvando) return;
    setSalvando(true);
    try {
      await fn();
      setForm(null);
      await carregarTudo();
    } catch (e: any) {
      alertar('Erro', e?.message || 'Não foi possível concluir.');
    } finally {
      setSalvando(false);
    }
  };

  const salvar = async (escopo: 'esta' | 'adiante') => {
    if (!grupoId || !form) return;
    const d = dadosDoForm();
    if (typeof d === 'string') {
      alertar('Validação', d);
      return;
    }
    if (form.prevId === null) {
      if (form.recorrente) await executar(() => criarRecorrencia(grupoId, d, form.mes));
      else await executar(() => criarPrevisaoAvulsa(grupoId, d, form.mes));
    } else {
      const id = form.prevId;
      if (escopo === 'adiante') await executar(() => editarEAdiante(id, d));
      else await executar(() => editarSoEsta(id, d));
    }
  };

  const excluir = async () => {
    if (!form?.prevId) return;
    const ok = await confirmar('Excluir previsão?', `A previsão de ${mesLongo(form.mes)} será apagada.`);
    if (!ok) return;
    const id = form.prevId;
    await executar(() => excluirPrevisao(id));
  };

  const encerrar = async () => {
    if (!form?.prevId) return;
    const ok = await confirmar(
      'Encerrar recorrência?',
      `As previsões de ${mesLongo(form.mes)} em diante serão apagadas e novas não serão geradas. Meses anteriores continuam.`
    );
    if (!ok) return;
    const id = form.prevId;
    await executar(() => encerrarRecorrencia(id));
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
  const corDif = (v: number) => (v >= 0 ? c.accent : c.danger);
  const tituloPeriodo = modo === 'comparar'
    ? mesLongo(startYm)
    : `${mesLongo(meses[0])} a ${mesLongo(meses[meses.length - 1])}`;

  const renderGrupoGrid = (g: GrupoGrid) => {
    const aberto = !gruposFechados[g.key];
    const cor = g.tipo === 'receita' ? c.accent : c.text;
    const celulas = (vals: Map<string, number>, total: number, negrito: boolean, sub: string | null) => {
      const quem = sub ? `${g.nome} ${sub}` : g.nome;
      return (
        <>
          {meses.map((ym) => {
            const v = vals.get(ym);
            return (
              <Pressable
                key={ym}
                disabled={!v}
                onPress={() => abrirDrill(g.tipo, g.nome, sub, ym)}
                accessibilityRole="button"
                accessibilityLabel={`Ver lançamentos de ${quem} em ${mesCurto(ym)}`}
                style={s.celValor}
              >
                <Text style={[negrito ? s.totalVal : s.valorTxt, { color: cor }]} numberOfLines={1}>{v ? fnum(v) : ''}</Text>
              </Pressable>
            );
          })}
          <Pressable
            onPress={() => abrirDrill(g.tipo, g.nome, sub, null)}
            accessibilityRole="button"
            accessibilityLabel={`Ver todos os lançamentos de ${quem} no período`}
            style={s.celTotalBtn}
          >
            <Text style={[negrito ? s.totalVal : s.valorTxt, { color: cor }]} numberOfLines={1}>{fnum(total)}</Text>
          </Pressable>
        </>
      );
    };
    return (
      <View key={g.key}>
        <View style={[s.linha, s.linhaGrupo]}>
          <Pressable
            onPress={() => setGruposFechados((m) => ({ ...m, [g.key]: aberto }))}
            accessibilityRole="button"
            accessibilityLabel={`${g.nome}: ${aberto ? 'recolher' : 'expandir'} subcategorias`}
            accessibilityState={{ expanded: aberto }}
            style={s.celLabel}
          >
            <Text style={s.totalNome} numberOfLines={2}>{aberto ? '▾' : '▸'} {g.nome}</Text>
          </Pressable>
          {celulas(g.vals, g.total, true, null)}
        </View>
        {aberto && g.itens.map((it) => (
          <View key={it.key} style={s.linha}>
            <Text style={[s.celLabel, s.sub, s.cmpSub]} numberOfLines={2}>{it.nome || '(sem subcategoria)'}</Text>
            {celulas(it.vals, it.total, false, it.nome)}
          </View>
        ))}
      </View>
    );
  };

  const renderGrupoComparar = (g: GrupoComparar) => {
    const aberto = !gruposFechados[g.key];
    const dif = (p: number, r: number) => (g.tipo === 'despesa' ? p - r : r - p);
    const difG = dif(g.previsto, g.realizado);
    return (
      <View key={g.key}>
        <View style={[s.linha, s.linhaGrupo]}>
          <Pressable
            onPress={() => setGruposFechados((m) => ({ ...m, [g.key]: aberto }))}
            accessibilityRole="button"
            accessibilityLabel={`${g.nome}: ${aberto ? 'recolher' : 'expandir'} subcategorias`}
            accessibilityState={{ expanded: aberto }}
            style={s.cmpNomeBtn}
          >
            <Text style={s.totalNome} numberOfLines={2}>{aberto ? '▾' : '▸'} {g.nome}</Text>
          </Pressable>
          <Text style={[s.totalVal, s.cmpNum, { color: c.muted }]}>{g.previsto ? fnum(g.previsto) : '—'}</Text>
          <Pressable
            disabled={!g.realizado}
            onPress={() => abrirDrill(g.tipo, g.nome, null, startYm)}
            accessibilityRole="button"
            accessibilityLabel={`Ver lançamentos de ${g.nome} em ${mesCurto(startYm)}`}
            style={s.cmpNumBtn}
          >
            <Text style={[s.totalVal, { color: c.text }]}>{g.realizado ? fnum(g.realizado) : '—'}</Text>
          </Pressable>
          <Text style={[s.totalVal, s.cmpNum, { color: corDif(difG) }]}>{fsig(difG)}</Text>
        </View>
        {aberto && g.itens.map((l) => {
          const d = dif(l.previsto, l.realizado);
          return (
            <View key={l.key} style={s.linha}>
              <Text style={[s.sub, s.cmpNome, s.cmpSub]} numberOfLines={2}>{l.subNome || '(sem subcategoria)'}</Text>
              <Text style={[s.cmpNum, { color: c.muted }]}>{l.previsto ? fnum(l.previsto) : '—'}</Text>
              <Pressable
                disabled={!l.realizado}
                onPress={() => abrirDrill(l.tipo, l.grupoNome, l.subNome, startYm)}
                accessibilityRole="button"
                accessibilityLabel={`Ver lançamentos de ${l.grupoNome} ${l.subNome} em ${mesCurto(startYm)}`}
                style={s.cmpNumBtn}
              >
                <Text style={[s.valorTxt, { color: c.text }]}>{l.realizado ? fnum(l.realizado) : '—'}</Text>
              </Pressable>
              <Text style={[s.cmpNum, { color: corDif(d) }]}>{fsig(d)}</Text>
            </View>
          );
        })}
      </View>
    );
  };

  const renderTotalComparar = (label: string, prev: number, real: number, tipo: TipoRecorrencia | 'resultado') => {
    const dif = tipo === 'despesa' ? prev - real : real - prev;
    return (
      <View style={[s.linha, s.linhaTotal]}>
        <Text style={[s.totalNome, s.cmpNome]}>{label}</Text>
        <Text style={[s.totalVal, s.cmpNum, { color: c.muted }]}>{fsig(prev)}</Text>
        <Text style={[s.totalVal, s.cmpNum, { color: c.text }]}>{fsig(real)}</Text>
        <Text style={[s.totalVal, s.cmpNum, { color: corDif(dif) }]}>{fsig(dif)}</Text>
      </View>
    );
  };

  return (
    <View style={s.root}>
      <ScrollView
        contentContainerStyle={s.container}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={c.accent} />}
      >
        <View style={s.cabecalho}>
          <View style={{ flex: 1 }}>
            <Text style={s.titulo}>Planilha</Text>
            <Text style={s.muted}>{tituloPeriodo}</Text>
          </View>
          {!isViewer && (
            <Pressable onPress={abrirNova} accessibilityRole="button" accessibilityLabel="Nova previsão" style={s.botaoPrimario}>
              <Text style={s.botaoPrimarioTxt}>+ Previsão</Text>
            </Pressable>
          )}
        </View>

        <View style={[s.grupoBotoes, { marginBottom: 10 }]}>
          {([['previsoes', 'Previsões'], ['realizado', 'Realizado'], ['comparar', 'Previsto × Realizado']] as const).map(([m, label]) => (
            <Pressable
              key={m}
              onPress={() => setModo(m)}
              accessibilityRole="button"
              accessibilityLabel={label}
              accessibilityState={{ selected: modo === m }}
              style={[s.chip, modo === m && s.chipAtivo]}
            >
              <Text style={[s.chipTxt, modo === m && s.chipTxtAtivo]}>{label}</Text>
            </Pressable>
          ))}
        </View>

        <View style={s.controles}>
          {modo !== 'comparar' ? (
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
          ) : <View />}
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

        {modo === 'previsoes' ? (
          linhas.length === 0 ? (
            <View style={s.vazio}>
              <Text style={s.vazioTitulo}>Nenhuma previsão neste período</Text>
              <Text style={s.muted}>
                Cadastre uma previsão (aluguel, salário, mercado…), avulsa ou repetida todo mês, e ela aparece aqui.
              </Text>
            </View>
          ) : (
            <ScrollView horizontal showsHorizontalScrollIndicator>
              <View style={{ width: tabelaW }}>
                <View style={[s.linha, s.linhaCab]}>
                  <Text style={[s.celLabel, s.cabTxt]}>PREVISÃO</Text>
                  {meses.map((ym) => (
                    <Text key={ym} style={[s.celValor, s.cabTxt, ym === ymDe(new Date()) && { color: c.accent }]}>{mesCurto(ym)}</Text>
                  ))}
                  <Text style={[s.celTotal, s.cabTxt]}>TOTAL</Text>
                </View>

                {linhas.map((l) => (
                  <View key={l.key} style={s.linha}>
                    <View style={s.celLabel}>
                      <Text style={s.nome} numberOfLines={1}>{l.descricao}</Text>
                      <Text style={s.sub}>{l.recorrente ? '↻ ' : ''}dia {l.dia}</Text>
                    </View>
                    {meses.map((ym) => {
                      const cel = l.celulas.get(ym);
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
                            <Text style={[s.valorTxt, { color: l.tipo === 'receita' ? c.accent : c.text }]} numberOfLines={1}>
                              {l.tipo === 'receita' ? '+ ' : ''}{fnum(cel.valor)}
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

                <View style={s.separador} />
                {([
                  { label: 'Receitas', pick: (t: typeof totais[number]) => t.receitas, soma: somaPeriodo.receitas, cor: c.accent },
                  { label: 'Despesas', pick: (t: typeof totais[number]) => t.despesas, soma: somaPeriodo.despesas, cor: c.danger },
                  { label: 'Resultado do mês', pick: (t: typeof totais[number]) => t.resultado, soma: somaPeriodo.resultado, cor: null },
                  { label: 'Resultado acumulado', pick: (t: typeof totais[number]) => t.acumulado, soma: null, cor: null },
                ] as const).map((row) => (
                  <View key={row.label} style={[s.linha, s.linhaTotal]}>
                    <Text style={[s.celLabel, s.totalNome]}>{row.label}</Text>
                    {totais.map((t) => {
                      const v = row.pick(t);
                      return (
                        <Text key={t.ym} style={[s.celValor, s.totalVal, { color: row.cor ?? corDif(v) }]} numberOfLines={1}>
                          {fsig(v)}
                        </Text>
                      );
                    })}
                    <Text style={[s.celTotal, s.totalVal, { color: row.cor ?? corDif(row.soma ?? 0) }]} numberOfLines={1}>
                      {row.soma === null ? '' : fsig(row.soma)}
                    </Text>
                  </View>
                ))}
              </View>
            </ScrollView>
          )
        ) : modo === 'realizado' ? (
          gridReal.despesas.length + gridReal.receitas.length === 0 ? (
            <View style={s.vazio}>
              <Text style={s.vazioTitulo}>Nenhum lançamento confirmado neste período</Text>
            </View>
          ) : (
            <ScrollView horizontal showsHorizontalScrollIndicator>
              <View style={{ width: tabelaW }}>
                <View style={[s.linha, s.linhaCab]}>
                  <Text style={[s.celLabel, s.cabTxt]}>CATEGORIA</Text>
                  {meses.map((ym) => (
                    <Text key={ym} style={[s.celValor, s.cabTxt, ym === ymDe(new Date()) && { color: c.accent }]}>{mesCurto(ym)}</Text>
                  ))}
                  <Text style={[s.celTotal, s.cabTxt]}>TOTAL</Text>
                </View>

                {gridReal.despesas.length > 0 && <Text style={s.secao}>Despesas</Text>}
                {gridReal.despesas.map(renderGrupoGrid)}
                {gridReal.receitas.length > 0 && <Text style={s.secao}>Receitas</Text>}
                {gridReal.receitas.map(renderGrupoGrid)}

                <View style={s.separador} />
                {([
                  { label: 'Receitas', pick: (t: typeof gridReal.porMes[number]) => t.receitas, soma: gridReal.soma.receitas, cor: c.accent },
                  { label: 'Despesas', pick: (t: typeof gridReal.porMes[number]) => t.despesas, soma: gridReal.soma.despesas, cor: c.danger },
                  { label: 'Resultado do mês', pick: (t: typeof gridReal.porMes[number]) => t.resultado, soma: gridReal.soma.receitas - gridReal.soma.despesas, cor: null },
                  { label: 'Resultado acumulado', pick: (t: typeof gridReal.porMes[number]) => t.acumulado, soma: null, cor: null },
                ] as const).map((row) => (
                  <View key={row.label} style={[s.linha, s.linhaTotal]}>
                    <Text style={[s.celLabel, s.totalNome]}>{row.label}</Text>
                    {gridReal.porMes.map((t) => {
                      const v = row.pick(t);
                      return (
                        <Text key={t.ym} style={[s.celValor, s.totalVal, { color: row.cor ?? corDif(v) }]} numberOfLines={1}>
                          {fsig(v)}
                        </Text>
                      );
                    })}
                    <Text style={[s.celTotal, s.totalVal, { color: row.cor ?? corDif(row.soma ?? 0) }]} numberOfLines={1}>
                      {row.soma === null ? '' : fsig(row.soma)}
                    </Text>
                  </View>
                ))}
              </View>
            </ScrollView>
          )
        ) : comparar.despesas.length + comparar.receitas.length === 0 ? (
          <View style={s.vazio}>
            <Text style={s.vazioTitulo}>Sem previsões nem lançamentos em {mesLongo(startYm)}</Text>
            <Text style={s.muted}>Cadastre previsões para acompanhar o orçamento do mês.</Text>
          </View>
        ) : (
          <View>
            <View style={[s.linha, s.linhaCab]}>
              <Text style={[s.cabTxt, s.cmpNome, { textAlign: 'left' }]}>CATEGORIA</Text>
              <Text style={[s.cabTxt, s.cmpNum]}>PREVISTO</Text>
              <Text style={[s.cabTxt, s.cmpNum]}>REALIZADO</Text>
              <Text style={[s.cabTxt, s.cmpNum]}>DIFERENÇA</Text>
            </View>

            {comparar.despesas.length > 0 && <Text style={s.secao}>Despesas</Text>}
            {comparar.despesas.map(renderGrupoComparar)}
            {comparar.despesas.length > 0 && renderTotalComparar('Total despesas', comparar.tot.desPrev, comparar.tot.desReal, 'despesa')}

            {comparar.receitas.length > 0 && <Text style={s.secao}>Receitas</Text>}
            {comparar.receitas.map(renderGrupoComparar)}
            {comparar.receitas.length > 0 && renderTotalComparar('Total receitas', comparar.tot.recPrev, comparar.tot.recReal, 'receita')}

            <View style={s.separador} />
            {renderTotalComparar(
              'Resultado do mês',
              comparar.tot.recPrev - comparar.tot.desPrev,
              comparar.tot.recReal - comparar.tot.desReal,
              'resultado'
            )}
          </View>
        )}

        <Text style={[s.muted, { marginTop: 14 }]}>
          {modo === 'previsoes'
            ? 'Previsões são o seu orçamento: não são conciliadas pela importação e não entram nos saldos. ↻ = repete todo mês. Toque em um valor para editar.'
            : modo === 'realizado'
            ? 'Lançamentos confirmados por data da despesa, sem transferências. Toque em um grupo para recolher ou expandir as subcategorias. O acumulado parte do primeiro mês exibido.'
            : 'Realizado = lançamentos confirmados do mês (por data da despesa, sem transferências). Diferença positiva (verde) = dentro do orçado: gastou menos que o previsto ou recebeu mais.'}
        </Text>
      </ScrollView>

      {/* ── Modal: nova previsão / editar ───────────────────────────────── */}
      <Modal visible={!!form} transparent animationType="fade" onRequestClose={() => setForm(null)}>
        <View style={s.backdrop}>
          <View style={s.modal}>
            {form ? (
              <ScrollView keyboardShouldPersistTaps="handled">
                <Text style={s.modalTitulo}>
                  {form.prevId === null ? 'Nova previsão' : `Editar previsão · ${mesLongo(form.mes)}`}
                </Text>

                {form.prevId === null && (
                  <>
                    <View style={[s.grupoBotoes, { marginBottom: 6 }]}>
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
                    <View style={[s.grupoBotoes, { marginBottom: 4 }]}>
                      {([[true, 'Repetir todo mês'], [false, 'Só em um mês']] as const).map(([rec, label]) => (
                        <Pressable
                          key={label}
                          onPress={() => setForm({ ...form, recorrente: rec })}
                          accessibilityRole="button"
                          accessibilityState={{ selected: form.recorrente === rec }}
                          style={[s.chip, form.recorrente === rec && s.chipAtivo]}
                        >
                          <Text style={[s.chipTxt, form.recorrente === rec && s.chipTxtAtivo]}>{label}</Text>
                        </Pressable>
                      ))}
                    </View>
                    <Text style={s.label}>{form.recorrente ? 'Começa em' : 'Mês'}</Text>
                    <View style={s.grupoBotoes}>
                      <Pressable onPress={() => setForm({ ...form, mes: ymAdd(form.mes, -1) })} accessibilityRole="button" accessibilityLabel="Mês anterior" style={s.setaBtn}>
                        <Text style={s.setaTxt}>‹</Text>
                      </Pressable>
                      <Text style={[s.nome, { minWidth: 80, textAlign: 'center' }]}>{mesLongo(form.mes)}</Text>
                      <Pressable onPress={() => setForm({ ...form, mes: ymAdd(form.mes, 1) })} accessibilityRole="button" accessibilityLabel="Próximo mês" style={s.setaBtn}>
                        <Text style={s.setaTxt}>›</Text>
                      </Pressable>
                    </View>
                  </>
                )}

                {form.prevId !== null && form.recorrente && (
                  <Text style={[s.muted, { marginBottom: 4 }]}>
                    Esta previsão faz parte de uma recorrência: você pode alterar só este mês ou este e os seguintes.
                  </Text>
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
                  {form.prevId !== null && form.recorrente ? (
                    <>
                      <Pressable onPress={() => salvar('esta')} disabled={salvando} accessibilityRole="button" accessibilityLabel="Salvar só esta" style={[s.botaoSec, salvando && { opacity: 0.6 }]}>
                        <Text style={s.botaoSecTxt}>Salvar só esta</Text>
                      </Pressable>
                      <Pressable onPress={() => salvar('adiante')} disabled={salvando} accessibilityRole="button" accessibilityLabel="Salvar esta e as seguintes" style={[s.botaoPrimario, salvando && { opacity: 0.6 }]}>
                        <Text style={s.botaoPrimarioTxt}>{salvando ? 'Salvando…' : 'Esta e as seguintes'}</Text>
                      </Pressable>
                    </>
                  ) : (
                    <Pressable onPress={() => salvar('esta')} disabled={salvando} accessibilityRole="button" accessibilityLabel="Salvar" style={[s.botaoPrimario, salvando && { opacity: 0.6 }]}>
                      <Text style={s.botaoPrimarioTxt}>{salvando ? 'Salvando…' : form.prevId === null ? 'Criar' : 'Salvar'}</Text>
                    </Pressable>
                  )}
                </View>

                {form.prevId !== null && (
                  <View style={{ marginTop: 10, gap: 8 }}>
                    <Pressable onPress={excluir} disabled={salvando} accessibilityRole="button" style={[s.botaoSec, { borderColor: c.danger + '88' }]}>
                      <Text style={[s.botaoSecTxt, { color: c.danger }]}>{form.recorrente ? 'Excluir só esta' : 'Excluir previsão'}</Text>
                    </Pressable>
                    {form.recorrente && (
                      <Pressable onPress={encerrar} disabled={salvando} accessibilityRole="button" style={[s.botaoSec, { borderColor: c.danger + '88' }]}>
                        <Text style={[s.botaoSecTxt, { color: c.danger }]}>Encerrar recorrência daqui em diante</Text>
                      </Pressable>
                    )}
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
    grupoBotoes: { flexDirection: 'row', gap: 6, alignItems: 'center', flexWrap: 'wrap' },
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
    linhaTotal: { minHeight: 40 },
    separador: { height: 2, backgroundColor: c.border, marginTop: 2 },
    celLabel: { width: LABEL_W, paddingHorizontal: 10, paddingVertical: 6, justifyContent: 'center' },
    celValor: { width: COL_W, paddingHorizontal: 6, textAlign: 'right', alignItems: 'flex-end', justifyContent: 'center', minHeight: 36 },
    celTotal: { width: TOTAL_W, paddingHorizontal: 8, textAlign: 'right' },
    cabTxt: { color: c.muted, fontSize: 10, fontWeight: '700', letterSpacing: 0.6, textAlign: 'right' },
    nome: { color: c.text, fontSize: 13, fontWeight: '600' },
    sub: { color: c.muted, fontSize: 10, marginTop: 1 },
    valorTxt: { fontSize: 12, fontWeight: '500', textAlign: 'right' },
    totalNome: { color: c.text, fontSize: 12, fontWeight: '700' },
    totalVal: { fontSize: 12, fontWeight: '700', textAlign: 'right' },
    secao: { color: c.muted, fontSize: 11, fontWeight: '700', letterSpacing: 0.8, textTransform: 'uppercase', marginTop: 14, marginBottom: 4, paddingHorizontal: 10 },
    cmpNome: { flex: 2, minWidth: 110, paddingHorizontal: 10, paddingVertical: 6 },
    linhaGrupo: { backgroundColor: c.surface, minHeight: 44 },
    celTotalBtn: { width: TOTAL_W, paddingHorizontal: 8, alignItems: 'flex-end', justifyContent: 'center', minHeight: 36 },
    cmpNomeBtn: { flex: 2, minWidth: 110, paddingHorizontal: 10, paddingVertical: 6 },
    cmpNumBtn: { flex: 1, minWidth: 74, paddingHorizontal: 6, alignItems: 'flex-end', justifyContent: 'center', minHeight: 36 },
    cmpSub: { paddingLeft: 28, fontSize: 12 },
    cmpNum: { flex: 1, minWidth: 74, paddingHorizontal: 6, fontSize: 12, fontWeight: '500', textAlign: 'right' },

    backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.6)', alignItems: 'center', justifyContent: 'center', padding: 16 },
    modal: {
      width: '100%', maxWidth: 520, maxHeight: '92%', backgroundColor: c.surface,
      borderRadius: 16, borderWidth: 1, borderColor: c.border, padding: 18,
    },
    modalTitulo: { color: c.text, fontSize: 16, fontWeight: '600', marginBottom: 8 },
    label: { color: c.muted, fontSize: 10, fontWeight: '700', letterSpacing: 0.6, textTransform: 'uppercase', marginTop: 10, marginBottom: 5 },
    input: {
      backgroundColor: c.bg, borderColor: c.border, borderWidth: 1, borderRadius: 10,
      paddingHorizontal: 12, paddingVertical: 9, color: c.text, fontSize: 14,
    },
    listaCat: { maxHeight: 170, borderWidth: 1, borderColor: c.border, borderRadius: 10, marginTop: 6, overflow: 'hidden' },
    itemCat: { paddingHorizontal: 12, paddingVertical: 9, borderBottomWidth: 1, borderBottomColor: c.border },
    itemCatTxt: { color: c.text, fontSize: 13 },
    acoes: { flexDirection: 'row', justifyContent: 'flex-end', gap: 8, marginTop: 16, flexWrap: 'wrap' },
  });
}
