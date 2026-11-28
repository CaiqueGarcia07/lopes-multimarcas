import { useEffect, useState } from 'react';
import { Check, Clock3, LoaderCircle, MessageCircle, RotateCcw, Timer, UserRound } from 'lucide-react';

import { Badge } from '@/components/ui/badge.jsx';
import { Button } from '@/components/ui/button.jsx';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog.jsx';
import { Input } from '@/components/ui/input.jsx';
import { Label } from '@/components/ui/label.jsx';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select.jsx';
import { Textarea } from '@/components/ui/textarea.jsx';
import { cn } from '@/lib/utils.js';

import {
  TIPOS_MANUAIS,
  TIPOS_TAREFA,
  atalhosDeData,
  fmtVencimento,
  grupoDaTarefa,
  nomeVendedor,
  paraInputDataHora,
  slaInfo,
} from '../lib/automacoes.js';
import { nomeDa } from '../lib/format.js';
import { linkWhatsApp, nomeCurtoCarro, preencher, sugerirModelo } from '../lib/whatsapp.js';
import { registrarEnvio, useModelosMensagem } from './EnviarWhatsApp.jsx';

/** Modelos de WhatsApp para as linhas de tarefa. */
export const useModelosDaFicha = (api) => useModelosMensagem(api).modelos;

const SEM_DONO = '__equipe__';
const ADIAR = '__adiar__';

/** Prazo do primeiro contato: âmbar correndo, vermelho estourado. */
export function SlaPill({ ficha, cfg, className }) {
  const sla = slaInfo(ficha, cfg);
  if (!sla) return null;
  return (
    <Badge
      variant="outline"
      title={sla.label}
      className={cn(
        sla.estourado
          ? 'border-red-500/30 bg-red-500/12 text-red-700 dark:text-red-300'
          : 'border-amber-500/25 bg-amber-500/12 text-amber-700 dark:text-amber-300',
        className,
      )}
    >
      <Timer /> {sla.estourado ? `SLA ${sla.curto}` : `SLA ${sla.curto}`}
    </Badge>
  );
}

/**
 * Uma tarefa da agenda. A ação principal muda com o que a tarefa pede:
 * contato com cliente abre o WhatsApp com o modelo certo (e conclui a tarefa);
 * carro parado abre o veículo.
 */
