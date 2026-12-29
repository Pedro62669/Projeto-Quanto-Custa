"use client";

import { useState } from "react";
import { useShallow } from "zustand/react/shallow";
import { ListPlus, Plus, Trash2 } from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { hasSeparateLid, isCollar, isRigid, usesSheetPieces } from "@/lib/pricing/engine";
import type {
  BoxModel,
  ExtraLine,
  ExtraLineGroup,
  ExtraLineKind,
  ExtraLineResult,
  ExtraModel,
  ExtraModelType,
} from "@/lib/pricing/types";
import { formatCurrency } from "@/lib/rotulos";
import { cn } from "@/lib/utils";
import { materiaisParaDigitada, novoId, useQuoteStore } from "@/store/useQuoteStore";

const SEM_LINHAS: ExtraLine[] = [];
const SEM_RESULTADO: ExtraLineResult[] = [];

/** Teto do backend (SimulateQuoteRequest). */
const MAX_LINHAS = 60;

/** Margem dos modelos prontos no exemplo do documento: 1,5 cm. */
const MARGEM_MM = 15;

const GRUPOS: { id: ExtraLineGroup; titulo: string; tipos: ExtraLineKind[] }[] = [
  { id: "base", titulo: "Base", tipos: [] },
  { id: "lid", titulo: "Tampa", tipos: ["print", "lamination"] },
  { id: "collar", titulo: "Colarinho", tipos: [] },
  { id: "plate", titulo: "Placa de elevação", tipos: ["print", "lamination"] },
  { id: "message", titulo: "Mensagem", tipos: ["paper", "print", "lamination"] },
  { id: "other", titulo: "Outros", tipos: [] },
  { id: "packaging", titulo: "Embalagens", tipos: [] },
  { id: "cradle", titulo: "Berço", tipos: [] },
];

const TIPOS: Record<Exclude<ExtraLineKind, "other">, string> = {
  paper: "Papel",
  print: "Impressão",
  lamination: "Laminação para impressão",
};

/** Os modelos prontos do documento, com o nome que a margem tem em cada um. */
const MODELOS: Record<ExtraModelType, { nome: string; margem: string }> = {
  paper_base: { nome: "Base de papel", margem: "Aba" },
  board_cut_1: { nome: "Base de papelão, corte 1", margem: "Espaçamento" },
  board_cut_2: { nome: "Base de papelão, corte 2", margem: "Espaçamento" },
  lining_cut_1: { nome: "Revestimento interno, corte 1", margem: "Virada" },
  lining_cut_2: { nome: "Revestimento interno, corte 2", margem: "Virada" },
  outer_wrap: { nome: "Revestimento externo", margem: "Arremate lateral" },
};

const EM_BRANCO = "blank";

/** A cesta não tem tampa nem mensagem; colarinho e placa, só onde existem. */
function valeNoModelo(grupo: ExtraLineGroup, modelo: BoxModel): boolean {
  const cesta = modelo === "rigid_basket";

  if (grupo === "message") return !cesta;
  if (grupo === "lid") return !cesta && (isRigid(modelo) || hasSeparateLid(modelo));
  if (grupo === "collar") return isCollar(modelo);
  if (grupo === "plate") return usesSheetPieces(modelo);

  return true;
}

/**
 * As linhas que a pessoa acrescenta à ficha: mensagem, embalagens, fitas e os
 * "Outros campos" de cada grupo. O custo sai do cadastro do material e a conta
 * é do motor; aqui só se digita.
 */
export function ItensDigitados() {
  const { modelo, itens, resultado, currency, updateSpec } = useQuoteStore(
    useShallow((s) => ({
      modelo: s.spec.box_model,
      itens: s.spec.extra_lines ?? SEM_LINHAS,
      resultado: (s.preview ?? s.confirmed)?.extra_lines ?? SEM_RESULTADO,
      currency: s.currency,
      updateSpec: s.updateSpec,
    })),
  );

  const grava = (extra_lines: ExtraLine[]) => updateSpec({ extra_lines });

  const adiciona = (grupo: (typeof GRUPOS)[number]) =>
    grava([
      ...itens,
      {
        id: novoId(),
        group: grupo.id,
        kind: grupo.id === "message" ? "paper" : "other",
        name: "",
        material_id: null,
        length_mm: null,
        width_mm: null,
        quantity: 1,
        model: null,
      },
    ]);

  return (
    <section className="space-y-3">
      <header className="flex items-center gap-2">
        <ListPlus className="size-4 text-brand" />
        <h2 className="text-sm font-semibold">Outros itens</h2>
      </header>

      <p className="text-xs text-muted-foreground">
        Mensagem, impressão, fitas, plástico bolha, caixa de envio e o que mais entrar na caixa.
      </p>

      {/* Trocar de modelo não some com o que foi digitado: o grupo com item fica. */}
      {GRUPOS.filter((g) => itens.some((l) => l.group === g.id)).map((grupo) => (
        <div key={grupo.id} className="rounded-lg border p-3">
          <h3 className="text-xs font-semibold">{grupo.titulo}</h3>
          <ul className="divide-y">
            {itens
              .filter((l) => l.group === grupo.id)
              .map((l) => (
                <Item
                  key={l.id}
                  linha={l}
                  tipos={grupo.tipos}
                  resultado={resultado.find((r) => r.id === l.id)}
                  currency={currency}
                  onChange={(patch) =>
                    grava(itens.map((x) => (x.id === l.id ? { ...x, ...patch } : x)))
                  }
                  onRemove={() => grava(itens.filter((x) => x.id !== l.id))}
                />
              ))}
          </ul>
        </div>
      ))}

      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="gap-1.5"
            disabled={itens.length >= MAX_LINHAS}
          >
            <Plus className="size-3.5 text-brand" />
            Adicionar item
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start">
          {GRUPOS.filter((g) => valeNoModelo(g.id, modelo)).map((g) => (
            <DropdownMenuItem key={g.id} onSelect={() => adiciona(g)}>
              {g.titulo}
            </DropdownMenuItem>
          ))}
        </DropdownMenuContent>
      </DropdownMenu>
    </section>
  );
}

