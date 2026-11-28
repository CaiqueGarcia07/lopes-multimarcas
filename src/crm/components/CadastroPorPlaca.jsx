import { useState } from 'react';
import { CheckCircle2, LoaderCircle, RotateCw, ScanSearch } from 'lucide-react';

import { Alert, AlertDescription } from '@/components/ui/alert.jsx';
import { Button } from '@/components/ui/button.jsx';
import { Input } from '@/components/ui/input.jsx';
import { cn } from '@/lib/utils.js';

import { fmtBRL } from '../lib/format.js';
import { camposDaVersao, chaveVersao, limparPlaca, placaValida, versoesDaConsulta, vincularVersao } from '../lib/placa.js';
import { Placa } from './Placa.jsx';

/**
 * Preenche o cadastro do veículo pela placa. Quando a placa corresponde a
 * mais de uma versão na FIPE, o usuário escolhe qual é a certa. Preço de
 * venda, KM e observações continuam em branco, para preencher à mão.
 */
export function CadastroPorPlaca({ api, placaInicial = '', editando = false, onAplicar }) {
  const [placa, setPlaca] = useState(limparPlaca(placaInicial));
  const [etapa, setEtapa] = useState('inicio'); // inicio | buscando | escolher | aplicando | pronto
  const [erro, setErro] = useState('');
  const [consulta, setConsulta] = useState(null);
  const [versoes, setVersoes] = useState([]);
  const [escolhida, setEscolhida] = useState('');
  const [resultado, setResultado] = useState(null);

  const aplicar = async (dados, versao) => {
    setEtapa('aplicando');
    const { fipe, aviso } = versao ? await vincularVersao(dados, versao) : { fipe: null, aviso: null };
    onAplicar(camposDaVersao(dados, versao, fipe));
    setResultado({ versao, fipe, aviso });
    setEtapa('pronto');
  };

  const buscar = async (atualizar = false) => {
    const limpa = limparPlaca(placa);
    if (!placaValida(limpa)) {
      setErro('Digite a placa completa: ABC1234 ou ABC1D23.');
      return;
    }
    setErro('');
    setResultado(null);
    setEtapa('buscando');
    try {
      const dados = { ...(await api.consultarPlaca(limpa, { atualizar })), placa: limpa };
      const lista = await versoesDaConsulta(dados).catch(() => []);
      setConsulta(dados);
      setVersoes(lista);
      if (lista.length > 1) {
        setEscolhida(chaveVersao(lista[0], 0));
        setEtapa('escolher');
      } else {
        await aplicar(dados, lista[0] || null);
      }
    } catch (e) {
      setErro(e.message);
      setEtapa('inicio');
    }
  };

  const confirmarVersao = () => {
    const indice = versoes.findIndex((v, i) => chaveVersao(v, i) === escolhida);
    if (indice >= 0) aplicar(consulta, versoes[indice]);
  };

  const ocupado = etapa === 'buscando' || etapa === 'aplicando';

  return (
    <section className="flex flex-col gap-3 rounded-xl border border-brand/25 bg-brand-soft/40 p-4">
      <div className="flex flex-col gap-1">
        <h3 className="flex items-center gap-2 text-[0.95rem] font-bold tracking-tight">
          <ScanSearch className="size-4 text-brand-strong dark:text-brand" />
          {editando ? 'Atualizar dados pela placa' : 'Preencher pela placa'}
        </h3>
        <p className="text-[0.8rem] text-muted-foreground">
          Busca marca, modelo, versão, anos, cor e combustível, com o valor da tabela FIPE. Preço de venda, KM e
          observações você preenche depois.
        </p>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <Input
          aria-label="Placa para consulta"
          value={placa}
          onChange={(e) => setPlaca(limparPlaca(e.target.value))}
          onKeyDown={(e) => {
            // Enter aqui consulta a placa em vez de salvar o formulário.
            if (e.key === 'Enter') {
              e.preventDefault();
              if (!ocupado) buscar();
            }
          }}
          placeholder="ABC1D23"
          maxLength={8}
          className="w-36 font-display text-base font-bold tracking-[0.08em] uppercase"
          disabled={ocupado}
        />
        <Button type="button" variant="brand" size="sm" onClick={() => buscar()} disabled={ocupado}>
          {ocupado ? <LoaderCircle className="animate-spin" /> : <ScanSearch />}
          {etapa === 'buscando' ? 'Consultando...' : etapa === 'aplicando' ? 'Buscando FIPE...' : 'Buscar dados'}
        </Button>
      </div>

      {erro && (
        <Alert variant="destructive">
          <AlertDescription>{erro}</AlertDescription>
        </Alert>
      )}

      {etapa === 'escolher' && consulta && (
        <div className="flex flex-col gap-3">
          <p className="text-[0.84rem]">
            <Placa placa={consulta.placa} className="mr-2" />
            <strong>{[consulta.marca, consulta.modelo].filter(Boolean).join(' ')}</strong>
            {consulta.ano_modelo ? ` · ${[consulta.ano_fabricacao, consulta.ano_modelo].filter(Boolean).join('/')}` : ''}
            {consulta.cor ? ` · ${consulta.cor}` : ''}
          </p>
          <p className="text-[0.82rem] font-semibold">
            Qual é a versão deste carro? {versoes.some((v) => v.origem === 'placa') ? 'As primeiras são as sugeridas pela consulta da placa.' : ''}
          </p>
          <div role="radiogroup" aria-label="Versões da FIPE" className="flex max-h-64 flex-col gap-1.5 overflow-y-auto pr-1">
            {versoes.map((versao, i) => {
              const chave = chaveVersao(versao, i);
              const ativa = chave === escolhida;
              const inicioFipe = versao.origem === 'fipe' && i > 0 && versoes[i - 1].origem !== 'fipe';
              return (
                <div key={chave} className="contents">
                {inicioFipe && (
                  <p className="mt-2 text-[0.76rem] font-semibold tracking-wide text-muted-foreground uppercase">
                    Outras versões na tabela FIPE
                  </p>
                )}
                <label
                  className={cn(
                    'flex cursor-pointer items-center justify-between gap-3 rounded-lg border bg-card px-3 py-2 text-[0.84rem] transition-colors',
                    ativa ? 'border-brand ring-1 ring-brand' : 'border-border hover:bg-secondary',
                  )}
                >
                  <span className="flex items-center gap-2.5">
                    <input
                      type="radio"
                      name="versao-fipe"
                      value={chave}
                      checked={ativa}
                      onChange={() => setEscolhida(chave)}
                      className="accent-[var(--brand-strong)]"
                    />
                    <span>
                      <span className="font-semibold">{versao.nome}</span>
                      {versao.codigo_fipe && <span className="ml-2 text-muted-foreground">FIPE {versao.codigo_fipe}</span>}
                    </span>
                  </span>
                  {versao.valor_centavos != null && (
                    <span className="shrink-0 font-semibold tabular-nums">{fmtBRL(versao.valor_centavos)}</span>
                  )}
                </label>
                </div>
              );
            })}
          </div>
          <div className="flex flex-wrap gap-2">
            <Button type="button" variant="brand" size="sm" onClick={confirmarVersao}>
              <CheckCircle2 /> Usar esta versão
            </Button>
            <Button type="button" variant="ghost" size="sm" onClick={() => aplicar(consulta, null)}>
              Nenhuma destas: preencher só o básico
            </Button>
          </div>
        </div>
      )}

      {etapa === 'pronto' && consulta && resultado && (
        <div className="flex flex-col gap-1.5 text-[0.84rem]">
          <p className="flex items-center gap-2 font-semibold text-emerald-700 dark:text-emerald-300">
            <CheckCircle2 className="size-4" />
            Dados preenchidos. Confira e complete o preço de venda, o KM e as observações.
          </p>
          {resultado.fipe?.valor_centavos != null && (
            <p>
              Tabela FIPE ({resultado.fipe.referencia || 'mês atual'}):{' '}
              <strong className="tabular-nums">{fmtBRL(resultado.fipe.valor_centavos)}</strong>
              {resultado.fipe.codigo_fipe ? <span className="text-muted-foreground"> · código {resultado.fipe.codigo_fipe}</span> : null}
            </p>
          )}
          {!resultado.versao && (
            <p className="text-muted-foreground">
              Sem versão da FIPE escolhida: o nome ficou com o modelo do documento. Ajuste se precisar.
            </p>
          )}
          {resultado.aviso && <p className="text-amber-700 dark:text-amber-300">FIPE: {resultado.aviso}</p>}
          <div className="flex flex-wrap gap-x-4 gap-y-1">
            {versoes.length > 1 && (
              <button type="button" className="font-semibold text-brand-strong hover:underline dark:text-brand" onClick={() => setEtapa('escolher')}>
                Trocar a versão
              </button>
            )}
            {consulta.do_cache && (
              <button
                type="button"
                className="inline-flex items-center gap-1 font-semibold text-muted-foreground hover:underline"
                onClick={() => buscar(true)}
              >
                <RotateCw className="size-3.5" /> Resultado guardado: consultar de novo
              </button>
            )}
          </div>
        </div>
      )}
    </section>
  );
}
