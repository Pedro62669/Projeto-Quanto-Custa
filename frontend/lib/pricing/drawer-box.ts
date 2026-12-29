/**
 * As peças da caixa gaveta (documento 3.8.1.8, que a chama de gaveteiro; grupos 1
 * e 2).
 *
 * As do gaveteiro ocupam as linhas `lid_*`.
 *
 * ⚠️ Espelha DrawerBoxPieces.php — ver lá os códigos. Fórmulas AO PÉ DA LETRA:
 * não "consertar" sem combinar com o dono do produto.
 */

import { basePiecesAlone, placaAberta, resolveSheetParams } from "./lift-off-lid";
import type { SheetParams, SheetPiece, SheetPieceKey } from "./types";

export function drawerBoxPieces(
  k1: number,
  k3: number,
  k2: number,
  params?: SheetParams | null,
): SheetPiece[] {
  const p = resolveSheetParams(params);

  const k14 = p.base_wrap_margin_mm;
  const k15 = p.die_cut_margin_mm;
  const k16 = p.lid_wrap_margin_mm;
  const k13t = p.lid_lining_margin_mm;
  const corte = p.shell_cut;

  const g1 = k1 + p.shell_extra_length_mm;
  const g2 = k2 + p.shell_extra_width_mm;
  const g3 = k3 + p.shell_extra_height_mm;

  const papelao = placaAberta(corte, g1, g3, g2, k15);
  const forro = placaAberta(corte, g1, g3, g2, k13t > 0 ? k13t : k15);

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
    name: `Gaveteiro — ${nome}`,
    length_mm,
    width_mm,
    quantity: 1,
  });

  // T5 e T11 a T13: a emenda usa a margem da GAVETA (K14).
  const partes = params?.lid_side_parts;
  const lateral =
    partes && partes.length > 0
      ? partes.flatMap((parte, i) => {
          const comprimento = g1 * parte.length + g3 * parte.width + k14 * parte.margin;

          return comprimento > 0
            ? [
                peca(
                  `lid_side_${i + 1}` as SheetPieceKey,
                  "wrap",
                  `revestimento externo lateral, parte ${i + 1}`,
                  comprimento,
                  g2 + 2 * k16,
                ),
              ]
            : [];
        })
      : [peca("lid_side", "wrap", "revestimento externo lateral", 2 * g1 + 2 * g3 + k14, g2 + 2 * k16)];

  return [
    // B5: neste documento a margem K14 entra uma vez.
    ...basePiecesAlone(k1, k3, k2, params, 1).map((x) => ({
      ...x,
      name: x.name.replace("Base —", "Gaveta —"),
    })),
    peca("lid_board", "structure", "papelão", ...papelao),
    peca("lid_lining", "lining", "revestimento interno", ...forro),
    ...(p.lid_wrap === "single"
      ? [peca("lid_single", "wrap", "revestimento externo único", g1 + 2 * g2 + 2 * k16, g3 + 2 * g2 + 2 * k16)]
      : [...lateral, peca("lid_top", "wrap", "revestimento externo do fundo", g1, g3)]),
  ];
}
