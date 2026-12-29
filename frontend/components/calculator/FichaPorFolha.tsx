"use client";

import { useShallow } from "zustand/react/shallow";
import { Plus, Scissors, Trash2 } from "lucide-react";

import { PadraoDaEmpresa } from "@/components/calculator/PadraoDaEmpresa";
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "@/components/ui/accordion";
import { AmostraDeCor } from "@/components/calculator/AmostraDeCor";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";

import { isCollar, isMagnet } from "@/lib/pricing/engine";
import { MAX_SIDE_PARTS, resolveSheetParams } from "@/lib/pricing/lift-off-lid";
import { isRoundSheet } from "@/lib/pricing/round-box";
import { hasLidExtra } from "@/lib/pricing/sheet-defaults";
import type { CradlePieceLine, SheetParams, SheetPieceLine, SidePart } from "@/lib/pricing/types";
import { formatCurrency } from "@/lib/rotulos";
import { cn } from "@/lib/utils";
import { materiaisParaPeca, useQuoteStore } from "@/store/useQuoteStore";

const SEM_LINHAS: SheetPieceLine[] = [];

/** Valores do seletor que não são o id de um material. */
const PADRAO = "padrao";
const SEM_PECA = "sem";

const GRUPOS = [
  { id: "base", titulo: "Base", corte: "base_cut", revestimento: "base_wrap", partes: "base_side_parts", virada: "round_base_fold_count" },
  { id: "lid", titulo: "Tampa", corte: "lid_cut", revestimento: "lid_wrap", partes: "lid_side_parts", virada: "round_lid_fold_count" },
] as const;

/** Com a tampa digitada, quem manda é a medida dela. */
const FOLGA_DA_TAMPA = { campo: "lid_extra_mm", rotulo: "Tampa: a mais que a base" } as const;

const MARGEM_DO_COLARINHO = { campo: "collar_wrap_margin_mm", rotulo: "Colarinho" } as const;

/** A caixa ímã não tem a tampa solta: as medidas dela são as da capa. */
const MARGENS_DO_IMA = [
  { campo: "base_lining_margin_mm", rotulo: "Interno da base" },
  { campo: "base_wrap_margin_mm", rotulo: "Externo da base" },
  { campo: "cover_wrap_margin_mm", rotulo: "Externo da tampa" },
  { campo: "die_cut_margin_mm", rotulo: "Corte e vinco" },
  { campo: "cover_extra_length_mm", rotulo: "Tampa: a mais na largura" },
  { campo: "cover_extra_top_mm", rotulo: "Tampa superior: a mais na profundidade" },
  { campo: "cover_extra_bottom_mm", rotulo: "Tampa inferior: a mais na profundidade" },
  { campo: "cover_gap_mm", rotulo: "Coifa (vão entre as partes)" },
  { campo: "cover_guard_reduction_mm", rotulo: "Guarda: a menos que a tampa" },
] as const;

const MARGENS_DO_LIVRO = [
  { campo: "base_lining_margin_mm", rotulo: "Interno da base" },
  { campo: "base_wrap_margin_mm", rotulo: "Externo da base" },
  { campo: "cover_wrap_margin_mm", rotulo: "Externo da tampa" },
  { campo: "die_cut_margin_mm", rotulo: "Corte e vinco" },
  { campo: "cover_extra_length_mm", rotulo: "Tampa: a mais na largura" },
  { campo: "book_extra_width_mm", rotulo: "Tampa: a mais na profundidade" },
  { campo: "cover_gap_mm", rotulo: "Coifa (vão entre as partes)" },
  { campo: "cover_guard_reduction_mm", rotulo: "Guarda: a menos que a tampa" },
] as const;

