// Consulta à tabela FIPE pela API pública da Parallelum (gratuita, sem chave,
// 500 consultas por dia). A tabela muda uma vez por mês, então cada carro do
// estoque guarda os códigos de marca/modelo/ano e o último valor consultado.

const BASE = 'https://parallelum.com.br/fipe/api/v1';

/** Tipo da tabela FIPE: 'carros' (padrão), 'motos' ou 'caminhoes'. */
const tipoValido = (tipo) => (['motos', 'caminhoes'].includes(tipo) ? tipo : 'carros');

const cacheListas = new Map();

async function pegar(caminho, tipo) {
  const resposta = await fetch(`${BASE}/${tipoValido(tipo)}${caminho}`);
  if (resposta.status === 429) throw new Error('Limite diário da FIPE atingido. Tente amanhã.');
  if (!resposta.ok) throw new Error(`A consulta à FIPE falhou (${resposta.status}).`);
  return resposta.json();
}

async function lista(caminho, tipo) {
  const chave = `${tipoValido(tipo)}${caminho}`;
  if (!cacheListas.has(chave)) {
    cacheListas.set(
      chave,
      pegar(caminho, tipo).catch((erro) => {
        cacheListas.delete(chave);
        throw erro;
      }),
    );
  }
  return cacheListas.get(chave);
}

export const listarMarcas = (tipo) => lista('/marcas', tipo);

export const listarModelos = async (marca, tipo) => (await lista(`/marcas/${marca}/modelos`, tipo)).modelos;

/** Anos/combustíveis que existem na marca ("2024-5" = 2024 flex). */
export const listarAnosDaMarca = async (marca, tipo) => (await lista(`/marcas/${marca}/modelos`, tipo)).anos || [];

const TIPO_V2 = { carros: 'cars', motos: 'motorcycles', caminhoes: 'trucks' };

/** Códigos dos modelos da marca vendidos num ano/combustível (API v2 da Parallelum). */
export async function codigosModelosDoAno(marca, anoCodigo, tipo) {
  const chave = `v2/${tipoValido(tipo)}/${marca}/${anoCodigo}`;
  if (!cacheListas.has(chave)) {
    const url = `https://fipe.parallelum.com.br/api/v2/${TIPO_V2[tipoValido(tipo)]}/brands/${marca}/years/${anoCodigo}/models`;
    cacheListas.set(
      chave,
      fetch(url)
        .then((r) => (r.ok ? r.json() : []))
        .then((lista) => (Array.isArray(lista) ? lista.map((m) => String(m.code)) : []))
        .catch(() => {
          cacheListas.delete(chave);
          return [];
        }),
    );
  }
  return cacheListas.get(chave);
}

export const listarAnos = (marca, modelo, tipo) => lista(`/marcas/${marca}/modelos/${modelo}/anos`, tipo);

/** "R$ 85.608,00" → 8560800 */
export const valorEmCentavos = (texto) => Number(String(texto || '').replace(/\D/g, '')) || null;

/** Anos/combustíveis de uma versão pelo código FIPE (API v2 da Parallelum). */
export async function listarAnosPorCodigo(codigoFipe, tipo) {
  const chave = `v2anos/${tipoValido(tipo)}/${codigoFipe}`;
  if (!cacheListas.has(chave)) {
    const url = `https://fipe.parallelum.com.br/api/v2/${TIPO_V2[tipoValido(tipo)]}/${codigoFipe}/years`;
    cacheListas.set(
      chave,
      fetch(url)
        .then((r) => {
          if (r.status === 429) throw new Error('Limite diário da FIPE atingido. Tente amanhã.');
          if (!r.ok) throw new Error(`A consulta à FIPE falhou (${r.status}).`);
          return r.json();
        })
        .then((lista) => (Array.isArray(lista) ? lista.map((a) => ({ codigo: a.code, nome: a.name })) : []))
        .catch((erro) => {
          cacheListas.delete(chave);
          throw erro;
        }),
    );
  }
  return cacheListas.get(chave);
}