function Item({
  linha,
  tipos,
  resultado,
  currency,
  onChange,
  onRemove,
}: {
  linha: ExtraLine;
  tipos: ExtraLineKind[];
  resultado: ExtraLineResult | undefined;
  currency: string;
  onChange: (patch: Partial<ExtraLine>) => void;
  onRemove: () => void;
}) {
  const materiais = useQuoteStore((s) => s.materials);
  const { model } = linha;

  const escolheTipo = (valor: string) => {
    if (valor in TIPOS) {
      onChange({ kind: valor as ExtraLineKind, model: null });
      return;
    }

    // O nome acompanha o modelo enquanto a pessoa não escreve o dela.
    const nomes = Object.values(MODELOS).map((m) => m.nome);
    const livre = !linha.name || nomes.includes(linha.name);

    if (valor === EM_BRANCO) {
      onChange({ kind: "other", model: null, ...(livre && { name: "" }) });
      return;
    }

    const type = valor as ExtraModelType;

    onChange({
      kind: "other",
      ...(livre && { name: MODELOS[type].nome }),
      model: {
        length_mm: null,
        width_mm: null,
        height_mm: null,
        margin_mm: MARGEM_MM,
        ...model,
        type,
        ...(type === "outer_wrap" && {
          top_mm: model?.top_mm ?? MARGEM_MM,
          bottom_mm: model?.bottom_mm ?? MARGEM_MM,
          times_length: model?.times_length ?? 2,
          times_width: model?.times_width ?? 2,
        }),
      },
    });
  };

  const mudaModelo = (patch: Partial<ExtraModel>) =>
    model && onChange({ model: { ...model, ...patch } });

  return (
    <li className="space-y-2 py-3 last:pb-0">
      <div className="flex items-center gap-2">
        <Select
          value={linha.kind !== "other" ? linha.kind : (model?.type ?? EM_BRANCO)}
          onValueChange={escolheTipo}
        >
          <SelectTrigger className="h-8 min-w-0 flex-1 text-xs" aria-label="Tipo do item">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {tipos.map((t) => (
              <SelectItem key={t} value={t}>
                {TIPOS[t as keyof typeof TIPOS]}
              </SelectItem>
            ))}
            <SelectItem value={EM_BRANCO}>Item em branco</SelectItem>
            {(Object.keys(MODELOS) as ExtraModelType[]).map((t) => (
              <SelectItem key={t} value={t}>
                {MODELOS[t].nome}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>

        <Button
          type="button"
          variant="ghost"
          size="icon"
          className="size-8 shrink-0 text-muted-foreground hover:text-destructive"
          onClick={onRemove}
          aria-label={`Remover ${resultado?.name ?? "item"}`}
        >
          <Trash2 className="size-3.5" />
        </Button>
      </div>

      {linha.kind === "other" && (
        <Input
          className="h-8 text-xs"
          placeholder="Descrição"
          aria-label="Descrição do item"
          maxLength={120}
          value={linha.name ?? ""}
          onChange={(e) => onChange({ name: e.target.value })}
        />
      )}

      <Select
        value={linha.material_id === null ? "" : String(linha.material_id)}
        onValueChange={(v) => onChange({ material_id: Number(v) })}
      >
        <SelectTrigger className="h-8 w-full text-xs" aria-label="Material do item">
          <SelectValue placeholder="Escolha o material" />
        </SelectTrigger>
        <SelectContent>
          {materiaisParaDigitada(materiais).map((m) => (
            <SelectItem key={m.id} value={String(m.id)}>
              {m.name}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>

      <div className="grid grid-cols-3 gap-2">
        {model ? (
          <>
            <Numero rotulo="Comprimento" valor={model.length_mm} max={3000} onChange={(length_mm) => mudaModelo({ length_mm })} />
            <Numero rotulo="Largura" valor={model.width_mm} max={3000} onChange={(width_mm) => mudaModelo({ width_mm })} />
            <Numero rotulo="Altura" valor={model.height_mm} max={3000} onChange={(height_mm) => mudaModelo({ height_mm })} />
            <Numero rotulo={MODELOS[model.type].margem} valor={model.margin_mm ?? null} max={200} onChange={(margin_mm) => mudaModelo({ margin_mm })} />
            {model.type === "outer_wrap" && (
              <>
                <Numero rotulo="Virada superior" valor={model.top_mm ?? null} max={200} onChange={(top_mm) => mudaModelo({ top_mm })} />
                <Numero rotulo="Virada inferior" valor={model.bottom_mm ?? null} max={200} onChange={(bottom_mm) => mudaModelo({ bottom_mm })} />
                <Vezes rotulo="Comprimento ×" valor={model.times_length ?? 0} onChange={(times_length) => mudaModelo({ times_length })} />
                <Vezes rotulo="Largura ×" valor={model.times_width ?? 0} onChange={(times_width) => mudaModelo({ times_width })} />
              </>
            )}
          </>
        ) : (
          <>
            <Numero rotulo="Comprimento" valor={linha.length_mm} max={5000} onChange={(length_mm) => onChange({ length_mm })} />
            <Numero rotulo="Largura" valor={linha.width_mm} max={5000} onChange={(width_mm) => onChange({ width_mm })} />
          </>
        )}
        <Numero rotulo="Qtd. por caixa" valor={linha.quantity} max={10000} onChange={(q) => onChange({ quantity: q ?? 0 })} />
      </div>

      {resultado && (
        <div className="flex items-baseline justify-between gap-2 text-xs">
          <span
            className={cn(
              "text-muted-foreground",
              (!resultado.fits || !resultado.priced) && "text-destructive",
            )}
          >
            {resultado.length_mm !== null && (
              <span className="font-mono tabular-nums">
                {resultado.length_mm} × {resultado.width_mm} mm ·{" "}
              </span>
            )}
            {situacao(linha, resultado)}
          </span>
          <span className="font-mono tabular-nums">
            {resultado.priced ? formatCurrency(resultado.cost_per_box, currency, 4) : "—"}
          </span>
        </div>
      )}
    </li>
  );
}

function situacao(linha: ExtraLine, r: ExtraLineResult): string {
  if (linha.quantity < 0.01) return "informe a quantidade";
  if (r.missing === "material") return "fora do preço: escolha o material";
  if (r.missing === "size") return "fora do preço: informe as medidas em mm";
  if (r.by_area) return "cobrado por área: cadastre a medida da folha do material";
  if (r.per_sheet === null) return "cobrado por unidade";
  if (!r.fits) return "maior que a folha: cobrada uma folha inteira";

  return `${r.per_sheet} por folha${r.rotated ? " (girado)" : ""} · ${r.sheets} ${
    r.sheets === 1 ? "folha" : "folhas"
  } no pedido`;
}

/** "0,05" e "0.05" valem igual. Vazio ou incompleto = null. */
function le(texto: string): number | null {
  const n = Number(texto.replace(",", "."));

  return texto.trim() === "" || !Number.isFinite(n) ? null : n;
}

/** Aceita vírgula e campo vazio, que o tipo "number" do navegador não preserva. */
function Numero({
  rotulo,
  valor,
  max,
  onChange,
}: {
  rotulo: string;
  valor: number | null;
  max: number;
  onChange: (valor: number | null) => void;
}) {
  const [texto, setTexto] = useState("");
  // O que foi digitado fica como está enquanto disser o mesmo número.
  const mostrado =
    (le(texto) ?? 0) === (valor ?? 0) ? texto : String(valor ?? "").replace(".", ",");

  return (
    <label className="space-y-1">
      <span className="block truncate text-xs text-muted-foreground" title={rotulo}>
        {rotulo}
      </span>
      <Input
        inputMode="decimal"
        className="h-8 font-mono text-xs tabular-nums"
        value={mostrado}
        onChange={(e) => {
          const novo = e.target.value.replace(/[^\d.,]/g, "");
          const n = le(novo);
          setTexto(novo);
          onChange(n === null ? null : Math.min(n, max));
        }}
      />
    </label>
  );
}

function Vezes({
  rotulo,
  valor,
  onChange,
}: {
  rotulo: string;
  valor: number;
  onChange: (valor: number) => void;
}) {
  return (
    <div className="space-y-1">
      <span className="block truncate text-xs text-muted-foreground">{rotulo}</span>
      <Select value={String(valor)} onValueChange={(v) => onChange(Number(v))}>
        <SelectTrigger className="h-8 w-full text-xs" aria-label={rotulo}>
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {["0", "1", "2"].map((n) => (
            <SelectItem key={n} value={n}>
              {n}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}
