// src/utils/importacaoExtrato.ts
export type TipoTransacaoImportada = 'receita' | 'despesa' | 'transferencia';

export type TransacaoImportada = {
  data: string; // YYYY-MM-DD
  descricao: string;
  valor: number; // pode vir negativo do parser
  tipo: TipoTransacaoImportada;
  // Cartão de crédito (faturas com titularidade): opcionais, ausentes nos demais formatos
  titularidade?: 'Titular' | 'Adicional' | null;
  titularNome?: string | null;
  cartaoTipo?: string | null; // ex.: "Físico", "Virtual recorrente"
  cartaoNumero?: string | null; // como vem na fatura, ex.: "****5612"
};

export type ResultadoImportacao = {
  formato: string;
  transacoes: TransacaoImportada[];
  estatisticas: {
    total: number;
    receitas: number;
    despesas: number;
    filtradas: number;
    duplicadasRemovidas: number;
  };
};

export type SugestaoCategoria = {
  grupo: string;
  subgrupo: string;
  confianca: 'alta' | 'media' | 'baixa';
  fonte: 'historico_exato' | 'historico_similar' | 'regra_generica' | 'heuristica' | 'fallback';
};

type ParserDef = {
  nome: string;
  detectar: (texto: string) => boolean;
  parse: (texto: string) => TransacaoImportada[];
};

