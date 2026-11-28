import { useMemo, useState } from 'react';
import { CalendarCheck2, Plus } from 'lucide-react';

import { Button } from '@/components/ui/button.jsx';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card.jsx';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select.jsx';
import { Skeleton } from '@/components/ui/skeleton.jsx';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs.jsx';
import { cn } from '@/lib/utils.js';

import { useModelosMensagem } from '../components/EnviarWhatsApp.jsx';
import { PageHeading } from '../components/Pills.jsx';
import { NovaTarefaDialog, TarefaLinha } from '../components/Tarefas.jsx';
import { GRUPOS_TAREFA, TIPOS_TAREFA, grupoDaTarefa, nomeVendedor, tarefasAbertas } from '../lib/automacoes.js';

const TODAS = '__todas__';

export default function Agenda({
  tarefas,
  fichas,
  perfis,
  api,
  carregando,
  onAtualizarTarefa,
  onAtualizarFicha,
  onTarefaCriada,
  onAbrirFicha,
  onAbrirVeiculo,
}) {
  const { modelos } = useModelosMensagem(api);
  const [visao, setVisao] = useState('minhas');
  const [tipo, setTipo] = useState(TODAS);
  const [pessoa, setPessoa] = useState(TODAS);
  const [criando, setCriando] = useState(false);

  const filtradas = useMemo(() => {
    return tarefas.filter((t) => {
      if (visao === 'minhas' && t.responsavel && t.responsavel !== api.usuario) return false;
      if (visao === 'equipe' && pessoa !== TODAS && t.responsavel !== pessoa) return false;
      if (tipo !== TODAS && t.tipo !== tipo) return false;
      return true;
    });
  }, [tarefas, visao, tipo, pessoa, api.usuario]);

  const abertas = tarefasAbertas(filtradas);
  const porGrupo = GRUPOS_TAREFA.map((g) => ({ ...g, itens: abertas.filter((t) => grupoDaTarefa(t) === g.id) })).filter(
    (g) => g.itens.length,
  );
  const concluidas = filtradas
    .filter((t) => t.situacao !== 'aberta')
    .sort((a, b) => (a.concluida_em < b.concluida_em ? 1 : -1))
    .slice(0, 15);

  const propsLinha = {
    perfis,
    modelos,
    api,
    onAtualizarTarefa,
    onAtualizarFicha,
    onAbrirFicha,
    onAbrirVeiculo,
    mostrarResponsavel: visao === 'equipe',
  };

  return (
    <div className="flex flex-col gap-6">
      <PageHeading
        titulo="Agenda"
        descricao={
          carregando
            ? 'Carregando...'
            : `${abertas.length} tarefa${abertas.length === 1 ? '' : 's'} em aberto${
                visao === 'minhas' ? ' para você' : ' na equipe'
              }`
        }
      >
        <Button onClick={() => setCriando(true)}>
          <Plus /> Nova tarefa
        </Button>
      </PageHeading>

      <Card className="flex flex-row flex-wrap items-center gap-2.5 p-3">
        <Tabs value={visao} onValueChange={setVisao}>
          <TabsList>
            <TabsTrigger value="minhas">Minhas</TabsTrigger>
            <TabsTrigger value="equipe">Equipe toda</TabsTrigger>
          </TabsList>
        </Tabs>
        {visao === 'equipe' && (
          <Select value={pessoa} onValueChange={setPessoa}>
            <SelectTrigger size="sm" className="w-[11rem]" aria-label="Responsável">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={TODAS}>Todas as pessoas</SelectItem>
              {perfis.map((p) => (
                <SelectItem key={p.email} value={p.email}>
                  {nomeVendedor(p.email, perfis)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        )}
        <Select value={tipo} onValueChange={setTipo}>
          <SelectTrigger size="sm" className="w-[11rem]" aria-label="Tipo de tarefa">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={TODAS}>Todos os tipos</SelectItem>
            {Object.entries(TIPOS_TAREFA).map(([id, meta]) => (
              <SelectItem key={id} value={id}>
                {meta.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </Card>

      {carregando ? (
        <div className="flex flex-col gap-3">
          {Array.from({ length: 5 }).map((_, i) => (
            <Skeleton key={i} className="h-16" />
          ))}
        </div>
      ) : porGrupo.length === 0 ? (
        <Card>
          <CardContent className="flex flex-col items-center gap-2 py-14 text-center">
            <CalendarCheck2 className="size-8 text-success" />
            <strong className="font-display text-lg">Agenda em dia</strong>
            <span className="text-sm text-muted-foreground">
              Nenhuma tarefa em aberto{visao === 'minhas' ? ' para você' : ''}. As automações criam as próximas sozinhas.
            </span>
          </CardContent>
        </Card>
      ) : (
        porGrupo.map((grupo) => (
          <Card key={grupo.id} className={cn(grupo.id === 'atrasada' && 'border-red-500/35')}>
            <CardHeader className="flex flex-row items-baseline justify-between gap-2">
              <CardTitle
                className={cn('text-base', grupo.id === 'atrasada' && 'text-red-600 dark:text-red-300')}
              >
                {grupo.label}
              </CardTitle>
              <span className="text-[0.8rem] text-muted-foreground">{grupo.itens.length}</span>
            </CardHeader>
            <CardContent className="px-0 pb-2">
              <ul className="divide-y divide-border">
                {grupo.itens.map((t) => (
                  <TarefaLinha key={t.id} tarefa={t} {...propsLinha} />
                ))}
              </ul>
            </CardContent>
          </Card>
        ))
      )}

      {concluidas.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base text-muted-foreground">Concluídas recentemente</CardTitle>
          </CardHeader>
          <CardContent className="px-0 pb-2">
            <ul className="divide-y divide-border">
              {concluidas.map((t) => (
                <TarefaLinha key={t.id} tarefa={t} {...propsLinha} />
              ))}
            </ul>
          </CardContent>
        </Card>
      )}

      <NovaTarefaDialog
        open={criando}
        onOpenChange={setCriando}
        api={api}
        perfis={perfis}
        fichas={fichas}
        onCriada={onTarefaCriada}
      />
    </div>
  );
}
