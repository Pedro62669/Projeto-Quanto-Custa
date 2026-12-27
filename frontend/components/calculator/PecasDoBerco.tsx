"use client";

import { useShallow } from "zustand/react/shallow";

import { situacao } from "@/components/calculator/FichaPorFolha";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { CRADLE_MARGIN_MM, cradleMaterialSlots } from "@/lib/pricing/cradle-pieces";
import type { CradleLayout, CradlePieceLine } from "@/lib/pricing/types";
import { formatCurrency } from "@/lib/rotulos";
import { cn } from "@/lib/utils";
import { materiaisParaPapel, materiaisParaPeca, useQuoteStore } from "@/store/useQuoteStore";

const SEM_LINHAS: CradlePieceLine[] = [];

/** Valores do seletor que não são o id de um material. */
const PADRAO = "padrao";
const SEM_PECA = "sem";

/**
 * O berço desenhado, peça a peça: medida, quantas cabem na folha, custo e
 * material. As linhas vêm do motor; aqui não se refaz conta nenhuma.
 */
export function PecasDoBerco() {
  const { layout, linhas, currency, materiais, dePapel, updateSpec } = useQuoteStore(
    useShallow((s) => ({
      layout: s.spec.cradle_layout,
      linhas: (s.preview ?? s.confirmed)?.cradle_lines ?? SEM_LINHAS,
      currency: s.currency,
      materiais: s.materials,
      dePapel: s.spec.cradle_type !== "board_niche",
      updateSpec: s.updateSpec,
    })),
  );

  if (!layout || linhas.length === 0) return null;

  const vagas = cradleMaterialSlots(layout);
  const muda = (patch: Partial<CradleLayout>) =>
    updateSpec({ cradle_layout: { ...layout, ...patch } });

  /** `base_board` ou `niche_2_lining`: de quem é a peça e qual dos dois materiais. */
  const mudaMaterial = (chave: string, valor: number | null | undefined) => {
    const [dono, numero, papel] = chave.startsWith("base_")
      ? ["base", 0, chave.slice(5)]
      : ["niche", Number(chave.split("_")[1]), chave.split("_")[2]];

    if (dono === "base") {
      muda({ [`base_${papel}_material_id`]: valor });
    } else {
      muda({
        niches: layout.niches.map((n, i) =>
          i === Number(numero) - 1 ? { ...n, [`${papel}_material_id`]: valor } : n,
        ),
      });
    }
  };

  const doPapelao = materiaisParaPapel(materiais, "cradle").filter((m) => m.cost_per_m2 !== null);
  const doForro = materiaisParaPeca(materiais, "wrap");

  // Um seletor por material: no nicho redondo, disco e lateral saem do mesmo.
  const grupos = [...new Set(linhas.map((l) => l.material_key))].map((chave) => ({
    chave,
    pecas: linhas.filter((l) => l.material_key === chave),
  }));

  return (
    <div className="space-y-2 border-t pt-3">
      <p className="text-xs font-medium">Peças do berço</p>

      <ul className="divide-y">
        {grupos.map(({ chave, pecas }) => {
          const vaga = vagas[chave];
          const escolhido = vaga?.id;
          const opcoes = vaga?.board ? doPapelao : doForro;

          return (
            <li key={chave} className="space-y-1.5 py-2.5 last:pb-0">
              {pecas.map((l) => (
                <div key={l.key}>
                  <div className="flex items-baseline justify-between gap-2 text-xs">
                    <span className="font-medium">{l.name}</span>
                    <span className="font-mono tabular-nums">
                      {l.priced ? formatCurrency(l.cost_per_box, currency, 4) : "—"}
                    </span>
                  </div>
                  <p
                    className={cn(
                      "text-xs text-muted-foreground",
                      l.priced && !l.fits && "text-destructive",
                    )}
                  >
                    <span className="font-mono tabular-nums">
                      {l.length_mm} × {l.width_mm} mm
                    </span>
                    {" · "}
                    {situacao(l, escolhido)}
                  </p>
                </div>
              ))}

              <Select
                value={
                  escolhido === undefined
                    ? PADRAO
                    : escolhido === null
                      ? SEM_PECA
                      : String(escolhido)
                }
                onValueChange={(v) =>
                  mudaMaterial(chave, v === PADRAO ? undefined : v === SEM_PECA ? null : Number(v))
                }
              >
                <SelectTrigger
                  className="h-8 w-full text-xs"
                  aria-label={`Material: ${pecas[0].name}`}
                >
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={PADRAO}>
                    {vaga?.board ? "Material do berço" : "Revestimento da caixa"}
                  </SelectItem>
                  {opcoes.map((m) => (
                    <SelectItem key={m.id} value={String(m.id)}>
                      {m.name}
                    </SelectItem>
                  ))}
                  <SelectItem value={SEM_PECA}>Sem esta peça</SelectItem>
                </SelectContent>
              </Select>
            </li>
          );
        })}
      </ul>

      <div className="grid grid-cols-2 gap-2">
        <Margem
          id="cradle-cut-margin"
          rotulo={dePapel ? "Aba (mm)" : "Corte e vinco (mm)"}
          valor={layout.cut_margin_mm}
          onChange={(cut_margin_mm) => muda({ cut_margin_mm })}
        />
        {!dePapel && (
          <Margem
            id="cradle-lining-margin"
            rotulo="Virada do forro (mm)"
            valor={layout.lining_margin_mm}
            onChange={(lining_margin_mm) => muda({ lining_margin_mm })}
          />
        )}
      </div>
    </div>
  );
}

function Margem({
  id,
  rotulo,
  valor,
  onChange,
}: {
  id: string;
  rotulo: string;
  valor: number | null | undefined;
  onChange: (valor: number) => void;
}) {
  return (
    <div className="space-y-1">
      <Label htmlFor={id} className="text-xs font-normal text-muted-foreground">
        {rotulo}
      </Label>
      <Input
        id={id}
        type="number"
        inputMode="decimal"
        min={0}
        max={200}
        step={0.5}
        className="h-8 font-mono text-xs tabular-nums"
        value={valor ?? CRADLE_MARGIN_MM}
        onChange={(e) => onChange(Math.min(200, Math.max(0, Number(e.target.value) || 0)))}
      />
    </div>
  );
}
