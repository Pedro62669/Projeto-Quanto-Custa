/**
 * As peças da caixa ímã (documento 3.8.1.2, grupos 1 e 2).
 *
 * ⚠️ Espelha MagnetBoxPieces.php — ver lá os códigos. Fórmulas AO PÉ DA LETRA:
 * não "consertar" sem combinar com o dono do produto.
 */

import { basePiecesAlone, resolveSheetParams } from "./lift-off-lid";
import { round } from "./round";
import type { SheetParams, SheetPiece, SheetPieceKey } from "./types";

/** As medidas da capa, em mm. Painel que a variação não tem vale zero. */
export interface MagnetCover {
  length: number;
  closure: number;
  top: number;
  spine: number;
  bottom: number;
  front: number;
}

/** O fecho do exemplo do documento, que o exige mas não lhe dá padrão. */
const CLOSURE_MM = 30;

export function magnetCover(
  k1: number,
  k3: number,
  k2: number,
  params?: SheetParams | null,
): MagnetCover {
  const p = resolveSheetParams(params);

  const fecho = Math.min(CLOSURE_MM, k3);
  const kl1 = params?.cover_spine_mm ?? k3;

  if (kl1 > k3) {
    throw new Error(
      `A lombada (${round(kl1, 1)} mm) não pode ser maior que a altura da caixa (${round(k3, 1)} mm).`,
    );
  }

  const rct = k1 + p.cover_extra_length_mm;

  if (p.cover_guard_reduction_mm >= rct) {
    throw new Error(
      `A redução da guarda (${round(p.cover_guard_reduction_mm, 1)} mm) não pode ser maior que a ` +
        `tampa (${round(rct, 1)} mm).`,
    );
  }

  return {
    length: rct,
    closure: params?.cover_closure_mm ?? fecho,
    top: k2 + p.cover_extra_top_mm,
    spine: kl1,
    bottom: p.cover_parts >= 4 ? k2 + p.cover_extra_bottom_mm : 0,
    front: p.cover_parts >= 5 ? (params?.cover_front_mm ?? fecho) : 0,
  };
}

/**
 * B1 a B13. O revestimento do fundo e o único (K12) só existem na capa sem tampa
 * inferior: nas outras o fundo cola nela, e só as laterais são revestidas.
 */
export function magnetBasePieces(
  k1: number,
  k3: number,
  k2: number,
  temFundo: boolean,
  params?: SheetParams | null,
): SheetPiece[] {
  return basePiecesAlone(k1, k3, k2, temFundo ? params : { ...params, base_wrap: "split" }).filter(
    (x) => temFundo || x.key !== "base_bottom",
  );
}

export function magnetBoxPieces(
  k1: number,
  k3: number,
  k2: number,
  params?: SheetParams | null,
): SheetPiece[] {
  const p = resolveSheetParams(params);
  const c = magnetCover(k1, k3, k2, params);
  const k9 = p.cover_wrap_margin_mm;
  const k10 = p.cover_gap_mm;

  const peca = (
    key: SheetPieceKey,
    role: SheetPiece["role"],
    nome: string,
    length_mm: number,
    width_mm: number,
  ): SheetPiece => ({
    key,
    group: "lid",
    role,
    name: `Tampa — ${nome}`,
    length_mm,
    width_mm,
    quantity: 1,
  });

  // Cada parte além da primeira traz mais uma coifa.
  const aberta = c.closure + c.top + c.spine + c.bottom + c.front + k10 * (p.cover_parts - 1);

  return [
    ...magnetBasePieces(k1, k3, k2, p.cover_parts === 3, params),
    peca("cover_closure_board", "structure", "fecho superior", c.length, c.closure),
    peca("cover_top_board", "structure", "tampa superior", c.length, c.top),
    peca("cover_spine_board", "structure", "lombada", c.length, c.spine),
    ...(p.cover_parts >= 4
      ? [peca("cover_bottom_board", "structure", "tampa inferior", c.length, c.bottom)]
      : []),
    ...(p.cover_parts >= 5
      ? [peca("cover_front_board", "structure", "fecho inferior", c.length, c.front)]
      : []),
    peca("cover_wrap", "wrap", "revestimento externo", c.length + 2 * k9, aberta + 2 * k9),
    // RE3 e RE4: a guarda vai até a lombada nas três variações.
    peca("cover_guard", "lining", "guarda", c.length - p.cover_guard_reduction_mm, c.closure + c.top + c.spine + 2 * k10),
  ];
}
