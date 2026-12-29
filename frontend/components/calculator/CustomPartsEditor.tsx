"use client";

import { useState } from "react";
import { useShallow } from "zustand/react/shallow";
import { Layers, Plus, TriangleAlert, Trash2 } from "lucide-react";

import { AmostraDeCor } from "@/components/calculator/AmostraDeCor";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card, CardContent } from "@/components/ui/card";
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "@/components/ui/accordion";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

import {
  MAX_PECAS,
  materiaisParaPeca,
  selectCustomParts,
  useQuoteStore,
} from "@/store/useQuoteStore";
import { customPartsConsumption } from "@/lib/pricing/engine";
import { formatCurrency } from "@/lib/rotulos";
import type { ComponentRole, CustomPartInput, Material } from "@/lib/pricing/types";

/**
 * Editor das peças do modelo livre.
 *
 * Substitui os três campos de dimensão porque a caixa aqui não tem equação: ela
 * é a lista de retângulos que o usuário mediu na bancada. Cada linha carrega o
 * PRÓPRIO material, e daí a própria perda — um mesmo projeto mistura papelão
 * cinza a 12%, kraft a 8% e tecido a 15%, e um percentual único do orçamento
 * subestimaria justamente o que mais desperdiça.
 *
 * O custo por peça aparece na linha, e sai de `customPartsConsumption()` — a
 * mesma função que o motor usa para precificar. Recalculá-lo aqui com a fórmula
 * "na mão" criaria uma terceira aritmética para divergir das outras duas.
 */
export function CustomPartsEditor() {
  const { parts, materials, currency, addCustomPart } = useQuoteStore(
    useShallow((s) => ({
      parts: selectCustomParts(s),
      materials: s.materials,
      currency: s.currency,
      addCustomPart: s.addCustomPart,
    })),
  );

  /*
   * Quais cartões estão abertos.
   *
   * O inicializador roda uma vez, e abre a peça única: quem acabou de escolher
   * o modelo livre recebeu uma peça semeada e vai preenchê-la agora. Já um
   * orçamento reaberto com seis peças começa todo fechado, que é o ponto de
   * serem recolhíveis.
   */
  const [abertos, setAbertos] = useState<string[]>(() =>
    parts.length === 1 ? [parts[0].id] : [],
  );

  const temMaterialComArea = materiaisParaPeca(materials, "structure").length > 0;

  if (!temMaterialComArea) {
    return (
      <Card className="border-amber-500/50 bg-amber-500/5">
        <CardContent className="flex items-start gap-2 p-3 text-xs text-amber-700 dark:text-amber-500">
          <TriangleAlert className="mt-0.5 size-4 shrink-0" />
          <span>
            O modelo livre precisa de ao menos um material medido em área (m² ou
            kg). Ímã e espuma são contados e comprados em bloco — não dá para
            cortar uma peça de 200 × 300 mm deles.
          </span>
        </CardContent>
      </Card>
    );
  }

  // Só com peça: a função recusa lista vazia, como o motor do servidor recusa.
  const consumo = parts.length > 0 ? customPartsConsumption(parts) : null;

  const areaPorCaixa = consumo
    ? consumo.structureGrossM2 + consumo.wrapGrossM2
    : 0;
  const custoPorCaixa = consumo ? consumo.structureCost + consumo.wrapCost : 0;

  return (
    <section className="space-y-3">
      <header className="flex items-center gap-2">
        <Layers className="size-4 text-brand" />
        <h2 className="text-sm font-semibold">Peças do projeto</h2>
        <span className="ml-auto text-xs text-muted-foreground">
          {parts.length} de {MAX_PECAS}
        </span>
      </header>

      {/*
        O texto diz o que fazer com os DOIS campos que não são óbvios.

        A medida se explica sozinha; o nome e a quantidade não. O nome parecia
        enfeite e é o que a produção lê na bancada para saber qual retângulo é
        qual — a mesma razão que o servidor já dá quando ele vem vazio
        ("Dê um nome a cada peça — é por ele que a produção vai identificá-la").
      */}
      <p className="text-xs text-muted-foreground">
        Meça cada chapa e cada folha do jeito que elas vão ser cortadas. Dê um{" "}
        <strong className="font-medium">nome</strong> a cada uma — é por ele que
        a produção identifica a peça na ficha técnica. A quantidade é{" "}
        <strong className="font-medium">por caixa</strong>; o lote multiplica
        depois.
      </p>

      {/*
        Cartões recolhíveis: um projeto de seis peças enchia a coluna inteira e
        obrigava a rolar para comparar a primeira com a última. Fechado, cada um
        vira uma linha com o que identifica a peça — nome, medida e quantidade.

        `type="multiple"` e não `single`: quem confere duas peças lado a lado
        precisa das duas abertas ao mesmo tempo, e um acordeão que fecha a
        anterior transformaria a comparação num vai e volta.
      */}
      <Accordion type="multiple" value={abertos} onValueChange={setAbertos} className="gap-3">
        {parts.map((part, indice) => (
          <PartCard
            key={part.id}
            part={part}
            ordem={indice + 1}
            materials={materials}
            currency={currency}
            removivel={parts.length > 1}
          />
        ))}
      </Accordion>

      <Button
        type="button"
        variant="outline"
        size="sm"
        className="w-full gap-1.5"
        onClick={() => {
          // Abre o cartão recém-criado: a peça nasce vazia, e nascer fechada
          // obrigaria a clicar para preencher o que se acabou de pedir.
          const id = addCustomPart("structure");

          if (id !== null) setAbertos((atuais) => [...atuais, id]);
        }}
        disabled={parts.length >= MAX_PECAS}
      >
        <Plus className="size-3.5 text-brand" />
        Adicionar peça
      </Button>

      {consumo && (
        <div className="flex items-center justify-between rounded-md bg-muted/50 px-3 py-2 text-xs">
          <span className="text-muted-foreground">Consumo por caixa</span>
          <span className="font-mono tabular-nums">
            {areaPorCaixa.toFixed(4)} m² · {formatCurrency(custoPorCaixa, currency, 4)}
          </span>
        </div>
      )}
    </section>
  );
}

