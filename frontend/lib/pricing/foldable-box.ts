/**
 * As peças da caixa dobrável (documento 3.8.1.5, grupos 1 e 2).
 *
 * ⚠️ Espelha FoldableBoxPieces.php — ver lá os códigos. Fórmulas AO PÉ DA LETRA:
 * não "consertar" sem combinar com o dono do produto.
 */

import { resolveSheetParams } from "./lift-off-lid";
import { round } from "./round";
import type { SheetParams, SheetPiece, SheetPieceKey } from "./types";

/** O fecho superior do exemplo do documento, que o exige sem dar padrão. */
const CLOSURE_MM = 30;

/** K4, K5 e K13, em mm. */
export interface FoldableMeasures {
  closure: number;
  front: number;
  flap: number;
}

/** As medidas sem recusa: a aba pode dar zero numa caixa muito rasa. */
export function foldableMeasures(
  k3: number,
  k2: number,
  params?: SheetParams | null,
): FoldableMeasures {
  const closure = params?.fold_closure_mm ?? Math.min(CLOSURE_MM, k3);

  return {
    closure,
    // Sem K5 informado, os dois fechos juntos cobrem a frente.
    front: params?.fold_front_mm ?? Math.max(k3 - closure, 0),
    // K13: K2 ÷ 3, arredondado para baixo no CENTÍMETRO.
    flap: params?.fold_flap_mm ?? Math.floor(k2 / 30) * 10,
  };
}

export function foldableBoxPieces(
  k1: number,
  k3: number,
  k2: number,
  params?: SheetParams | null,
): SheetPiece[] {
  const p = resolveSheetParams(params);
  const { closure: k4, front: k5, flap: k13 } = foldableMeasures(k3, k2, params);
  const k9 = p.fold_wrap_margin_mm;
  const k11 = p.fold_guard_reduction_mm;
  const k12 = p.fold_side_extra_mm;
  const k14 = p.fold_flap_gap_mm;
  const k15 = p.fold_side_wrap_margin_mm;
  const papelao = p.fold_side === "board";

  if (k13 <= 0) {
    throw new Error(
      `Com ${round(k2, 1)} mm de profundidade a aba da lateral daria zero. Informe a medida da aba.`,
    );
  }

  if (k11 >= k1) {
    throw new Error(
      `A redução da guarda (${round(k11, 1)} mm) não pode ser maior que a tampa (${round(k1, 1)} mm).`,
    );
  }

  const d = Math.sqrt(k13 ** 2 + k3 ** 2);
  const b2 = k13 - (k14 * d) / (2 * k3);
  const b3 = k3 - (k14 * d) / (2 * k13);

  if (papelao && (b2 <= 0 || b3 <= 0)) {
    throw new Error(
      `A coifa das abas (${round(k14, 1)} mm) não deixa papelão na aba da lateral ` +
        `(${round(k13, 1)} × ${round(k3, 1)} mm). Diminua a coifa ou aumente a aba.`,
    );
  }

  const peca = (
    key: SheetPieceKey,
    group: "base" | "lid",
    role: SheetPiece["role"],
    nome: string,
    quantity: number,
    length_mm: number,
    width_mm: number,
  ): SheetPiece => ({
    key,
    group,
    role,
    name: `${group === "base" ? "Laterais" : "Tampa"} — ${nome}`,
    length_mm,
    width_mm,
    quantity,
  });

  const b8 = k2 + p.fold_extra_top_mm;
  const b9 = k2 + p.fold_extra_bottom_mm;
  // As quatro coifas entram mesmo sem fecho inferior: é a fórmula.
  const aberta = k4 + b8 + k3 + b9 + k5 + 4 * p.fold_gap_mm;

  return [
    peca("fold_side_board", "base", "structure", "papelão", 2, k2 + k12, k3),
    ...(papelao
      ? [
          // Cada retângulo é cortado na diagonal e rende dois triângulos.
          peca("fold_flap_board", "base", "structure", "abas, papelão", 4, b2, b3),
          peca("fold_side_wrap", "base", "wrap", "revestimento", 2, 2 * k13 + k2 + 2 * k12 + 2 * k14 + 2 * k15, 2 * (k3 + k15)),
        ]
      : [
          peca("fold_side_wrap", "base", "wrap", "revestimento 1", 2, k2 + k12 + 2 * k15, k3 + 2 * k15),
          peca("fold_side_paper", "base", "wrap", "revestimento 2, com as abas", 2, k2 + k12 + 2 * k13, k3 + k15),
        ]),
    peca("fold_tape", "base", "wrap", "fita dupla face das abas", 4, k13, k3),

    peca("cover_closure_board", "lid", "structure", "fecho superior", 1, k1, k4),
    peca("cover_top_board", "lid", "structure", "tampa superior", 1, k1, b8),
    peca("cover_spine_board", "lid", "structure", "lombada", 1, k1, k3),
    peca("cover_bottom_board", "lid", "structure", "tampa inferior", 1, k1, b9),
    ...(k5 > 0 ? [peca("cover_front_board", "lid", "structure", "fecho inferior", 1, k1, k5)] : []),
    peca("cover_wrap", "lid", "wrap", "revestimento externo", 1, k1 + 2 * k9, aberta + 2 * k9),
    // B13: aqui a guarda cobre a capa inteira, e a redução vale nos dois lados.
    peca("cover_guard", "lid", "lining", "guarda", 1, k1 - k11, aberta - k11),
  ];
}