export function normalizarTexto(texto: string) {
  if (!texto) return '';
  return String(texto)
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^\w\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export const FiltroLinhas = {
  PALAVRAS_IGNORADAS: [
    'saldo anterior',
    'saldo do dia',
    'saldo disponivel',
    'saldo disponível',
    'saldo em',
    'novo saldo',
    'saldo atual',
    'saldo final',
    'saldo bloqueado',
    'saldo devedor',
    'saldo credor',
    'saldo negativo',
    'saldo positivo',

    'total da fatura',
    'fatura fechada',
    'fatura aberta',
    'total fatura',
    'fatura atual',
    'fatura anterior',
    'limite disponivel',
    'limite total',
    'limite utilizado',
    'limite de credito',
    'limite de crédito',

    'total de entradas',
    'total de saidas',
    'total de saídas',
    'total creditos',
    'total débitos',
    'total créditos',
    'total débitos',
    'subtotal',
    'total geral',
    'total:',
    'total ',
    'total dos',
    'soma dos',
    'somatório',
    'acumulado',

    'data lancamento',
    'data',
    'historico',
    'histórico',
    'valor',
    'documento',
    'descricao',
    'descrição',
    'lançamento',
    'movimentação',
    'movimentacao',
    'tipo',
    'categoria',
    'origem',
    'destino',
    'natureza',

    'itau unibanco',
    'banco itau',
    'itaú',
    'nubank',
    'banco inter',
    'banco do brasil',
    'bradesco',
    'santander',
    'caixa economica',
    'caixa econômica',
    'original',
    'c6 bank',
    'next',
    'neon',
    'picpay',
    'mercado pago',
    'pagseguro',
    'stone',
    'sumup',

    'ag:',
    'cc:',
    'c/c',
    'conta:',
    'agencia:',
    'agência:',
    'conta corrente',
    'conta poupança',
    'conta salario',
    'conta salário',
    'agencia',
    'agência',
    'conta debito',
    'conta crédito',
    'conta-corrente',
    'nº conta',

    'extrato de',
    'periodo',
    'período',
    'competencia',
    'competência',
    'data inicial',
    'data final',
    'de:',
    'até:',
    'ate:',
    'referente a',
    'referente ao',
    'emissão',
    'emissao',

    'continua...',
    ' verso',
    'pagina',
    'página',
    'data mov.',
    'hora',
    'impresso em',
    'emitido em',
    'via internet',
    'via app',
    'internet banking',
    'mobile banking',
    'auto atendimento',
    'caixa eletronico',
    'caixa eletrônico',
    'comprovante',
    'autenticação',
    'autenticacao',
    'protocolo',
  ],

  PADROES_IGNORADOS: [
    /^\d{2}\/\d{2}(\/\d{4})?\s+SALDO\s+(ANTERIOR|DIA|DISPON[IÍ]VEL|ATUAL|FINAL|BLOQUEADO)/i,
    /^\d{2}\/\d{2}(\/\d{4})?\s+SDO\s+/i,
    /^\d{2}\/\d{2}(\/\d{4})?\s+SD\s+/i,
    /^SALDO\s+(ANTERIOR|DIA|DISPON[IÍ]VEL|ATUAL|FINAL|BLOQUEADO)/i,
    /^(TOTAL|SUBTOTAL|SOMA|TOTAL\s+DE|SOMA\s+DOS)\s*[:\-]/i,
    /FATURA\s+(FECHADA|ABERTA|ATUAL|ANTERIOR)/i,
    /^\s*(R\$)?\s*[\d.,]+\s*$/,
    /^.{0,4}$/,
    /^\d{2}\/\d{2}(\/\d{4})?\s*$/,
    /\b\d{2}:\d{2}(:\d{2})?\b/,
    /\b\d{2}h\d{2}\b/i,
    /^\d{40,}$/,
    /(www\.|@|\.com|\.br|http)/i,
    /^R\$\s*[\d.,]+\s*$/,
    /^(DOC|TED|PIX|BOLETO)\s*$/i,
  ] as RegExp[],

  deveIgnorar(linha: string) {
    if (!linha || typeof linha !== 'string') return true;

    const trimmed = linha.trim();
    if (!trimmed) return true;

    const normalizada = trimmed.toLowerCase();

    for (let i = 0; i < this.PALAVRAS_IGNORADAS.length; i++) {
      if (normalizada.includes(this.PALAVRAS_IGNORADAS[i])) return true;
    }

    for (let i = 0; i < this.PADROES_IGNORADOS.length; i++) {
      if (this.PADROES_IGNORADOS[i].test(trimmed)) return true;
    }

    return false;
  },

  filtrar(linhas: string[]) {
    if (!Array.isArray(linhas)) return [];

    const resultado: string[] = [];
    for (let i = 0; i < linhas.length; i++) {
      const linha = linhas[i];
      if (!this.deveIgnorar(linha)) resultado.push(linha);
    }

    return resultado;
  },

  filtrarTexto(texto: string) {
    if (!texto) return '';
    const linhas = texto.split('\n');
    return this.filtrar(linhas).join('\n');
  },
};

const MESES_PT_BR: Record<string, string> = {
  jan: '01', fev: '02', mar: '03', abr: '04',
  mai: '05', jun: '06', jul: '07', ago: '08',
  set: '09', out: '10', nov: '11', dez: '12',
};

/** "18 fev." ou "18 fev" → "2025-02-18" (infere o ano pelo contexto recente) */
export function parseDatePtBrAbrev(str: string): string | null {
  const m = /^(\d{1,2})\s+(jan|fev|mar|abr|mai|jun|jul|ago|set|out|nov|dez)\.?$/i.exec(str.trim());
  if (!m) return null;
  const dia = m[1].padStart(2, '0');
  const mesStr = m[2].toLowerCase();
  const mesNum = parseInt(MESES_PT_BR[mesStr], 10);
  const hoje = new Date();
  // se o mês for maior que o atual → assume ano anterior (ex: dez. quando estamos em maio)
  const ano = mesNum > hoje.getMonth() + 1 ? hoje.getFullYear() - 1 : hoje.getFullYear();
  return `${ano}-${MESES_PT_BR[mesStr]}-${dia}`;
}

function converterData(dataStr: string) {
  if (!dataStr) return new Date().toISOString().split('T')[0];

  const str = String(dataStr).trim();

  // "DD mês." — formato PT-BR de extratos de cartão
  const ptBr = parseDatePtBrAbrev(str);
  if (ptBr) return ptBr;

  if (/^\d{2}\/\d{2}\/\d{4}$/.test(str)) {
    const [dia, mes, ano] = str.split('/');
    return `${ano}-${mes.padStart(2, '0')}-${dia.padStart(2, '0')}`;
  }

  if (/^\d{2}\/\d{2}$/.test(str)) {
    const [dia, mes] = str.split('/');
    const ano = new Date().getFullYear();
    return `${ano}-${mes.padStart(2, '0')}-${dia.padStart(2, '0')}`;
  }

  if (/^\d{4}-\d{2}-\d{2}$/.test(str)) {
    return str;
  }

  if (/^\d{2}-\d{2}-\d{4}$/.test(str)) {
    const [mes, dia, ano] = str.split('-');
    return `${ano}-${mes}-${dia}`;
  }

  const data = new Date(str);
  if (!Number.isNaN(data.getTime())) return data.toISOString().split('T')[0];

  return new Date().toISOString().split('T')[0];
}

function parseItau(texto: string): TransacaoImportada[] {
  const transacoes: TransacaoImportada[] = [];
  const linhas = FiltroLinhas.filtrar(texto.split('\n'));

  for (const linha of linhas) {
    const limpa = linha.replace(/\t/g, ' ').replace(/\s+/g, ' ').trim();
    const partes = limpa.split(' ');

    if (partes.length < 3) continue;

    const data = partes[0];
    if (!/^\d{2}\/\d{2}\/\d{4}$/.test(data)) continue;

    const valorStr = partes[partes.length - 1];
    if (!/^-?[\d.,]+$/.test(valorStr)) continue;

    const descricao = partes.slice(1, -1).join(' ').trim();
    if (!descricao) continue;

    if (/SALDO\s+(ANTERIOR|DIA|ATUAL|FINAL|DISPON[IÍ]VEL)|\bSDO\b|\bTOTAL\b/i.test(descricao)) {
      continue;
    }

    const valor = parseFloat(valorStr.replace(/\./g, '').replace(',', '.'));
    if (Number.isNaN(valor) || valor === 0) continue;

    transacoes.push({
      data: converterData(data),
      descricao,
      valor,
      tipo: valor < 0 ? 'despesa' : 'receita',
    });
  }

  return transacoes;
}

function parseNubank(texto: string): TransacaoImportada[] {
  const transacoes: TransacaoImportada[] = [];
  const linhas = texto.split('\n');

  for (const linhaOriginal of linhas) {
    const linha = linhaOriginal.trim();
    if (!linha) continue;

    const partes = linha.split(',');
    if (partes.length < 3) continue;

    const data = (partes[0] || '').replace(/"/g, '').trim();
    const descricao = (partes[1] || '').replace(/"/g, '').trim();
    const valorStr = (partes[2] || '').replace(/"/g, '').trim();

    if (/^data$/i.test(data) || /^descri[cç][aã]o$/i.test(descricao)) continue;
    if (FiltroLinhas.deveIgnorar(descricao)) continue;

    const valor = parseFloat(String(valorStr).replace(/\./g, '').replace(',', '.'));
    if (Number.isNaN(valor) || !descricao) continue;

    transacoes.push({
      data: converterData(data),
      descricao,
      valor,
      tipo: valor < 0 ? 'despesa' : 'receita',
    });
  }

  return transacoes;
}

function parseOFX(texto: string): TransacaoImportada[] {
  const transacoes: TransacaoImportada[] = [];
  const regexTransacao = /<STMTTRN>([\s\S]*?)<\/STMTTRN>/gi;
  let match: RegExpExecArray | null;

  while ((match = regexTransacao.exec(texto)) !== null) {
    const bloco = match[1];

    const dataMatch = bloco.match(/<DTPOSTED>(\d{8})/i);
    const valorMatch = bloco.match(/<TRNAMT>([-\d.]+)/i);
    const descMatch = bloco.match(/<MEMO>([^<]+)/i);

    if (!dataMatch || !valorMatch) continue;

    const data = dataMatch[1];
    const valor = parseFloat(valorMatch[1]);
    const descricao = descMatch ? descMatch[1].trim() : 'Sem descrição';

    if (FiltroLinhas.deveIgnorar(descricao)) continue;
    if (Number.isNaN(valor) || valor === 0) continue;

    transacoes.push({
      data: `${data.substring(0, 4)}-${data.substring(4, 6)}-${data.substring(6, 8)}`,
      descricao,
      valor,
      tipo: valor < 0 ? 'despesa' : 'receita',
    });
  }

  return transacoes;
}

function parseCSV(texto: string): TransacaoImportada[] {
  const transacoes: TransacaoImportada[] = [];
  const linhas = texto.split('\n');

  for (let i = 0; i < linhas.length; i++) {
    const linha = linhas[i].trim();
    if (!linha) continue;

    const delimitador = linha.includes(';') && !linha.includes(',') ? ';' : ',';
    const partes = linha.split(delimitador);
    if (partes.length < 3) continue;

    const data = (partes[0] || '').replace(/"/g, '').trim();
    const descricao = (partes[1] || '').replace(/"/g, '').trim();
    const valor = parseFloat(
      String(partes[2] || '')
        .replace(/"/g, '')
        .replace(/[^\d,.-]/g, '')
        .replace(/\./g, '')
        .replace(',', '.')
    );

    if (/^data$/i.test(data) || /^descri[cç][aã]o$/i.test(descricao)) continue;
    if (FiltroLinhas.deveIgnorar(descricao)) continue;
    if (Number.isNaN(valor) || !descricao) continue;

    transacoes.push({
      data: converterData(data),
      descricao,
      valor,
      tipo: valor < 0 ? 'despesa' : 'receita',
    });
  }

  return transacoes;
}

/** Parser para extratos de cartão com datas "DD mês." em PT-BR (Nubank, Itaú, C6, etc.) */
function parseCartaoPtBr(texto: string): TransacaoImportada[] {
  const transacoes: TransacaoImportada[] = [];
  const linhas = texto.split('\n');

  for (const linhaOriginal of linhas) {
    const linha = linhaOriginal.trim();
    if (!linha) continue;

    let dataISO: string | null = null;
    let descricao = '';
    let valorStr = '';

    // ── TSV: "DD mês.\tdescrição\tvalor" ────────────────────────────────────
    if (linha.includes('\t')) {
      const partes = linha.split('\t').map((p) => p.trim()).filter(Boolean);
      if (partes.length >= 3) {
        dataISO = parseDatePtBrAbrev(partes[0]);
        if (!dataISO) continue;
        valorStr = partes[partes.length - 1];
        descricao = partes.slice(1, -1).join(' ').trim();
      }
    }

    // ── Espaços: "DD mês.  descrição  valor" ────────────────────────────────
    if (!dataISO) {
      const m = /^(\d{1,2}\s+(?:jan|fev|mar|abr|mai|jun|jul|ago|set|out|nov|dez)\.?)\s{2,}(.+?)\s{2,}([\d.,]+)\s*$/i.exec(linha);
      if (m) {
        dataISO = parseDatePtBrAbrev(m[1]);
        if (!dataISO) continue;
        descricao = m[2].trim();
        valorStr = m[3];
      }
    }

    // ── Fallback: "DD mês. descrição valor" (1 espaço) ─────────────────────
    if (!dataISO) {
      const m = /^(\d{1,2}\s+(?:jan|fev|mar|abr|mai|jun|jul|ago|set|out|nov|dez)\.?)\s+(.+?)\s+([\d.,]+)\s*$/i.exec(linha);
      if (m) {
        dataISO = parseDatePtBrAbrev(m[1]);
        if (!dataISO) continue;
        descricao = m[2].trim();
        valorStr = m[3];
      }
    }

    if (!dataISO || !descricao || !valorStr) continue;

    const valor = parseFloat(valorStr.replace(/\./g, '').replace(',', '.'));
    if (Number.isNaN(valor) || valor === 0) continue;
    if (FiltroLinhas.deveIgnorar(descricao)) continue;

    transacoes.push({
      data: dataISO,
      descricao,
      valor: Math.abs(valor),
      tipo: 'despesa', // cartão: por padrão despesa; PreviewImportacao corrige conforme sinal
    });
  }

  return transacoes;
}

/**
 * Fatura de cartão com colunas de titularidade (planilha colada do Excel ou CSV):
 * Data | Lançamento | Parcelamento | Valor | Titularidade | Nome | Tipo do cartão | Número do cartão
 * Valor positivo = compra (despesa); negativo = crédito/pagamento.
 */
const RE_TITULARIDADE = /^(titular|adicional)$/i;

/** True se o texto é uma fatura com a coluna Titularidade (formato estruturado). */
export function ehFaturaComTitularidade(texto: string): boolean {
  return /(^|[\t;])\s*(Titular|Adicional)\s*([\t;]|$)/im.test(texto || '');
}

/**
 * O Excel envolve em aspas as células com quebra de linha (ex.: "USD 11,86⏎(cotação R$ 5,33)"),
 * o que parte um lançamento em duas linhas. Junta de volta, no máximo 3 linhas por célula
 * (para uma aspa solta nunca engolir o restante do texto).
 */
export function juntarCelulasMultilinha(texto: string): string {
  const aspas = (s: string) => (s.match(/"/g) || []).length;
  const linhas = String(texto || '').split('\n');
  const out: string[] = [];

  for (let i = 0; i < linhas.length; i++) {
    const atual = linhas[i].replace(/\r$/, '');
    if (aspas(atual) % 2 === 0) {
      out.push(atual);
      continue;
    }
    let junto = atual;
    let fim = -1;
    for (let j = i + 1; j < linhas.length && j <= i + 3; j++) {
      junto += ' ' + linhas[j].replace(/\r$/, '');
      if (aspas(junto) % 2 === 0) {
        fim = j;
        break;
      }
    }
    if (fim >= 0) {
      out.push(junto);
      i = fim;
    } else {
      out.push(atual); // não fechou: deixa como está
    }
  }

  return out.join('\n');
}

function parseCartaoTitularidade(texto: string): TransacaoImportada[] {
  const transacoes: TransacaoImportada[] = [];

  for (const linhaOriginal of texto.split('\n')) {
    const linha = linhaOriginal.replace(/\r$/, '');
    if (!linha.trim()) continue;

    const delim = linha.includes('\t') ? '\t' : ';';
    const col = linha.split(delim).map((p) => p.replace(/"/g, '').trim());

    // Colar do Excel pode trazer colunas vazias antes da data (tab inicial): descarta-as
    while (col.length > 0 && col[0] === '') col.shift();

    const idxT = col.findIndex((c) => RE_TITULARIDADE.test(c));
    if (idxT < 3) continue;

    const dataStr = col[0];
    if (!/^\d{2}\/\d{2}\/\d{4}$/.test(dataStr)) continue;

    const descBase = col[1];
    if (!descBase) continue;

    // Valor: última coluna antes de "Titularidade" que parece número (aceita "R$ 111,50" ou "R$" | "111,50")
    let valor: number | null = null;
    for (let i = idxT - 1; i >= 2; i--) {
      const limpo = col[i].replace(/R\$/gi, '').replace(/\s/g, '');
      if (/^-?(\d{1,3}(\.\d{3})*|\d+),\d{1,2}$/.test(limpo)) {
        valor = parseFloat(limpo.replace(/\./g, '').replace(',', '.'));
        break;
      }
    }
    if (valor === null || Number.isNaN(valor) || valor === 0) continue;

    // Parcelamento fica na descrição, como nas importações anteriores ("... Parcela 1 de 3")
    const parcela = col.slice(2, idxT).find((c) => /parcela\s+\d+\s+de\s+\d+/i.test(c));
    const descricao = [descBase, parcela].filter(Boolean).join(' ').replace(/\s+/g, ' ').trim();

    transacoes.push({
      data: converterData(dataStr),
      descricao,
      valor,
      tipo: valor < 0 ? 'receita' : 'despesa',
      titularidade: /^adicional$/i.test(col[idxT]) ? 'Adicional' : 'Titular',
      titularNome: col[idxT + 1] || null,
      cartaoTipo: col[idxT + 2] || null,
      cartaoNumero: col[idxT + 3] || null,
    });
  }

  return transacoes;
}

function parseGenerico(texto: string): TransacaoImportada[] {
  const transacoes: TransacaoImportada[] = [];
  const linhas = FiltroLinhas.filtrar(texto.split('\n'));

  for (const linhaOriginal of linhas) {
    const linha = linhaOriginal.replace(/\t/g, ' ').replace(/\s+/g, ' ').trim();
    if (!linha) continue;

    const dataMatch = linha.match(/(\d{2}\/\d{2}\/\d{4})/) || linha.match(/(\d{2}\/\d{2})/);
    if (!dataMatch) continue;

    const dataStr = dataMatch[1];

    let valorMatch = linha.match(/(-?\d{1,3}(?:\.\d{3})*,\d{2})\s*$/);
    if (!valorMatch) valorMatch = linha.match(/(-?\d+[.,]\d{2})\s*$/);
    if (!valorMatch) continue;

    const valorBr = valorMatch[1];
    const valor = parseFloat(valorBr.replace(/\./g, '').replace(',', '.'));
    if (Number.isNaN(valor) || valor === 0) continue;

    let descricao = linha
      .replace(dataStr, '')
      .replace(valorBr, '')
      .replace(/\s+/g, ' ')
      .trim();

    descricao = descricao.replace(/^[\-–—:]+|[\-–—:]+$/g, '').trim();

    if (!descricao || descricao.length < 2) continue;
    if (FiltroLinhas.deveIgnorar(descricao)) continue;
    if (/SALDO\s+(ANTERIOR|DIA|ATUAL|FINAL|DISPON[IÍ]VEL)/i.test(descricao)) continue;

    transacoes.push({
      data: converterData(dataStr),
      descricao,
      valor,
      tipo: valor < 0 ? 'despesa' : 'receita',
    });
  }

  return transacoes;
}

const PARSERS: Record<string, ParserDef> = {
  ofx: {
    nome: 'OFX',
    detectar: (texto) => /<OFX>|<BANKMSGSRSV1>|<STMTTRN>/i.test(texto),
    parse: parseOFX,
  },
  // Antes dos demais: as linhas têm "Titular"/"Adicional" entre colunas e confundiriam o parser do Itaú
  cartaoTitularidade: {
    nome: 'Cartão com titularidade',
    detectar: ehFaturaComTitularidade,
    parse: parseCartaoTitularidade,
  },
  nubank: {
    nome: 'Nubank CSV',
    detectar: (texto) =>
      /descri[cç][aã]o/i.test(texto) &&
      /data/i.test(texto) &&
      /valor/i.test(texto) &&
      /,/.test(texto),
    parse: parseNubank,
  },
  itau: {
    nome: 'Itaú',
    detectar: (texto) =>
      texto.includes('ITAÚ') ||
      texto.includes('AGÊNCIA') ||
      texto.includes('CONTA CORRENTE') ||
      texto.includes('SALDO TOTAL DISPONÍVEL') ||
      /^\d{2}\/\d{2}\/\d{4}/m.test(texto),
    parse: parseItau,
  },
  csv: {
    nome: 'CSV',
    detectar: (texto) => /,|;/.test(texto) && /\d{2}[\/-]\d{2}/.test(texto),
    parse: parseCSV,
  },
  cartaoPtBr: {
    nome: 'Cartão PT-BR',
    detectar: (texto) =>
      /\d{1,2}\s+(jan|fev|mar|abr|mai|jun|jul|ago|set|out|nov|dez)\.?/i.test(texto),
    parse: parseCartaoPtBr,
  },
  generico: {
    nome: 'Genérico',
    detectar: () => true,
    parse: parseGenerico,
  },
};

function detectarFormato(texto: string) {
  for (const [key, parser] of Object.entries(PARSERS)) {
    if (parser.detectar(texto)) return { formato: key, nome: parser.nome };
  }
  return null;
}

function removerDuplicatas(transacoes: TransacaoImportada[]) {
  const contagem = new Map<string, number>();

  return transacoes.filter((t) => {
    const base = `${t.data}|${Math.abs(Number(t.valor || 0)).toFixed(2)}|${normalizarTexto(t.descricao || '')}`;
    const n = (contagem.get(base) || 0) + 1;
    contagem.set(base, n);
    // inclui ocorrência na chave para permitir transações idênticas legítimas
    // (ex: duas corridas de mesmo valor no mesmo dia)
    return true;
  });
}

export function importarExtratoTexto(textoBruto: string): ResultadoImportacao {
  if (!textoBruto || !String(textoBruto).trim()) {
    throw new Error('Extrato vazio.');
  }

  const linhasOriginais = textoBruto.split('\n').length;

  // Fatura estruturada (coluna Titularidade): cada linha de lançamento é identificada pela
  // própria estrutura, então NÃO passa pelo filtro de palavras-chave. Esse filtro descartava
  // compras legítimas cujo nome contém "bradesco", ".com", "next", "stone" etc.
  const estruturado = PARSERS.cartaoTitularidade.detectar(textoBruto);
  const textoFiltrado = estruturado
    ? juntarCelulasMultilinha(textoBruto)
    : FiltroLinhas.filtrarTexto(textoBruto);
  const linhasFiltradas = textoFiltrado ? textoFiltrado.split('\n').length : 0;

  const formatoDetectado = estruturado
    ? { formato: 'cartaoTitularidade', nome: PARSERS.cartaoTitularidade.nome }
    : detectarFormato(textoFiltrado || textoBruto);
  if (!formatoDetectado) {
    throw new Error('Formato não reconhecido.');
  }

  let transacoes = PARSERS[formatoDetectado.formato].parse(textoFiltrado || textoBruto);

  if (!Array.isArray(transacoes) || transacoes.length === 0) {
    throw new Error('Nenhuma transação encontrada no extrato.');
  }

  const antes = transacoes.length;
  transacoes = removerDuplicatas(transacoes);
  const removidas = antes - transacoes.length;

  return {
    formato: formatoDetectado.nome,
    transacoes,
    estatisticas: {
      total: transacoes.length,
      receitas: transacoes.filter((t) => Number(t.valor) > 0).length,
      despesas: transacoes.filter((t) => Number(t.valor) < 0).length,
      filtradas: Math.max(0, linhasOriginais - linhasFiltradas),
      duplicadasRemovidas: removidas,
    },
  };
}

function categorizarPorHeuristica(descricao: string): SugestaoCategoria {
  const lower = normalizarTexto(descricao);

  if (lower.includes('pix') && (lower.includes('receb') || lower.includes('credito'))) {
    return { grupo: 'Receitas', subgrupo: 'Outras Receitas', confianca: 'baixa', fonte: 'heuristica' };
  }

  if (lower.includes('pix') && (lower.includes('envi') || lower.includes('debito'))) {
    return { grupo: 'Financeiro', subgrupo: 'Transferência entre Contas', confianca: 'baixa', fonte: 'heuristica' };
  }

  if (lower.includes('cartao') || lower.includes('cartão')) {
    return { grupo: 'Financeiro', subgrupo: 'Pagamento Fatura', confianca: 'baixa', fonte: 'heuristica' };
  }

  return { grupo: 'Outros', subgrupo: 'Não categorizado', confianca: 'baixa', fonte: 'fallback' };
}

// Termos de meio de pagamento que aparecem em qualquer PIX/TED e não identificam a contraparte
const TERMOS_GENERICOS_PAGAMENTO = new Set([
  'pix', 'ted', 'doc', 'tef', 'transf', 'transferencia', 'trans',
  'enviado', 'enviada', 'env', 'recebido', 'recebida', 'rec', 'receb',
  'pelo', 'pela', 'via', 'para', 'p', 'qr', 'qrs', 'qrcode', 'code', 'chave',
  'pag', 'pagto', 'pgto', 'pagamento', 'pagamentos', 'transacao', 'ltda', 'eireli', 'agendado', 'agendamento',
  'cred', 'credito', 'deb', 'debito', 'saida', 'entrada',
  'cpf', 'cnpj', 'ag', 'agencia', 'cc', 'conta', 'banco',
]);

/**
 * Retorna só as palavras que identificam a contraparte do lançamento
 * (nome do recebedor/pagador, estabelecimento), descartando termos genéricos
 * de pagamento e pedaços de CPF/CNPJ/conta/data.
 */
export function extrairTermosIdentificadores(descricao: string): string[] {
  return normalizarTexto(descricao)
    // Itaú cola a data no nome truncado ("PIX TRANSF ALEXAND20/09"): separa letra de número
    .replace(/([a-z])(\d)/g, '$1 $2')
    .replace(/(\d)([a-z])/g, '$1 $2')
    .split(' ')
    // mantém iniciais soltas: diferenciam "Katia A" de "Katia B"
    .filter((w) => w.length >= 1)
    .filter((w) => !TERMOS_GENERICOS_PAGAMENTO.has(w))
    // números são data, CPF/CNPJ, agência ou conta — nunca identificam a contraparte
    .filter((w) => !/^\d+$/.test(w));
}

export function ehPix(descricao: string): boolean {
  return /\bpix\b/.test(normalizarTexto(descricao));
}

/** Similaridade (Jaccard) entre os termos identificadores de duas descrições. */
export function similaridadeDescricao(termosA: string[], termosB: string[]): number {
  const a = new Set(termosA);
  const b = new Set(termosB);
  if (a.size === 0 || b.size === 0) return 0;
  let intersecao = 0;
  a.forEach((w) => { if (b.has(w)) intersecao++; });
  return intersecao / (a.size + b.size - intersecao);
}

export function categorizarPorRegras(descricao: string): SugestaoCategoria {
  const normalizada = normalizarTexto(descricao);

  const palavrasChave: Record<string, { grupo: string; subgrupo: string }> = {
    'mercado|supermercado|carrefour|walmart|pao de acucar|extra|assai|atacadao': {
      grupo: 'Alimentação',
      subgrupo: 'Mercado',
    },
    'feira|hortifruti|horti fruti|sacolao|acougue': {
      grupo: 'Alimentação',
      subgrupo: 'Açougue/Hortifruti',
    },
    'restaurante|almoco|jantar|madero|outback|burger|mcdonalds|subway': {
      grupo: 'Alimentação',
      subgrupo: 'Restaurantes',
    },
    'ifood|rappi|uber eats|delivery': {
      grupo: 'Alimentação',
      subgrupo: 'Delivery',
    },
    'cafe|cafeteria|lanchonete|lanche|padaria|panificadora': {
      grupo: 'Alimentação',
      subgrupo: 'Café/Lanches',
    },

    'uber|99|taxi|cabify': {
      grupo: 'Transporte',
      subgrupo: 'Aplicativos (Uber/99)',
    },
    'posto|shell|ipiranga|petrobras|combustivel|gasolina|etanol|diesel': {
      grupo: 'Transporte',
      subgrupo: 'Combustível',
    },
    'metro|onibus|bilhete unico|recarga transporte': {
      grupo: 'Transporte',
      subgrupo: 'Transporte Público',
    },
    'estacionamento|estapar|zona azul': {
      grupo: 'Transporte',
      subgrupo: 'Estacionamento',
    },
    'pedagio|sem parar': {
      grupo: 'Transporte',
      subgrupo: 'Pedágio',
    },

    'farmacia|droga|drogaria|drogasil|raia|drogaraia|pague menos': {
      grupo: 'Saúde',
      subgrupo: 'Medicamentos',
    },
    'unimed|amil|bradesco saude|sulamerica|plano de saude': {
      grupo: 'Saúde',
      subgrupo: 'Plano de Saúde',
    },
    'consulta|medico|dentista|odonto|clinica|laboratorio|exame': {
      grupo: 'Saúde',
      subgrupo: 'Consultas',
    },
    'academia|smart fit|bio ritmo': {
      grupo: 'Saúde',
      subgrupo: 'Academia',
    },

    'escola|matricula|mensalidade escola': {
      grupo: 'Educação',
      subgrupo: 'Mensalidade',
    },
    'curso|udemy|alura': {
      grupo: 'Educação',
      subgrupo: 'Cursos',
    },
    'ingles|wizard|ccaa|cultura inglesa': {
      grupo: 'Educação',
      subgrupo: 'Idiomas',
    },
    'livro|material escolar|papelaria': {
      grupo: 'Educação',
      subgrupo: 'Livros/Materiais',
    },

    netflix: {
      grupo: 'Assinaturas',
      subgrupo: 'Netflix',
    },
    spotify: {
      grupo: 'Assinaturas',
      subgrupo: 'Spotify',
    },
    'youtube premium': {
      grupo: 'Assinaturas',
      subgrupo: 'YouTube Premium',
    },
    'amazon prime|prime video': {
      grupo: 'Assinaturas',
      subgrupo: 'Amazon Prime',
    },
    'disney|max|hbo': {
      grupo: 'Assinaturas',
      subgrupo: 'Disney+/Max/Outros',
    },
    'apple|icloud|google one|microsoft 365': {
      grupo: 'Assinaturas',
      subgrupo: 'Apps/Softwares',
    },

    'salario|pagamento folha|folha|remuneracao': {
      grupo: 'Receitas',
      subgrupo: 'Salário',
    },
    'decimo terceiro': {
      grupo: 'Receitas',
      subgrupo: 'Décimo Terceiro',
    },
    ferias: {
      grupo: 'Receitas',
      subgrupo: 'Férias',
    },
    'plr|ppr': {
      grupo: 'Receitas',
      subgrupo: 'PPR/PLR',
    },
    reembolso: {
      grupo: 'Receitas',
      subgrupo: 'Reembolso Empresa',
    },
    'restituicao|irpf|nf paulista': {
      grupo: 'Receitas',
      subgrupo: 'Restituição IR',
    },
    'freelance|extra': {
      grupo: 'Receitas',
      subgrupo: 'Freelance/Extras',
    },

    condominio: {
      grupo: 'Moradia',
      subgrupo: 'Condomínio',
    },
    'enel|energia|cpfl|eletropaulo|luz': {
      grupo: 'Moradia',
      subgrupo: 'Energia Elétrica',
    },
    'sabesp|agua': {
      grupo: 'Moradia',
      subgrupo: 'Água/Esgoto',
    },
    'gas|comgas': {
      grupo: 'Moradia',
      subgrupo: 'Gás',
    },
    'vivo|claro|tim|internet fibra|fibra': {
      grupo: 'Moradia',
      subgrupo: 'Internet',
    },
    iptu: {
      grupo: 'Moradia',
      subgrupo: 'IPTU',
    },
    'aluguel|financiamento imobiliario': {
      grupo: 'Moradia',
      subgrupo: 'Aluguel/Financiamento',
    },

    'pet shop|petshop|cobasi|petz': {
      grupo: 'Pets',
      subgrupo: 'Ração',
    },
    'veterinario|vet': {
      grupo: 'Pets',
      subgrupo: 'Veterinário',
    },

    'cinema|show|teatro': {
      grupo: 'Lazer',
      subgrupo: 'Cinema/Shows',
    },
    'viagem|hotel|airbnb': {
      grupo: 'Lazer',
      subgrupo: 'Viagens',
    },

    'tarifa|taxa banc': {
      grupo: 'Impostos/Taxas',
      subgrupo: 'Taxas Bancárias',
    },
    anuidade: {
      grupo: 'Impostos/Taxas',
      subgrupo: 'Taxas Cartão',
    },
    iof: {
      grupo: 'Financeiro',
      subgrupo: 'IOF',
    },
    'juros|multa atraso': {
      grupo: 'Financeiro',
      subgrupo: 'Juros/Multas',
    },
    'transferencia|ted|doc': {
      grupo: 'Financeiro',
      subgrupo: 'Transferência entre Contas',
    },
    'fatura cartao': {
      grupo: 'Financeiro',
      subgrupo: 'Pagamento Fatura',
    },

    'fii|fundo imobiliario': {
      grupo: 'Investimentos',
      subgrupo: 'Fundos Imobiliários (FIIs)',
    },
    'dividendo|provento': {
      grupo: 'Investimentos',
      subgrupo: 'Proventos/Dividendos',
    },
    'corretora|xp investimentos|rico|clear': {
      grupo: 'Investimentos',
      subgrupo: 'Aporte',
    },
    'resgate aplicacao': {
      grupo: 'Investimentos',
      subgrupo: 'Resgate',
    },
  };

  // PIX: a descrição inteira é dominada por termos genéricos ("transferencia enviada pelo pix")
  // e por nomes de pessoas/CPF, então as regras só olham a contraparte e por palavra inteira
  // (evita "Luzia" → luz, "Timóteo" → tim).
  if (ehPix(descricao)) {
    const contraparte = extrairTermosIdentificadores(descricao).join(' ');
    if (!contraparte) return categorizarPorHeuristica(descricao);

    for (const [padrao, categoria] of Object.entries(palavrasChave)) {
      if (new RegExp(`(?:^|\\s)(?:${padrao})(?=\\s|$)`, 'i').test(contraparte)) {
        return { ...categoria, confianca: 'media', fonte: 'regra_generica' };
      }
    }
    // Contraparte não bateu em nenhuma regra: deixa sem categoria para o usuário decidir
    return { grupo: 'Outros', subgrupo: 'Não categorizado', confianca: 'baixa', fonte: 'fallback' };
  }

  for (const [padrao, categoria] of Object.entries(palavrasChave)) {
    if (new RegExp(padrao, 'i').test(normalizada)) {
      return { ...categoria, confianca: 'media', fonte: 'regra_generica' };
    }
  }

  return categorizarPorHeuristica(descricao);
}