/** Rótulos dos dois papéis aceitos. Ferragem e berço entram pela lista de materiais. */
const PAPEIS: Array<{ value: ComponentRole; label: string }> = [
  { value: "structure", label: "Estrutura" },
  { value: "wrap", label: "Revestimento" },
];

function PartCard({
  part,
  ordem,
  materials,
  currency,
  removivel,
}: {
  part: CustomPartInput;
  ordem: number;
  materials: Material[];
  currency: string;
  removivel: boolean;
}) {
  const { updateCustomPart, removeCustomPart } = useQuoteStore(
    useShallow((s) => ({
      updateCustomPart: s.updateCustomPart,
      removeCustomPart: s.removeCustomPart,
    })),
  );

  const elegiveis = materiaisParaPeca(materials, part.role);

  /*
   * Custo desta peça pela mesma função que precifica o orçamento. Vale zero
   * enquanto a medida está vazia — e mostrar zero aí é correto: nada foi medido
   * ainda.
   */
  const consumo =
    part.width_mm > 0 && part.length_mm > 0 && part.quantity > 0
      ? customPartsConsumption([part])
      : null;

  const custo = consumo ? consumo.structureCost + consumo.wrapCost : 0;
  const areaBruta = consumo ? consumo.structureGrossM2 + consumo.wrapGrossM2 : 0;

  return (
    <AccordionItem value={part.id} className="rounded-lg border px-3">
      {/*
        O botão de apagar fica FORA do gatilho, não dentro.

        O gatilho do acordeão é um `<button>`, e botão dentro de botão é HTML
        inválido: o navegador desaninha a árvore e o clique na lixeira acabaria
        abrindo o cartão em vez de apagar a peça.
      */}
      {/*
        `[&>h3]` estica o cabeçalho do Radix.

        O `AccordionTrigger` já nasce `flex-1`, mas ele vive dentro de um
        `<h3>` que o primitivo desenha e que não recebe className por fora. Sem
        esticar esse intermediário, o gatilho encolhe ao conteúdo e a medida
        fica colada no nome em vez de ir para a direita.
      */}
      <div className="flex items-center gap-1 [&>h3]:min-w-0 [&>h3]:flex-1">
        <AccordionTrigger className="items-center py-2.5 hover:no-underline">
          {/*
            O resumo responde, fechado, o que o cartão aberto responderia: qual
            peça é, que tamanho tem e quantas saem por caixa. Sem isso, recolher
            economizaria espaço e custaria a leitura — seria preciso abrir cada
            uma para lembrar qual era qual.
          */}
          <span className="flex min-w-0 flex-1 items-center gap-2 pr-2">
            <span className="shrink-0 font-mono text-xs text-muted-foreground">
              #{ordem}
            </span>

            <span className="min-w-0 truncate text-sm font-medium">
              {part.name.trim() === "" ? (
                <span className="text-muted-foreground italic">sem nome</span>
              ) : (
                part.name
              )}
            </span>

            <span className="ml-auto shrink-0 font-mono text-[11px] tabular-nums text-muted-foreground">
              {part.width_mm} × {part.length_mm}
              {part.quantity > 1 && ` · ×${part.quantity}`}
            </span>
          </span>
        </AccordionTrigger>

        {/* A última peça não se apaga: lista vazia derruba o cálculo nas duas
            pontas. Quem quer sair do modelo livre troca de modelo. */}
        {removivel && (
          <Button
            type="button"
            variant="ghost"
            size="icon"
            aria-label={`Remover a peça ${ordem}`}
            onClick={() => removeCustomPart(part.id)}
            className="size-7 shrink-0 text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
          >
            <Trash2 className="size-3.5" />
          </Button>
        )}
      </div>

      <AccordionContent className="space-y-3 pb-3">
        {/*
          O nome é um CAMPO como os outros, com rótulo em cima e borda.

          Ele era um input disfarçado de texto: fundo e borda transparentes, sem
          rótulo, aparecendo só ao receber foco. Ficava bonito e escondia que
          dava para escrever — nem quem pediu a tela percebeu que o campo
          existia. Um cartão em que quatro campos têm rótulo e o quinto não
          ensina que o quinto não é campo.

          O `placeholder` traz exemplos em vez de repetir o rótulo: "Nome da
          peça" duas vezes não diz o que escrever ali, "Fundo, tampa, lateral…"
          diz.
        */}
        <Field label="Nome da peça" htmlFor={`part-${ordem}-nome`}>
          <Input
            id={`part-${ordem}-nome`}
            value={part.name}
            onChange={(e) => updateCustomPart(part.id, { name: e.target.value })}
            placeholder="Fundo, tampa, lateral…"
            maxLength={120}
            className="h-8 text-xs"
          />
        </Field>

      <div className="grid grid-cols-2 gap-2">
        <Field label="Papel" htmlFor={`part-${ordem}-role`}>
          <Select
            value={part.role}
            onValueChange={(value) =>
              updateCustomPart(part.id, { role: value as ComponentRole })
            }
          >
            {/* w-full porque o gatilho do shadcn nasce `w-fit`: com um nome de
                material longo ele crescia além da coluna e passava por cima do
                campo vizinho. */}
            <SelectTrigger id={`part-${ordem}-role`} className="h-8 w-full text-xs">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {PAPEIS.map((papel) => (
                <SelectItem key={papel.value} value={papel.value}>
                  {papel.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>

        <Field label="Material" htmlFor={`part-${ordem}-material`}>
          <Select
            value={String(part.material_id)}
            onValueChange={(value) =>
              updateCustomPart(part.id, { material_id: Number(value) })
            }
          >
            {/* `title` porque o nome do material é o texto mais longo do cartão
                e será cortado numa coluna estreita — "Papelão ondulado B (3mm)"
                e "Papelão ondulado B (5mm)" só se distinguem no fim. */}
            <SelectTrigger
              id={`part-${ordem}-material`}
              title={elegiveis.find((m) => m.id === part.material_id)?.name}
              className="h-8 w-full text-xs"
            >
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {elegiveis.map((material) => (
                <SelectItem key={material.id} value={String(material.id)}>
                  <AmostraDeCor material={material} />
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>
      </div>

      {/* items-end: o rótulo de uma coluna pode quebrar em duas linhas, e sem
          isso os campos ficariam em alturas diferentes. */}
      <div className="grid grid-cols-3 items-end gap-2">
        <NumberField
          id={`part-${ordem}-width`}
          label="Largura"
          suffix="mm"
          value={part.width_mm}
          onChange={(width_mm) => updateCustomPart(part.id, { width_mm })}
        />
        <NumberField
          id={`part-${ordem}-length`}
          label="Comprimento"
          suffix="mm"
          value={part.length_mm}
          onChange={(length_mm) => updateCustomPart(part.id, { length_mm })}
        />
        <NumberField
          id={`part-${ordem}-quantity`}
          label="Qtd."
          suffix="caixa"
          value={part.quantity}
          onChange={(quantity) => updateCustomPart(part.id, { quantity })}
        />
      </div>

        {/* A conta desta linha, aberta: área já com a perda do material e o que
            ela custa em cada caixa. É o número que justifica a peça existir. */}
        <p className="text-[11px] text-muted-foreground">
        <span className="font-mono tabular-nums">{areaBruta.toFixed(4)} m²</span> com{" "}
        <span className="font-mono tabular-nums">{part.waste_percent}%</span> de perda ·{" "}
        <span className="font-mono tabular-nums">
          {formatCurrency(custo, currency, 4)}
        </span>{" "}
          por caixa
        </p>
      </AccordionContent>
    </AccordionItem>
  );
}

/**
 * `min-w-0` no invólucro, e não é detalhe.
 *
 * Item de grid nasce com `min-width: auto`, ou seja, se recusa a encolher
 * abaixo do próprio conteúdo. Com um `<Select>` de texto longo dentro, a célula
 * estourava a faixa e o campo passava por cima do vizinho — que é como
 * "Modelo" e "Quantidade" acabaram um dentro do outro.
 */
function Field({
  label,
  htmlFor,
  children,
}: {
  label: string;
  htmlFor: string;
  children: React.ReactNode;
}) {
  return (
    <div className="min-w-0 space-y-1">
      <Label
        htmlFor={htmlFor}
        className="block text-[10px] uppercase tracking-wider text-muted-foreground"
      >
        {label}
      </Label>
      {children}
    </div>
  );
}

/**
 * Campo numérico da peça.
 *
 * `value || ""` pelo mesmo motivo do formulário de dimensões: sem isso, apagar
 * o campo mostra "0" e obriga o usuário a selecionar e sobrescrever. O zero
 * chega ao estado e a store segura a requisição até virar número de verdade.
 */
function NumberField({
  id,
  label,
  suffix,
  value,
  onChange,
}: {
  id: string;
  label: string;
  suffix: string;
  value: number;
  onChange: (value: number) => void;
}) {
  return (
    <div className="min-w-0 space-y-1">
      {/*
        Rótulo e unidade num ÚNICO nó de texto.
        O <Label> do shadcn é `display:flex`, então rótulo e unidade viravam
        dois itens flexíveis lado a lado — que não quebram linha. Em três
        colunas de ~95px, "COMPRIMENTO (mm)" transbordava por cima de "QTD.".
        Como texto corrido, a unidade desce para a segunda linha quando falta
        espaço, e o `items-end` da grade mantém os campos alinhados.
      */}
      <Label
        htmlFor={id}
        className="block text-[10px] uppercase leading-tight tracking-wide text-muted-foreground"
      >
        {label} ({suffix})
      </Label>
      <Input
        id={id}
        type="number"
        inputMode="numeric"
        min={1}
        value={value || ""}
        onChange={(e) => onChange(Number(e.target.value) || 0)}
        className="h-8 font-mono text-xs tabular-nums"
      />
    </div>
  );
}