const MARGENS_DO_GAVETEIRO = [
  { campo: "base_lining_margin_mm", rotulo: "Interno da gaveta" },
  { campo: "lid_lining_margin_mm", rotulo: "Interno do gaveteiro" },
  { campo: "base_wrap_margin_mm", rotulo: "Externo da gaveta" },
  { campo: "lid_wrap_margin_mm", rotulo: "Externo do gaveteiro" },
  { campo: "die_cut_margin_mm", rotulo: "Corte e vinco" },
  { campo: "shell_extra_length_mm", rotulo: "Gaveteiro: a mais na largura" },
  { campo: "shell_extra_width_mm", rotulo: "Gaveteiro: a mais na profundidade" },
  { campo: "shell_extra_height_mm", rotulo: "Gaveteiro: a mais na altura" },
] as const;

const MARGENS_DA_REDONDA = [
  { campo: "round_base_fold_mm", rotulo: "Virada da lateral da base" },
  { campo: "round_lid_fold_mm", rotulo: "Virada da lateral da tampa" },
  { campo: "round_base_disc_margin_mm", rotulo: "Externo do fundo da base" },
  { campo: "round_lid_disc_margin_mm", rotulo: "Externo do topo da tampa" },
  { campo: "round_disc_cut_margin_mm", rotulo: "Discos: corte e vinco" },
  { campo: "round_board_overlap_mm", rotulo: "Arremate do papelão" },
  { campo: "round_wrap_overlap_mm", rotulo: "Arremate do papel" },
] as const;

const MARGENS_DA_DOBRAVEL = [
  { campo: "fold_extra_top_mm", rotulo: "Tampa superior: a mais na profundidade" },
  { campo: "fold_extra_bottom_mm", rotulo: "Tampa inferior: a mais na profundidade" },
  { campo: "fold_wrap_margin_mm", rotulo: "Externo da tampa" },
  { campo: "fold_gap_mm", rotulo: "Coifa da tampa (vão entre as partes)" },
  { campo: "fold_guard_reduction_mm", rotulo: "Guarda: a menos que a tampa" },
  { campo: "fold_side_extra_mm", rotulo: "Lateral: a mais no comprimento" },
  { campo: "fold_flap_gap_mm", rotulo: "Coifa das abas" },
  { campo: "fold_side_wrap_margin_mm", rotulo: "Revestimento das laterais" },
] as const;

/** Só a base: as três margens do documento da cesta. */
const MARGENS_DA_CESTA = [
  { campo: "base_lining_margin_mm", rotulo: "Revestimento interno" },
  { campo: "base_wrap_margin_mm", rotulo: "Revestimento externo" },
  { campo: "die_cut_margin_mm", rotulo: "Corte e vinco" },
] as const;

const MARGENS = [
  { campo: "base_lining_margin_mm", rotulo: "Interno da base" },
  { campo: "lid_lining_margin_mm", rotulo: "Interno da tampa" },
  { campo: "base_wrap_margin_mm", rotulo: "Externo da base" },
  { campo: "lid_wrap_margin_mm", rotulo: "Externo da tampa" },
  { campo: "die_cut_margin_mm", rotulo: "Corte e vinco" },
] as const;

/**
 * A ficha de materiais dos modelos cobrados por folha: cada peça, quantas cabem
 * na folha, quanto custa e de que material ela é.
 *
 * As linhas vêm do motor. Aqui não se refaz conta nenhuma.
 */
