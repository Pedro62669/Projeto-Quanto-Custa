/**
 * As peças da caixa tampa solta COM COLARINHO (documento 3.8.1.3, grupos 1 a 3).
 *
 * ⚠️ Espelha CollarBoxPieces.php — ver lá os códigos e os pontos em que o
 * documento é seguido AO PÉ DA LETRA (CL3, CL4 e CL6). Não "consertar" sem
 * combinar com o dono do produto.
 */

import { liftOffLidPieces, resolveSheetParams } from "./lift-off-lid";
import { round } from "./round";
import type { SheetParams, SheetPiece, SheetPieceKey } from "./types";

/** C2, C4 e C5, em mm. */
export interface CollarMeasures {
  height: number;
  length: number;
  width: number;
}

/** Pescoço sugerido, em fração da base mais a tampa. ⚠️ Espelha NECK_RATIO do PHP. */
const NECK_RATIO = 0.15;

/**
 * A faixa do colarinho que fica à mostra, na caixa com pescoço. Quem chama a
 * soma à altura da tampa nas medidas e no vão, e nunca nas peças.
 */
export function neckHeight(k3: number, lidHeight: number, informado?: number | null): number {
  return informado ?? NECK_RATIO * (k3 + lidHeight);
}

/** O colarinho até o teto da tampa: a altura sugerida, e a maior possível. */
export function collarCeiling(k3: number, lidHeight: number, t: number): number {
  return k3 + lidHeight - 2 * t;
}

export function collarMeasures(
  k1: number,
  k3: number,
  k2: number,
  lidHeight: number,
  height: number | null | undefined,
  t: number,
  params?: SheetParams | null,
): CollarMeasures {
  const p = resolveSheetParams(params);

  const c4 = params?.collar_length_mm ?? k1 - p.collar_reduction_mm;
  const c5 = params?.collar_width_mm ?? k2 - p.collar_reduction_mm;

  if (c4 <= 0 || c5 <= 0 || c4 > k1 || c5 > k2) {
    throw new Error(
      `O colarinho (${round(c4, 1)} × ${round(c5, 1)} mm) precisa ser menor que a caixa ` +
        `(${round(k1, 1)} × ${round(k2, 1)} mm). Ajuste a redução ou as medidas dele.`,
    );
  }

  return { height: collarHeight(k3, lidHeight, height, t), length: c4, width: c5 };
}

/** C2 (K18 na redonda), ou a recusa quando ele não cabe ou não passa da base. */
export function collarHeight(
  k3: number,
  lidHeight: number,
  height: number | null | undefined,
  t: number,
): number {
  const teto = collarCeiling(k3, lidHeight, t);
  const c2 = height ?? teto;

  if (c2 > teto + 0.001) {
    throw new Error(
      `O colarinho (${round(c2, 1)} mm) não cabe na caixa fechada: até o teto da tampa são ` +
        `${round(teto, 1)} mm. Diminua a altura do colarinho.`,
    );
  }

  if (t + c2 <= k3) {
    throw new Error(
      `O colarinho (${round(c2, 1)} mm) não passa da borda da base (${round(k3 - t, 1)} mm): ` +
        "a tampa não teria onde encaixar. Aumente a altura do colarinho ou da tampa.",
    );
  }

  return c2;
}

/** O vão que sobra para o produto e para o berço, em mm. */
export function collarInterior(
  k3: number,
  lidHeight: number,
  collar: CollarMeasures,
  t: number,
  params?: SheetParams | null,
): { width: number; height: number; depth: number } {
  const tipo = resolveSheetParams(params).collar_type;

  const parede = tipo === "acetate" ? 0 : 2 * t;
  const fundos = tipo === "board" ? 3 * t : 2 * t;

  return {
    width: Math.max(collar.length - parede, 1),
    height: Math.max(k3 + lidHeight - fundos, 1),
    depth: Math.max(collar.width - parede, 1),
  };
}

export function collarBoxPieces(
  k1: number,
  k3: number,
  k2: number,
  lidHeight: number,
  collar: CollarMeasures,
  params?: SheetParams | null,
): SheetPiece[] {
  const p = resolveSheetParams(params);

  // T1 a T10 são as da tampa solta com K7 zero: a tampa tem a seção da base.
  const pecas = liftOffLidPieces(
    k1,
    k3,
    k2,
    { widthMm: k1, depthMm: k2, heightMm: lidHeight },
    params,
    1, // Neste documento a B5 soma K14 uma vez.
  ).filter((x) => p.collar_type !== "board" || x.key !== "base_lining");

  const { height: c2, length: c4, width: c5 } = collar;
  const c6 = p.collar_wrap_margin_mm;
  const k13 = p.base_lining_margin_mm;
  const k14 = p.base_wrap_margin_mm;
  const k15 = p.die_cut_margin_mm;

  const peca = (
    key: SheetPieceKey,
    role: SheetPiece["role"],
    nome: string,
    length_mm: number,
    width_mm: number,
    quantity = 1,
  ): SheetPiece => ({
    key,
    group: "collar",
    role,
    name: `Colarinho — ${nome}`,
    length_mm,
    width_mm,
    quantity,
  });

  if (p.collar_type === "acetate") {
    return [...pecas, peca("collar_acetate", "wrap", "acetato", 2 * c4 + 2 * c5 + k14, c2)];
  }

  if (p.collar_type === "sides") {
    return [
      ...pecas,
      peca("collar_long_board", "structure", "lateral maior, papelão", c4, c2, 2),
      peca("collar_short_board", "structure", "lateral menor, papelão", c5, c2, 2),
      peca("collar_strip", "wrap", "revestimento das laterais", 2 * c4 + 2 * c5 + k14, c2 + c6),
    ];
  }

  const emTira = p.collar_cut === 2;

  const papelao = emTira
    ? peca("collar_board", "structure", "papelão", 2 * c4 + 2 * c5 + 2 * k15, c2 + c5 + 2 * k15)
    : peca("collar_board", "structure", "papelão", c4 + 2 * c2 + 2 * k15, c5 + 2 * c2 + 2 * k15);

  if (p.collar_wrap === "single") {
    return [
      ...pecas,
      papelao,
      peca("collar_single", "wrap", "revestimento único", c4 + 2 * c2 + c6, c5 + 2 * c2 + c6),
    ];
  }

  const margem = k13 > 0 ? k13 : k15;
  let interno: SheetPiece;

  if (emTira) {
    interno = peca("collar_lining", "lining", "revestimento interno", 2 * c4 + 2 * c5 + 2 * margem, c2 + c5 + 2 * margem);
  } else if (k13 > 0) {
    // CL3 e CL4: altura da BASE (K3) nas duas, e largura da CAIXA (K2) na segunda.
    interno = peca("collar_lining", "lining", "revestimento interno", c4 + 2 * k3 + 2 * k13, k2 + 2 * k3 + 2 * k13);
  } else {
    interno = peca("collar_lining", "lining", "revestimento interno", c4 + 2 * c2 + 2 * k15, c5 + 2 * c2 + 2 * k15);
  }

  return [
    ...pecas,
    papelao,
    interno,
    // CL6: o documento soma C4 (o comprimento), e não a margem C6.
    peca("collar_side", "wrap", "revestimento externo das laterais", 2 * c4 + 2 * c5 + k14, c2 + c4),
  ];
}
