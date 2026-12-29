/**
 * As peças da caixa livro (documento 3.8.1.1, grupos 1 e 2).
 *
 * ⚠️ Espelha BookBoxPieces.php — ver lá os códigos. Fórmulas AO PÉ DA LETRA: não
 * "consertar" sem combinar com o dono do produto.
 */

import { resolveSheetParams } from "./lift-off-lid";
import { magnetBasePieces, magnetCover } from "./magnet-box";
import type { SheetParams, SheetPiece, SheetPieceKey } from "./types";

export function bookBoxPieces(
  k1: number,
  k3: number,
  k2: number,
  params?: SheetParams | null,
): SheetPiece[] {
  const p = resolveSheetParams(params);
  const k9 = p.cover_wrap_margin_mm;
  const k10 = p.cover_gap_mm;
  const comInferior = p.book_parts === 3;

  // RCT e KL1, com as mesmas recusas da ímã.
  const { length: rct, spine: kl1 } = magnetCover(k1, k3, k2, params);
  const rlt = k2 + p.book_extra_width_mm;

  const peca = (
    key: SheetPieceKey,
    role: SheetPiece["role"],
    nome: string,
    length_mm: number,
    width_mm: number,
    quantity = 1,
  ): SheetPiece => ({ key, group: "lid", role, name: `Tampa — ${nome}`, length_mm, width_mm, quantity });

  return [
    ...magnetBasePieces(k1, k3, k2, !comInferior, params),
    comInferior
      ? peca("cover_top_board", "structure", "superior e inferior", rct, rlt, 2)
      : peca("cover_top_board", "structure", "tampa superior", rct, rlt),
    peca("cover_spine_board", "structure", "lombada", rct, kl1),
    peca(
      "cover_wrap",
      "wrap",
      "revestimento externo",
      rct + 2 * k9,
      comInferior ? 2 * rlt + 2 * k10 + kl1 + 2 * k9 : rlt + k10 + kl1 + 2 * k9,
    ),
    // RE3 e RE4: a guarda vai até a lombada nas duas variações.
    peca("cover_guard", "lining", "guarda", rct - p.cover_guard_reduction_mm, rlt + k10 + kl1),
  ];
}