export function FichaPorFolha() {
  const { params, linhas, currency, comColarinho, comIma, livro, gaveteiro, comFolga, redonda, dobravel, cesta, updateSpec } = useQuoteStore(
    useShallow((s) => ({
      params: s.spec.sheet_params,
      // O preview primeiro: a lista responde na hora ao que se muda nela.
      linhas: (s.preview ?? s.confirmed)?.sheet_lines ?? SEM_LINHAS,
      currency: s.currency,
      comColarinho: isCollar(s.spec.box_model),
      comIma: isMagnet(s.spec.box_model),
      livro: s.spec.box_model === "rigid_book",
      gaveteiro: s.spec.box_model === "drawer",
      comFolga: hasLidExtra(s.spec.box_model),
      redonda: isRoundSheet(s.spec.box_model),
      dobravel: s.spec.box_model === "rigid_foldable",
      cesta: s.spec.box_model === "rigid_basket",
      updateSpec: s.updateSpec,
    })),
  );

  const p = resolveSheetParams(params);

  const muda = (patch: SheetParams) => updateSpec({ sheet_params: { ...params, ...patch } });

  const lista = (grupo: SheetPieceLine["group"]) => (
    <ul className="divide-y">
      {linhas
        .filter((l) => l.group === grupo)
        .map((l) => (
          <LinhaDaPeca
            key={l.key}
            linha={l}
            currency={currency}
            escolhido={params?.materials?.[l.key]}
            onMaterial={(valor) => {
              const materials = { ...params?.materials };
              if (valor === undefined) delete materials[l.key];
              else materials[l.key] = valor;
              muda({ materials });
            }}
          />
        ))}
    </ul>
  );

  const margensDoModelo = cesta
    ? MARGENS_DA_CESTA
    : dobravel
    ? MARGENS_DA_DOBRAVEL
    : redonda
    ? MARGENS_DA_REDONDA
    : livro
    ? MARGENS_DO_LIVRO
    : gaveteiro
    ? MARGENS_DO_GAVETEIRO
    : comIma
    ? MARGENS_DO_IMA.filter((m) => p.cover_parts >= 4 || m.campo !== "cover_extra_bottom_mm")
    : comColarinho && p.collar_type !== "acetate"
      ? [...MARGENS, MARGEM_DO_COLARINHO]
      : MARGENS;
  const margens = comFolga ? [...margensDoModelo, FOLGA_DA_TAMPA] : margensDoModelo;

  // Com tampa inferior o fundo da base cola nela: não há revestimento a escolher.
  const soLaterais = (comIma && p.cover_parts !== 3) || (livro && p.book_parts === 3);

  const titulo = (grupo: (typeof GRUPOS)[number]) => {
    if (gaveteiro) return grupo.id === "base" ? "Gaveta" : "Gaveteiro";

    return dobravel && grupo.id === "base" ? "Laterais" : grupo.titulo;
  };

  // O gaveteiro tem corte próprio, porque o padrão dele é outro.
  const corteDo = (grupo: (typeof GRUPOS)[number]) =>
    gaveteiro && grupo.id === "lid" ? "shell_cut" : grupo.corte;

  return (
    <section className="space-y-4">
      <header className="flex items-center gap-2">
        <Scissors className="size-4 text-brand" />
        <h2 className="text-sm font-semibold">Peças e folhas</h2>
      </header>

      {GRUPOS.filter((grupo) => !cesta || grupo.id === "base").map((grupo) => (
        <div key={grupo.id} className="space-y-3 rounded-lg border p-3">
          <h3 className="text-xs font-semibold">{titulo(grupo)}</h3>

          {/* Na ímã e no livro a tampa é uma capa de painéis: nada disto se aplica. */}
          {redonda && (
            <Escolha
              rotulo="Virada do revestimento da lateral"
              valor={String(p[grupo.virada])}
              opcoes={[
                { valor: "1", texto: "Simples" },
                { valor: "2", texto: "Em dobro" },
              ]}
              onChange={(v) => muda({ [grupo.virada]: Number(v) })}
            />
          )}

          {dobravel && grupo.id === "base" && (
            <Escolha
              rotulo="Abas das laterais"
              valor={p.fold_side}
              opcoes={[
                { valor: "board", texto: "Papelão" },
                { valor: "paper", texto: "Papel" },
              ]}
              onChange={(v) => muda({ fold_side: v === "paper" ? "paper" : "board" })}
            />
          )}

          {!redonda && !dobravel && !((comIma || livro) && grupo.id === "lid") && (
            <>
              <Escolha
                rotulo="Corte do papelão"
                valor={String(p[corteDo(grupo)])}
                opcoes={[
                  { valor: "1", texto: "1 · Cruz" },
                  { valor: "2", texto: "2 · Tira" },
                  { valor: "3", texto: "3 · Bloco" },
                ]}
                onChange={(v) => muda({ [corteDo(grupo)]: Number(v) })}
              />

              {!soLaterais && (
                <Escolha
                  rotulo="Revestimento externo"
                  valor={p[grupo.revestimento]}
                  opcoes={[
                    {
                      valor: "split",
                      texto: grupo.id === "base" || gaveteiro ? "Lateral e fundo" : "Lateral e topo",
                    },
                    { valor: "single", texto: "Peça única" },
                  ]}
                  onChange={(v) => muda({ [grupo.revestimento]: v })}
                />
              )}

              {(soLaterais || p[grupo.revestimento] === "split") && (
                <DivisaoDaTira
                  partes={params?.[grupo.partes] ?? []}
                  onChange={(partes) => muda({ [grupo.partes]: partes })}
                />
              )}
            </>
          )}

          {lista(grupo.id)}
        </div>
      ))}

      {comColarinho && (
        <div className="space-y-3 rounded-lg border p-3">
          <h3 className="text-xs font-semibold">Colarinho</h3>

          {/* Corte e revestimento só existem na bandeja com fundo. */}
          {!redonda && p.collar_type === "board" && (
            <>
              <Escolha
                rotulo="Corte do papelão"
                valor={String(p.collar_cut)}
                opcoes={[
                  { valor: "1", texto: "Em cruz" },
                  { valor: "2", texto: "Laterais em tira" },
                ]}
                onChange={(v) => muda({ collar_cut: v === "2" ? 2 : 1 })}
              />
              <Escolha
                rotulo="Revestimento"
                valor={p.collar_wrap}
                opcoes={[
                  { valor: "single", texto: "Peça única" },
                  { valor: "split", texto: "Interno e externo" },
                ]}
                onChange={(v) => muda({ collar_wrap: v === "split" ? "split" : "single" })}
              />
            </>
          )}

          {lista("collar")}
        </div>
      )}

      {linhas.some((l) => l.group === "plate") && (
        <div className="space-y-3 rounded-lg border p-3">
          <h3 className="text-xs font-semibold">Placa de elevação</h3>
          {lista("plate")}
        </div>
      )}

      {!redonda && !dobravel && (
        <Label htmlFor="compensa" className="flex items-start gap-2.5 text-xs font-normal">
          <Checkbox
            id="compensa"
            checked={p.thickness_compensation === 1}
            onCheckedChange={(v) => muda({ thickness_compensation: v === true ? 1 : 0 })}
          />
          <span className="space-y-0.5">
            <span className="block">Somar a espessura do papelão nos desenhos</span>
            <span className="block text-muted-foreground">
              Só na ficha técnica de produção. Não muda o preço.
            </span>
          </span>
        </Label>
      )}

      <Accordion type="single" collapsible>
        <AccordionItem value="margens" className="border-b-0">
          <AccordionTrigger className="py-2 text-sm">Margens (mm)</AccordionTrigger>
          <AccordionContent className="grid grid-cols-2 gap-3 pt-2">
            {margens.map(({ campo, rotulo }) => (
              <div key={campo} className="space-y-1.5">
                <Label htmlFor={campo} className="text-xs text-muted-foreground">
                  {rotulo}
                </Label>
                <Input
                  id={campo}
                  type="number"
                  inputMode="decimal"
                  min={0}
                  max={200}
                  step={0.5}
                  value={p[campo]}
                  onChange={(e) =>
                    muda({ [campo]: Math.min(200, Math.max(0, Number(e.target.value) || 0)) })
                  }
                  className="font-mono tabular-nums"
                />
              </div>
            ))}
          </AccordionContent>
        </AccordionItem>
      </Accordion>

      <PadraoDaEmpresa />
    </section>
  );
}

