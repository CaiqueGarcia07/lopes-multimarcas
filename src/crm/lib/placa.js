// Cadastro pela placa: a Edge Function `consulta-placa` diz qual é o veículo
// (marca, modelo, anos, cor) e, quando o provedor sabe, as versões FIPE
// possíveis. A FIPE (Parallelum) completa o resto: código e valor do mês.
//
// Valor de venda, quilometragem e observações nunca vêm da consulta: ficam
// em branco para o vendedor preencher.

import {
  codigosModelosDoAno,
  consultarValor,
  listarAnos,
  listarAnosDaMarca,
  listarAnosPorCodigo,
  listarMarcas,
  listarModelos,
  sugerirMarca,
} from './fipe.js';
import { CAMBIOS, COMBUSTIVEIS } from './veiculo.js';

/** "abc-1d23" → "ABC1D23" */
export const limparPlaca = (texto) =>
  String(texto || '')
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, 7);

/** Padrão antigo (ABC1234) ou Mercosul (ABC1D23). */
export const placaValida = (texto) => /^[A-Z]{3}[0-9][A-Z0-9][0-9]{2}$/.test(limparPlaca(texto));

const normalizar = (texto) =>
  String(texto || '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase();

const tokens = (texto) => normalizar(texto).split(/[^a-z0-9.]+/).filter((t) => t.length > 1);

// ---- Marca ----------------------------------------------------------------------

const MARCAS_CONHECIDAS = {
  vw: 'Volkswagen',
  volkswagen: 'Volkswagen',
  gm: 'Chevrolet',
  chevrolet: 'Chevrolet',
  'mercedes-benz': 'Mercedes-Benz',
  mercedes: 'Mercedes-Benz',
  'land rover': 'Land Rover',
  'harley-davidson': 'Harley-Davidson',
};

const SIGLAS = new Set(['bmw', 'byd', 'jac', 'gwm', 'ram', 'mg', 'ktm', 'caoa chery']);

/**
 * Nome da marca para exibir: "VW - VolksWagen" → "Volkswagen",
 * "GM - Chevrolet" → "Chevrolet", "HONDA" → "Honda", "BMW" → "BMW".
 */
export function nomeMarca(texto) {
  const partes = String(texto || '').split(' - ');
  const bruto = (partes.length > 1 ? partes.slice(1).join(' - ') : partes[0]).trim();
  const chave = normalizar(bruto);
  const sigla = normalizar(partes[0]).trim();
  if (MARCAS_CONHECIDAS[chave]) return MARCAS_CONHECIDAS[chave];
  if (MARCAS_CONHECIDAS[sigla]) return MARCAS_CONHECIDAS[sigla];
  if (SIGLAS.has(chave)) return bruto.toUpperCase();
  return bruto
    .toLowerCase()
    .replace(/(^|[\s-])(\p{L})/gu, (_, antes, letra) => antes + letra.toUpperCase());
}

// ---- Versões ----------------------------------------------------------------------

/**
 * Lista de versões para o usuário escolher. Usa as que o provedor mandou;
 * se ele não mandou nenhuma, procura na FIPE os modelos com o nome parecido.
 */
export async function versoesDaConsulta(consulta) {
  const doProvedor = (consulta.versoes || []).map((v) => ({ ...v, origem: 'placa' }));
  // A sugestão do provedor nem sempre traz a versão certa: completa com as
  // outras versões do mesmo modelo e ano na FIPE (grátis), sem repetir.
  const daFipe = await versoesFipe(consulta).catch(() => []);
  const vistas = new Set(doProvedor.map((v) => normalizar(v.nome).replace(/\s+/g, ' ').trim()));
  const extras = daFipe.filter((v) => !vistas.has(normalizar(v.nome).replace(/\s+/g, ' ').trim()));
  return [...doProvedor, ...extras];
}

/** Versões da FIPE com o nome parecido com o modelo do documento, só do ano do carro. */
async function versoesFipe(consulta) {
  const tipo = consulta.tipo;
  const marcas = await listarMarcas(tipo);
  const marca = sugerirMarca(marcas, consulta.marca);
  if (!marca) return [];

  let modelos = await listarModelos(marca.codigo, tipo);

  // Só as versões que existem no ano do carro (quando a FIPE responde).
  const ano = String(consulta.ano_modelo || '').match(/\d{4}/)?.[0];
  if (ano) {
    const codigosAno = (await listarAnosDaMarca(marca.codigo, tipo))
      .map((a) => String(a.codigo))
      .filter((codigo) => codigo.startsWith(`${ano}-`));
    const doAno = new Set((await Promise.all(codigosAno.map((c) => codigosModelosDoAno(marca.codigo, c, tipo)))).flat());
    if (doAno.size) modelos = modelos.filter((m) => doAno.has(String(m.codigo)));
  }

  const alvo = tokens(consulta.modelo_documento || consulta.modelo);
  if (!alvo.length) return [];
  // A primeira palavra é o nome do modelo (GOL, ONIX, CG...): ela tem que bater.
  const [base, ...resto] = alvo;
  const candidatos = modelos
    .map((modelo) => {
      const t = tokens(modelo.nome);
      if (!t.includes(base)) return null;
      const bate = (p) => t.some((w) => w === p || (p.length >= 3 && w.length >= 3 && (w.startsWith(p) || p.startsWith(w))));
      return { modelo, nota: resto.filter(bate).length * 10 - t.length };
    })
    .filter(Boolean)
    .sort((a, b) => b.nota - a.nota)
    .slice(0, 40);

  return candidatos.map(({ modelo }) => ({
    origem: 'fipe',
    codigo_fipe: null,
    nome: modelo.nome,
    marca: marca.nome,
    codigo_marca: String(marca.codigo),
    codigo_modelo: String(modelo.codigo),
    ano_modelo: consulta.ano_modelo,
    combustivel: null,
    valor_centavos: null,
    referencia: null,
  }));
}

/** Chave estável de uma versão na lista. */
export const chaveVersao = (versao, indice) =>
  `${versao.codigo_fipe || ''}|${versao.codigo_modelo || ''}|${versao.nome}|${indice}`;

// Sufixo do código de ano na FIPE: 1 gasolina, 2 álcool, 3 diesel, 5 flex.
const SIGLA_COMBUSTIVEL = { gasolina: '1', alcool: '2', etanol: '2', diesel: '3', flex: '5' };

/** Ano/combustível da FIPE que corresponde à versão ("2016-1" = 2016 gasolina). */
function escolherAno(anos, anoModelo, combustivel) {
  const ano = String(anoModelo || '').split('/').pop().trim();
  const doAno = anos.filter((a) => String(a.codigo).startsWith(`${ano}-`) || a.nome.startsWith(ano));
  if (!doAno.length) return null;
  const t = normalizar(combustivel);
  const sigla = /flex|alcool\s*\/\s*gasolina/.test(t) ? '5' : SIGLA_COMBUSTIVEL[t.split(/\W/)[0]];
  return doAno.find((a) => sigla && String(a.codigo).endsWith(`-${sigla}`)) || doAno[0];
}

/**
 * Liga a versão escolhida à FIPE (Parallelum) e traz o valor do mês.
 * Devolve o objeto `fipe` do veículo, ou null com um aviso quando a FIPE não
 * tem aquele ano — nesse caso o cadastro segue sem o vínculo.
 */
export async function vincularVersao(consulta, versao) {
  const tipo = consulta.tipo;
  let codigoMarca = versao.codigo_marca;
  let nomeMarcaFipe = versao.marca;
  let codigoModelo = versao.codigo_modelo;

  try {
    // Versão com código FIPE e sem códigos de marca/modelo (Consulta Plus):
    // liga direto pelo código, sem depender de bater o nome.
    if (versao.codigo_fipe && !codigoModelo) {
      const anos = await listarAnosPorCodigo(versao.codigo_fipe, tipo);
      const ano = escolherAno(anos, versao.ano_modelo || consulta.ano_modelo, versao.combustivel || consulta.combustivel);
      if (!ano) return { fipe: null, aviso: `A FIPE não tem o ano ${consulta.ano_modelo || ''} para essa versão.` };
      const fipe = await consultarValor({
        tipo,
        codigo_fipe: versao.codigo_fipe,
        marca: { nome: nomeMarcaFipe || consulta.marca },
        modelo: { nome: versao.nome },
        ano: { codigo: ano.codigo, nome: ano.nome },
      });
      return { fipe, aviso: null };
    }

    if (!codigoMarca) {
      const marca = sugerirMarca(await listarMarcas(tipo), versao.marca || consulta.marca);
      if (!marca) return { fipe: null, aviso: 'Marca não encontrada na FIPE.' };
      codigoMarca = String(marca.codigo);
      nomeMarcaFipe = marca.nome;
    }
    if (!codigoModelo) {
      const alvo = normalizar(versao.nome).trim();
      const modelo = (await listarModelos(codigoMarca, tipo)).find((m) => normalizar(m.nome).trim() === alvo);
      if (!modelo) return { fipe: null, aviso: 'Versão não encontrada na FIPE.' };
      codigoModelo = String(modelo.codigo);
    }

    const anos = await listarAnos(codigoMarca, codigoModelo, tipo);
    const ano = escolherAno(anos, versao.ano_modelo || consulta.ano_modelo, versao.combustivel || consulta.combustivel);
    if (!ano) return { fipe: null, aviso: `A FIPE não tem o ano ${consulta.ano_modelo || ''} para essa versão.` };

    const fipe = await consultarValor({
      tipo,
      marca: { codigo: codigoMarca, nome: nomeMarcaFipe },
      modelo: { codigo: codigoModelo, nome: versao.nome },
      ano: { codigo: ano.codigo, nome: ano.nome },
    });
    return { fipe, aviso: null };
  } catch (erro) {
    return { fipe: null, aviso: erro.message };
  }
}

// ---- Campos do formulário -----------------------------------------------------------

function combustivelDe(...textos) {
  const t = normalizar(textos.filter(Boolean).join(' '));
  if (!t) return '';
  if (/flex|alcool\s*\/\s*gasolina|gasolina\s*\/\s*alcool/.test(t)) return 'Flex';
  if (/hibrid/.test(t)) return 'Híbrido';
  if (/eletric/.test(t)) return 'Elétrico';
  if (/diesel/.test(t)) return 'Diesel';
  if (/gnv|gas natural/.test(t)) return 'GNV';
  if (/alcool|etanol/.test(t)) return 'Etanol';
  if (/gasolina/.test(t)) return 'Gasolina';
  return '';
}

function cambioDe(nomeVersao) {
  const t = ` ${normalizar(nomeVersao)} `;
  if (/\bcvt\b/.test(t)) return 'CVT';
  if (/automatizad|\bi-motion\b|\bdualogic\b|\bgsr\b|\beasytronic\b|\bpowershift\b/.test(t)) return 'Automatizado';
  if (/\baut\b|\baut\.|automatic|\bat\b|tiptronic|\bdsg\b/.test(t)) return 'Automático';
  if (/\bmec\b|\bmec\.|manual|\bmt\b/.test(t)) return 'Manual';
  return '';
}

/** "1.6 16V", "2.0 TURBO", "1.0 12V": o trecho do motor no nome da versão. */
function motorDe(nomeVersao) {
  const casamento = String(nomeVersao || '').match(/\b\d\.\d(?:\s*(?:\d{1,2}V|TURBO|TSI|TB|T)\b)?/i);
  return casamento ? casamento[0].toUpperCase().replace(/\s+/g, ' ') : '';
}

const CORES = {
  branca: 'Branca',
  branco: 'Branca',
  preta: 'Preta',
  preto: 'Preta',
  prata: 'Prata',
  cinza: 'Cinza',
  vermelha: 'Vermelha',
  vermelho: 'Vermelha',
  azul: 'Azul',
  verde: 'Verde',
  amarela: 'Amarela',
  amarelo: 'Amarela',
  bege: 'Bege',
  marrom: 'Marrom',
  dourada: 'Dourada',
  dourado: 'Dourada',
  laranja: 'Laranja',
  vinho: 'Vinho',
  roxa: 'Roxa',
  rosa: 'Rosa',
};

const corDe = (texto) => {
  const t = normalizar(texto).trim();
  if (!t) return '';
  return CORES[t] || t.charAt(0).toUpperCase() + t.slice(1);
};

const anoDe = (texto) => (String(texto || '').match(/\d{4}/) || [''])[0];

/**
 * Campos do formulário a partir da consulta e da versão escolhida.
 * Preço, quilometragem e observações ficam de fora de propósito.
 */
export function camposDaVersao(consulta, versao, fipe) {
  const marca = nomeMarca(versao?.marca || consulta.marca);
  const nomeVersao = versao?.nome || consulta.modelo || '';
  const [modelo, ...resto] = nomeVersao.trim().split(/\s+/);
  const combustivel = combustivelDe(versao?.combustivel, consulta.combustivel, nomeVersao);
  const cambio = cambioDe(nomeVersao);

  return {
    placa: limparPlaca(consulta.placa),
    nome: `${marca} / ${nomeVersao}`.toUpperCase(),
    marca,
    modelo: modelo || '',
    versao: resto.join(' '),
    motor: motorDe(nomeVersao),
    cor: corDe(consulta.cor),
    ano_fabricacao: anoDe(consulta.ano_fabricacao) || anoDe(consulta.ano_modelo),
    ano_modelo: anoDe(versao?.ano_modelo) || anoDe(consulta.ano_modelo),
    combustivel: COMBUSTIVEIS.includes(combustivel) ? combustivel : '',
    cambio: CAMBIOS.includes(cambio) ? cambio : '',
    ...(consulta.tipo === 'motos' ? { carroceria: 'Moto' } : {}),
    fipe: fipe || null,
  };
}