/** Valor do mês pelo código FIPE (vínculo feito pela placa, sem códigos de marca/modelo). */
async function consultarValorPorCodigo(vinculo) {
  const url = `https://fipe.parallelum.com.br/api/v2/${TIPO_V2[tipoValido(vinculo.tipo)]}/${vinculo.codigo_fipe}/years/${vinculo.ano.codigo}`;
  const resposta = await fetch(url);
  if (resposta.status === 429) throw new Error('Limite diário da FIPE atingido. Tente amanhã.');
  if (!resposta.ok) throw new Error(`A consulta à FIPE falhou (${resposta.status}).`);
  const dados = await resposta.json();
  return {
    ...vinculo,
    marca: { ...(vinculo.marca || {}), nome: dados.brand || vinculo.marca?.nome },
    modelo: { ...(vinculo.modelo || {}), nome: dados.model || vinculo.modelo?.nome },
    valor_centavos: valorEmCentavos(dados.price),
    codigo_fipe: dados.codeFipe || vinculo.codigo_fipe,
    referencia: (dados.referenceMonth || '').trim(),
    consultado_em: new Date().toISOString(),
  };
}

/** Valor atual de um carro já vinculado. Devolve o objeto fipe pronto para salvar. */
export async function consultarValor(vinculo) {
  if (!vinculo?.marca?.codigo || !vinculo?.modelo?.codigo) {
    if (vinculo?.codigo_fipe && vinculo?.ano?.codigo) return consultarValorPorCodigo(vinculo);
    throw new Error('Este carro ainda não está vinculado à FIPE.');
  }
  const dados = await pegar(
    `/marcas/${vinculo.marca.codigo}/modelos/${vinculo.modelo.codigo}/anos/${vinculo.ano.codigo}`,
    vinculo.tipo,
  );
  return {
    ...vinculo,
    valor_centavos: valorEmCentavos(dados.Valor),
    codigo_fipe: dados.CodigoFipe,
    referencia: (dados.MesReferencia || '').trim(),
    consultado_em: new Date().toISOString(),
  };
}

const normalizar = (texto) =>
  String(texto || '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase();

const tokens = (texto) => normalizar(texto).split(/[^a-z0-9.]+/).filter((t) => t.length > 1);

/** Marca da FIPE que corresponde ao início do nome do estoque ("GM - CHEVROLET / ..."). */
export const sugerirMarca = (marcas, nomeVeiculo) => {
  const prefixo = normalizar(String(nomeVeiculo || '').split('/')[0]);
  const palavras = tokens(prefixo);
  return (
    marcas.find((m) => normalizar(m.nome) === prefixo.trim()) ||
    marcas.find((m) => palavras.some((p) => p.length > 2 && normalizar(m.nome).includes(p))) ||
    null
  );
};

/** Modelo com mais palavras em comum com o nome do estoque. */
export const sugerirModelo = (modelos, nomeVeiculo) => {
  const alvo = new Set(tokens(String(nomeVeiculo || '').split('/').slice(1).join(' ') || nomeVeiculo));
  let melhor = null;
  let pontos = 0;
  for (const modelo of modelos) {
    const t = tokens(modelo.nome);
    const comuns = t.filter((p) => alvo.has(p)).length;
    // Desempate: o nome com menos palavras sobrando é o mais exato.
    const nota = comuns * 10 - (t.length - comuns);
    if (comuns > 0 && (melhor == null || nota > pontos)) {
      melhor = modelo;
      pontos = nota;
    }
  }
  return melhor;
};

/** Ano/combustível da FIPE pelo ano do modelo ("2024/2025" → "2025 ..."). */
export const sugerirAno = (anos, anoModelo) => {
  const ano = String(anoModelo || '').split('/').pop().trim();
  return anos.find((a) => a.nome.startsWith(ano)) || null;
};

/** O valor guardado é de um mês anterior ao atual? */
export const fipeDesatualizada = (fipe) => {
  if (!fipe?.consultado_em) return true;
  const consultado = new Date(fipe.consultado_em);
  const hoje = new Date();
  return consultado.getFullYear() !== hoje.getFullYear() || consultado.getMonth() !== hoje.getMonth();
};

/** Diferença do preço de venda para a FIPE, em centavos e em %. */
export const comparacaoFipe = (veiculo) => {
  const fipe = veiculo?.fipe?.valor_centavos;
  const preco = veiculo?.preco_centavos;
  if (!fipe || preco == null) return null;
  return { diferenca: preco - fipe, percentual: Math.round(((preco - fipe) / fipe) * 1000) / 10 };
};