/** Meia volta por parte: um lado de cada e uma virada. */
const MEIA_VOLTA: SidePart = { length: 1, width: 1, margin: 1 };

/** Os nomes são os do formulário: o comprimento do documento aqui é "Largura". */
const LADOS = [
  { campo: "length", rotulo: "Largura" },
  { campo: "width", rotulo: "Profundidade" },
  { campo: "margin", rotulo: "Virada" },
] as const;

/**
 * A tira lateral em até três partes, para quando ela não cabe na folha. Em cada
 * parte a pessoa diz quantas vezes entra cada lado, como no documento.
 */
function DivisaoDaTira({
  partes,
  onChange,
}: {
  partes: SidePart[];
  onChange: (partes: SidePart[]) => void;
}) {
  if (partes.length === 0) {
    return (
      <Button
        type="button"
        variant="outline"
        size="sm"
        onClick={() => onChange([MEIA_VOLTA, MEIA_VOLTA])}
      >
        Dividir a tira lateral
      </Button>
    );
  }

  const soma = (campo: keyof SidePart) => partes.reduce((t, parte) => t + parte[campo], 0);
  const daAVolta = soma("length") === 2 && soma("width") === 2;

  return (
    <div className="space-y-2">
      <span className="text-xs text-muted-foreground">
        Partes da tira lateral: quantas vezes entra cada lado
      </span>

      {partes.map((parte, i) => (
        <div key={i} className="flex items-end gap-2">
          {LADOS.map(({ campo, rotulo }) => (
            <div key={campo} className="min-w-0 flex-1 space-y-1">
              <span className="block truncate text-xs text-muted-foreground">{rotulo}</span>
              <Select
                value={String(parte[campo])}
                onValueChange={(v) =>
                  onChange(partes.map((x, j) => (j === i ? { ...x, [campo]: Number(v) } : x)))
                }
              >
                <SelectTrigger
                  className="h-8 w-full text-xs"
                  aria-label={`Parte ${i + 1}: ${rotulo}`}
                >
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {/* Texto, e não número: o 0 numérico aparece em branco no campo. */}
                  {["0", "1", "2"].map((n) => (
                    <SelectItem key={n} value={n}>
                      {n}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          ))}

          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="size-8 shrink-0 text-muted-foreground hover:text-destructive"
            onClick={() => onChange(partes.filter((_, j) => j !== i))}
            aria-label={`Remover parte ${i + 1}`}
          >
            <Trash2 className="size-3.5" />
          </Button>
        </div>
      ))}

      {!daAVolta && (
        <p className="text-xs text-destructive">
          Para dar a volta na caixa, as partes precisam somar 2 larguras e 2 profundidades.
        </p>
      )}

      <div className="flex flex-wrap gap-2">
        {partes.length < MAX_SIDE_PARTS && (
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="gap-1.5"
            onClick={() => onChange([...partes, { length: 0, width: 0, margin: 1 }])}
          >
            <Plus className="size-3.5 text-brand" />
            Parte
          </Button>
        )}
        <Button type="button" variant="ghost" size="sm" onClick={() => onChange([])}>
          Voltar à tira inteira
        </Button>
      </div>
    </div>
  );
}

function Escolha({
  rotulo,
  valor,
  opcoes,
  onChange,
}: {
  rotulo: string;
  valor: string;
  opcoes: { valor: string; texto: string }[];
  onChange: (valor: string) => void;
}) {
  return (
    <div className="space-y-1.5">
      <span className="text-xs text-muted-foreground">{rotulo}</span>
      <ToggleGroup
        type="single"
        size="sm"
        variant="outline"
        value={valor}
        onValueChange={(v) => v && onChange(v)}
        className="w-full"
        aria-label={rotulo}
      >
        {opcoes.map((o) => (
          <ToggleGroupItem key={o.valor} value={o.valor} className="flex-1 text-xs">
            {o.texto}
          </ToggleGroupItem>
        ))}
      </ToggleGroup>
    </div>
  );
}

function LinhaDaPeca({
  linha,
  currency,
  escolhido,
  onMaterial,
}: {
  linha: SheetPieceLine;
  currency: string;
  /** undefined = o padrão da caixa; null = a pessoa tirou a peça. */
  escolhido: number | null | undefined;
  onMaterial: (valor: number | null | undefined) => void;
}) {
  const materiais = useQuoteStore((s) => s.materials);
  const elegiveis = materiaisParaPeca(
    materiais,
    linha.role === "structure" ? "structure" : "wrap",
  );

  // "Base — papelão" já está debaixo do título Base.
  const nome = linha.name.replace(/^.*— /, "");

  return (
    <li className="space-y-1.5 py-2.5 last:pb-0">
      <div className="flex items-baseline justify-between gap-2 text-xs">
        <span className="font-medium first-letter:uppercase">
          {nome}
          {linha.quantity > 1 && ` (${linha.quantity} por caixa)`}
        </span>
        <span className="font-mono tabular-nums">
          {linha.priced ? formatCurrency(linha.cost_per_box, currency, 4) : "—"}
        </span>
      </div>

      <p
        className={cn(
          "text-xs text-muted-foreground",
          linha.priced && !linha.fits && "text-destructive",
        )}
      >
        <span className="font-mono tabular-nums">
          {linha.length_mm} × {linha.width_mm} mm
        </span>
        {" · "}
        {situacao(linha, escolhido)}
      </p>

      <Select
        value={escolhido === undefined ? PADRAO : escolhido === null ? SEM_PECA : String(escolhido)}
        onValueChange={(v) =>
          onMaterial(v === PADRAO ? undefined : v === SEM_PECA ? null : Number(v))
        }
      >
        <SelectTrigger className="h-8 w-full text-xs" aria-label={`Material: ${linha.name}`}>
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value={PADRAO}>
            {rotuloDoPadrao(linha)}
          </SelectItem>
          {elegiveis.map((m) => (
            <SelectItem key={m.id} value={String(m.id)}>
              <AmostraDeCor material={m} />
            </SelectItem>
          ))}
          <SelectItem value={SEM_PECA}>Sem esta peça</SelectItem>
        </SelectContent>
      </Select>
    </li>
  );
}

/** Peças que não são papelão nem revestimento: sem material escolhido, não entram no preço. */
const SEM_PADRAO: Partial<Record<SheetPieceLine["key"], string>> = {
  collar_acetate: "o acetato",
  fold_tape: "a fita dupla face",
};

function rotuloDoPadrao(linha: SheetPieceLine): string {
  if (linha.role === "structure") return "Matéria-prima da caixa";
  if (SEM_PADRAO[linha.key]) return `Escolha ${SEM_PADRAO[linha.key]}`;

  return linha.group === "collar" ? "Revestimento do colarinho" : "Revestimento da caixa";
}

export function situacao(
  linha: SheetPieceLine | CradlePieceLine,
  escolhido: number | null | undefined,
): string {
  if (!linha.priced) {
    const semPadrao = linha.group === "cradle" ? undefined : SEM_PADRAO[linha.key];
    if (semPadrao && escolhido === undefined) return `fora do preço: escolha ${semPadrao}`;

    return escolhido === null
      ? "fora da caixa"
      : "não cobrada: adicione um revestimento na lista de materiais";
  }

  if (linha.by_area) return "cobrada por área: cadastre a medida da folha do material";
  if (!linha.fits) {
    return linha.key === "base_side" || linha.key === "lid_side"
      ? "maior que a folha: cobrada uma folha inteira. Divida a tira lateral acima"
      : "maior que a folha: cobrada uma folha inteira";
  }

  return `${linha.per_sheet} por folha${linha.rotated ? " (girada)" : ""} · ${linha.sheets} ${
    linha.sheets === 1 ? "folha" : "folhas"
  } no pedido`;
}
