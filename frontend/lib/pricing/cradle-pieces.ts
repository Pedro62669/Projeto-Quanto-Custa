/**
 * O berço peça a peça: a base e um nicho por recorte, com os revestimentos.
 *
 * ⚠️ Espelha CradlePieces.php — ver lá as fórmulas e de onde elas vêm.
 */

import { resolveSheetParams } from "./lift-off-lid";
import { elipse } from "./round-box";
import type { CradleLayout, CradlePiece, CradleType } from "./types";

/** Espaçamento, virada e aba do exemplo do documento: 1,5 cm. */
export const CRADLE_MARGIN_MM = 15;

const CLEARANCE_MM = 1;

/** O berço é cobrado por peça? Só o de papelão ou papel com recortes desenhados. */
export function hasCradlePieces(
  type: CradleType | null | undefined,
  layout: CradleLayout | null | undefined,
): layout is CradleLayout {
  return (
    (type === "board_niche" || type === "paper_niche" || type === "paper_fold") &&
    (layout?.niches ?? []).length > 0
  );
}

/** De onde sai o material de cada peça; `undefined` = o padrão, null = sem a peça. */
export function cradleMaterialSlots(
  layout: CradleLayout,
): Record<string, { id: number | null | undefined; board: boolean }> {
  const saida: ReturnType<typeof cradleMaterialSlots> = {
    base_board: { id: layout.base_board_material_id, board: true },
    base_lining: { id: layout.base_lining_material_id, board: false },
  };

  layout.niches.forEach((nicho, i) => {
    saida[`niche_${i + 1}_board`] = { id: nicho.board_material_id, board: true };
    saida[`niche_${i + 1}_lining`] = { id: nicho.lining_material_id, board: false };
  });

  return saida;
}

export function cradlePieces(
  type: CradleType,
  interior: { width: number; height: number; depth: number },
  heightRatio: number,
  round: boolean,
  layout: CradleLayout,
): CradlePiece[] {
  const altura = Math.max(interior.height * heightRatio, 0);
  const folga = 2 * CLEARANCE_MM;

  return [
    ...bandeja(
      "base",
      "Base do berço",
      type,
      round,
      layout.width_mm ?? Math.max(interior.width - folga, 1),
      layout.depth_mm ?? Math.max(interior.depth - folga, 1),
      altura,
      layout,
    ),
    ...layout.niches.flatMap((nicho, i) => {
      const n = i + 1;
      const nome = (nicho.name ?? "").trim();

      return bandeja(
        `niche_${n}`,
        nome === "" ? `Nicho ${n}` : `Nicho ${n} (${nome})`,
        type,
        nicho.shape === "circle",
        nicho.width_mm + nicho.clearance_mm,
        nicho.depth_mm + nicho.clearance_mm,
        altura,
        layout,
      );
    }),
  ];
}

/** Uma bandeja: a base do berço ou a caixinha de um nicho. */
function bandeja(
  key: string,
  label: string,
  type: CradleType,
  round: boolean,
  w: number,
  d: number,
  h: number,
  layout: CradleLayout,
): CradlePiece[] {
  // No berço de papel a peça é uma só, sem revestimento.
  const papel = type !== "board_niche";
  const material = papel ? "papel" : "papelão";
  const corte = 2 * (layout.cut_margin_mm ?? CRADLE_MARGIN_MM);
  const virada = 2 * (layout.lining_margin_mm ?? CRADLE_MARGIN_MM);

  const peca = (
    sufixo: string,
    vaga: "board" | "lining",
    nome: string,
    length_mm: number,
    width_mm: number,
  ): CradlePiece => ({
    key: `cradle_${key}_${sufixo}`,
    group: "cradle",
    role: vaga === "board" ? "structure" : "lining",
    name: `${label} — ${nome}`,
    length_mm,
    width_mm,
    quantity: 1,
    material_key: `${key}_${vaga}`,
  });

  if (round) {
    // As margens padrão da caixa redonda, e não as digitadas nela.
    const padrao = resolveSheetParams(null);
    const disco = padrao.round_disc_cut_margin_mm;
    const arremate = padrao.round_board_overlap_mm;
    const doPapel = padrao.round_wrap_overlap_mm;
    const volta = elipse(w / 2, d / 2);

    const pecas = [
      peca("disc_board", "board", `disco, ${material}`, w + disco, d + disco),
      peca("wall_board", "board", `lateral, ${material}`, volta + arremate, h),
    ];

    return papel
      ? pecas
      : [
          ...pecas,
          peca("disc_lining", "lining", "revestimento do disco", w + disco, d + disco),
          peca("wall_lining", "lining", "revestimento da lateral", volta + arremate + doPapel, h),
        ];
  }

  const pecas = [peca("board", "board", material, w + 2 * h + corte, d + 2 * h + corte)];

  return papel
    ? pecas
    : [
        ...pecas,
        peca("lining", "lining", "revestimento interno", w + 2 * h + virada, d + 2 * h + virada),
      ];
}
