/**
 * A placa de elevação, que os documentos repetem em todos os modelos.
 *
 * ⚠️ Espelha ElevationPlatePieces.php — ver lá os códigos.
 */

import { round } from "./round";
import type { SheetParams, SheetPiece } from "./types";

export const PLATE_WRAP_MARGIN_MM = 15;

/** A caixa tem placa? Com redução, ou com as duas medidas. */
export function hasPlate(params?: SheetParams | null): boolean {
  return (
    (params?.plate_reduction_mm ?? 0) > 0 ||
    ((params?.plate_length_mm ?? 0) > 0 && (params?.plate_width_mm ?? 0) > 0)
  );
}

/** P1 e P2, em mm; null = sem placa. Uma redução grande demais dá zero ou menos. */
export function plateMeasures(
  k1: number,
  k2: number,
  params?: SheetParams | null,
): { length: number; width: number } | null {
  if (!hasPlate(params)) return null;

  const k6 = params?.plate_reduction_mm ?? 0;

  return k6 > 0
    ? { length: k1 - k6, width: k2 - k6 }
    : { length: params?.plate_length_mm ?? 0, width: params?.plate_width_mm ?? 0 };
}

export function elevationPlatePieces(
  k1: number,
  k2: number,
  params?: SheetParams | null,
): SheetPiece[] {
  const medidas = plateMeasures(k1, k2, params);
  if (!medidas) return [];

  const { length: p1, width: p2 } = medidas;

  if (p1 <= 0 || p2 <= 0) {
    throw new Error(
      `A redução da placa de elevação (${round(params?.plate_reduction_mm ?? 0, 1)} mm) precisa ser menor que a caixa ` +
        `(${round(k1, 1)} × ${round(k2, 1)} mm).`,
    );
  }

  const k9 = params?.plate_wrap_margin_mm ?? PLATE_WRAP_MARGIN_MM;

  return [
    {
      key: "plate_board",
      group: "plate",
      role: "structure",
      name: "Placa de elevação — papelão",
      length_mm: p1,
      width_mm: p2,
      quantity: 1,
    },
    {
      key: "plate_wrap",
      group: "plate",
      role: "wrap",
      name: "Placa de elevação — arte ou revestimento",
      length_mm: p1 + 2 * k9,
      width_mm: p2 + 2 * k9,
      quantity: 1,
    },
  ];
}