export function TarefaLinha({
  tarefa,
  perfis,
  modelos,
  api,
  onAtualizarTarefa,
  onAtualizarFicha,
  onAbrirFicha,
  onAbrirVeiculo,
  mostrarResponsavel = true,
}) {
  const [salvando, setSalvando] = useState(false);
  const meta = TIPOS_TAREFA[tarefa.tipo] || TIPOS_TAREFA.outro;
  const Icone = meta.icon;
  const aberta = tarefa.situacao === 'aberta';
  const atrasada = aberta && grupoDaTarefa(tarefa) === 'atrasada';
  const ficha = tarefa.ficha;

  const modelo =
    ficha &&
    (modelos.find((m) => m.id === tarefa.modelo_whatsapp) ||
      modelos.find((m) => m.id === sugerirModelo(ficha)) ||
      modelos[0]);
  const link = ficha && modelo ? linkWhatsApp(ficha.celular, preencher(modelo.texto, ficha)) : null;

  const carro = ficha
    ? nomeCurtoCarro(ficha.veiculo?.nome || ficha.dados?.veiculoInteresse?.nome)
    : tarefa.veiculo?.nome || tarefa.detalhe;

  const atualizar = async (patch) => {
    setSalvando(true);
    try {
      await onAtualizarTarefa(tarefa.id, patch);
    } finally {
      setSalvando(false);
    }
  };

  const aoEnviarWhatsApp = async () => {
    await registrarEnvio({ ficha, modelo, api, onAtualizar: onAtualizarFicha });
    if (aberta) await atualizar({ situacao: 'concluida' });
  };

  const adiar = (valor) => {
    const atalho = atalhosDeData().find((a) => a.label === valor);
    if (atalho) atualizar({ vence_em: atalho.data.toISOString() });
  };

  return (
    <li className={cn('flex flex-wrap items-center gap-x-4 gap-y-2 px-5 py-3', !aberta && 'opacity-60')}>
      <span
        className={cn(
          'grid size-9 shrink-0 place-items-center rounded-md ring-1',
          atrasada
            ? 'bg-red-500/10 text-red-600 ring-red-500/25 dark:text-red-300'
            : 'bg-brand/8 text-brand-strong ring-brand/15 dark:text-brand',
        )}
        title={meta.label}
      >
        <Icone className="size-4" />
      </span>

      <button
        type="button"
        onClick={() => (ficha ? onAbrirFicha?.(ficha.id) : tarefa.veiculo_id && onAbrirVeiculo?.(tarefa.veiculo_id))}
        className="min-w-[12rem] flex-1 text-left outline-none focus-visible:underline"
      >
        <strong className={cn('block text-[0.9rem] font-semibold', !aberta && 'line-through')}>{tarefa.titulo}</strong>
        <small className="block text-[0.78rem] text-muted-foreground">
          {[ficha && nomeDa(ficha), carro, tarefa.tipo !== 'estoque' && tarefa.detalhe].filter(Boolean).join(' · ') ||
            meta.label}
        </small>
      </button>

      <div className="flex flex-wrap items-center gap-2 text-[0.78rem]">
        <span
          className={cn(
            'inline-flex items-center gap-1 font-semibold whitespace-nowrap tabular-nums',
            atrasada ? 'text-red-600 dark:text-red-300' : 'text-muted-foreground',
          )}
        >
          <Clock3 className="size-3.5" /> {fmtVencimento(tarefa.vence_em)}
        </span>
        {mostrarResponsavel && (
          <span className="inline-flex items-center gap-1 text-muted-foreground">
            <UserRound className="size-3.5" /> {nomeVendedor(tarefa.responsavel, perfis) || 'Equipe'}
          </span>
        )}
      </div>

      <div className="flex items-center gap-1.5">
        {aberta && link && (
          <Button
            asChild
            size="sm"
            variant="secondary"
            title={`Abrir WhatsApp com "${modelo.titulo}" e concluir`}
            className="text-emerald-700 dark:text-emerald-300"
          >
            <a href={link} target="_blank" rel="noreferrer" onClick={aoEnviarWhatsApp}>
              <MessageCircle /> <span className="hidden sm:inline">WhatsApp</span>
            </a>
          </Button>
        )}
        {aberta && (
          <Select value={ADIAR} onValueChange={adiar} disabled={salvando}>
            <SelectTrigger size="sm" className="w-[6.4rem]" aria-label="Adiar tarefa">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={ADIAR} disabled>
                Adiar
              </SelectItem>
              {atalhosDeData().map((a) => (
                <SelectItem key={a.label} value={a.label}>
                  {a.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        )}
        <Button
          size="icon-sm"
          variant={aberta ? 'secondary' : 'ghost'}
          disabled={salvando}
          onClick={() => atualizar({ situacao: aberta ? 'concluida' : 'aberta' })}
          title={aberta ? 'Concluir tarefa' : 'Reabrir tarefa'}
          aria-label={aberta ? 'Concluir tarefa' : 'Reabrir tarefa'}
        >
          {salvando ? <LoaderCircle className="animate-spin" /> : aberta ? <Check /> : <RotateCcw />}
        </Button>
      </div>
    </li>
  );
}

const TITULOS_PADRAO = {
  contato: 'Retornar contato',
  visita: 'Visita / test drive',
  documentos: 'Cobrar documentos',
  outro: '',
};

const MODELO_DO_TIPO = { contato: null, visita: 'visita', documentos: 'documentos', outro: null };

/** Cria uma tarefa manual — de uma ficha (fichaFixa) ou avulsa, escolhendo a ficha. */
export function NovaTarefaDialog({ open, onOpenChange, api, perfis, fichas = [], fichaFixa, onCriada }) {
  const [form, setForm] = useState(null);
  const [salvando, setSalvando] = useState(false);
  const [erro, setErro] = useState('');

  useEffect(() => {
    if (!open) return;
    const amanha = atalhosDeData()[1].data;
    setForm({
      tipo: 'contato',
      titulo: TITULOS_PADRAO.contato,
      quando: paraInputDataHora(amanha),
      responsavel: fichaFixa?.responsavel || api?.usuario || SEM_DONO,
      proposta_id: fichaFixa?.id || SEM_DONO,
      detalhe: '',
    });
    setErro('');
  }, [open, fichaFixa, api]);

  if (!form) return null;

  const set = (campo) => (valor) => setForm((f) => ({ ...f, [campo]: valor }));
  const fichasAbertas = fichas.filter((f) => !['arquivado', 'reprovado'].includes(f.status));

  const salvar = async (event) => {
    event.preventDefault();
    if (!form.titulo.trim()) {
      setErro('Dê um título à tarefa.');
      return;
    }
    setSalvando(true);
    setErro('');
    try {
      const criada = await api.criarTarefa({
        tipo: form.tipo,
        titulo: form.titulo.trim(),
        detalhe: form.detalhe.trim() || null,
        vence_em: new Date(form.quando).toISOString(),
        responsavel: form.responsavel === SEM_DONO ? null : form.responsavel,
        proposta_id: form.proposta_id === SEM_DONO ? null : form.proposta_id,
        modelo_whatsapp: MODELO_DO_TIPO[form.tipo],
      });
      onCriada?.(criada);
      onOpenChange(false);
    } catch (error) {
      setErro(`Não foi possível criar a tarefa: ${error.message}`);
    } finally {
      setSalvando(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg">
        <form onSubmit={salvar} className="flex min-w-0 flex-col gap-5">
          <DialogHeader>
            <DialogTitle>Nova tarefa</DialogTitle>
            <DialogDescription>
              {fichaFixa ? `Para ${nomeDa(fichaFixa)}.` : 'Agende um contato, visita ou lembrete.'}
            </DialogDescription>
          </DialogHeader>

          <div className="grid min-w-0 gap-4 sm:grid-cols-2">
            <div className="flex min-w-0 flex-col gap-2">
              <Label>Tipo</Label>
              <Select
                value={form.tipo}
                onValueChange={(tipo) =>
                  setForm((f) => ({
                    ...f,
                    tipo,
                    titulo: Object.values(TITULOS_PADRAO).includes(f.titulo) ? TITULOS_PADRAO[tipo] : f.titulo,
                  }))
                }
              >
                <SelectTrigger className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {TIPOS_MANUAIS.map((t) => (
                    <SelectItem key={t} value={t}>
                      {TIPOS_TAREFA[t].label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="flex min-w-0 flex-col gap-2">
              <Label>Responsável</Label>
              <Select value={form.responsavel} onValueChange={set('responsavel')}>
                <SelectTrigger className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={SEM_DONO}>Qualquer pessoa da equipe</SelectItem>
                  {perfis.map((p) => (
                    <SelectItem key={p.email} value={p.email}>
                      {nomeVendedor(p.email, perfis)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>

          <div className="flex flex-col gap-2">
            <Label htmlFor="tarefa-titulo">O que fazer</Label>
            <Input id="tarefa-titulo" value={form.titulo} onChange={(e) => set('titulo')(e.target.value)} />
          </div>

          {!fichaFixa && (
            <div className="flex min-w-0 flex-col gap-2">
              <Label>Cliente (opcional)</Label>
              <Select value={form.proposta_id} onValueChange={set('proposta_id')}>
                <SelectTrigger className="w-full min-w-0">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={SEM_DONO}>Sem cliente vinculado</SelectItem>
                  {fichasAbertas.map((f) => (
                    <SelectItem key={f.id} value={f.id}>
                      {nomeDa(f)} — {f.protocolo}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          )}

          <div className="flex flex-col gap-2">
            <Label htmlFor="tarefa-quando">Quando</Label>
            <div className="flex flex-wrap gap-1.5">
              {atalhosDeData().map((a) => {
                const valor = paraInputDataHora(a.data);
                return (
                  <Button
                    key={a.label}
                    type="button"
                    size="sm"
                    variant={form.quando === valor ? 'default' : 'secondary'}
                    onClick={() => set('quando')(valor)}
                  >
                    {a.label}
                  </Button>
                );
              })}
            </div>
            <Input
              id="tarefa-quando"
              type="datetime-local"
              value={form.quando}
              onChange={(e) => set('quando')(e.target.value)}
              required
            />
          </div>

          <div className="flex flex-col gap-2">
            <Label htmlFor="tarefa-detalhe">Anotação (opcional)</Label>
            <Textarea id="tarefa-detalhe" rows={2} value={form.detalhe} onChange={(e) => set('detalhe')(e.target.value)} />
          </div>

          {erro && <p className="text-sm font-semibold text-destructive">{erro}</p>}

          <DialogFooter>
            <Button type="button" variant="ghost" onClick={() => onOpenChange(false)}>
              Cancelar
            </Button>
            <Button type="submit" disabled={salvando}>
              {salvando && <LoaderCircle className="animate-spin" />} Criar tarefa
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
