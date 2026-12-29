/**
 * O desenho do berço: a base, onde cada recorte fica e se tudo cabe.
 *
 * Só geometria, sem tela e sem preço. As posições são contadas do CENTRO da
 * base, com Y crescendo para a frente da caixa: mudar a caixa de tamanho não
 * descentraliza o berço, e o 3D lê os mesmos números.
 */

import { boxInterior, CRADLE_CLEARANCE_MM, isCylindrical } from "@/lib/pricing/engine";
import { paperRelief, type PaperRelief } from "@/lib/paper-relief";
import type {
  CradleLayout,
  CradleNiche,
  Material,
  QuoteSpecification,
} from "@/lib/pricing/types";

export const MAX_NICHES = 30;

export const EMPTY_LAYOUT: CradleLayout = {
  width_mm: null,
  depth_mm: null,
  margin_mm: 10,
  spacing_mm: 10,
  auto: true,
  niches: [],
};

export interface CradleBase {
  width: number;
  depth: number;
  height: number;
  /** Redonda ou oval: a base é a elipse, e não o retângulo. */
  round: boolean;
  /** O vão da caixa: base maior que ele não entra. */
  room: { width: number; depth: number };
}

/** A base do berço: a medida digitada, ou o vão da caixa com a folga de entrada. */
export function cradleBase(spec: QuoteSpecification, thicknessMm: number): CradleBase {
  let vao = { width: spec.width_mm, height: spec.height_mm, depth: spec.depth_mm };

  try {
    vao = boxInterior(spec, thicknessMm);
  } catch {
    // Medida que o motor recusa, no meio da digitação: o erro já está na tela.
  }

  const room = {
    width: Math.max(vao.width - 2 * CRADLE_CLEARANCE_MM, 1),
    depth: Math.max(vao.depth - 2 * CRADLE_CLEARANCE_MM, 1),
  };

  return {
    width: spec.cradle_layout?.width_mm ?? room.width,
    depth: spec.cradle_layout?.depth_mm ?? room.depth,
    height: vao.height * (spec.cradle_height_ratio ?? 1),
    round: isCylindrical(spec.box_model),
    room,
  };
}

/** O tamanho do recorte: o produto mais a folga. */
export function cutSize(n: CradleNiche): { w: number; d: number } {
  return { w: n.width_mm + n.clearance_mm, d: n.depth_mm + n.clearance_mm };
}

/** Tolerância das comparações, em mm. */
const EPS = 0.05;

/** Quanto falta para a borda da base, no ponto mais apertado. Negativo = passou. */
function folgaDaBorda(n: CradleNiche, base: CradleBase): number {
  const { w, d } = cutSize(n);

  if (!base.round) {
    return Math.min(
      base.width / 2 - Math.abs(n.x_mm) - w / 2,
      base.depth / 2 - Math.abs(n.y_mm) - d / 2,
    );
  }

  const pontos =
    n.shape === "circle"
      ? Array.from({ length: 32 }, (_, i) => {
          const a = (i / 32) * 2 * Math.PI;
          return [n.x_mm + (Math.cos(a) * w) / 2, n.y_mm + (Math.sin(a) * d) / 2];
        })
      : [-1, 1].flatMap((sx) =>
          [-1, 1].map((sy) => [n.x_mm + (sx * w) / 2, n.y_mm + (sy * d) / 2]),
        );

  // Na elipse a distância até a borda é medida na direção do centro.
  return Math.min(
    ...pontos.map(([x, y]) => {
      const r = Math.hypot(x / (base.width / 2), y / (base.depth / 2));
      return r === 0 ? Math.min(base.width, base.depth) / 2 : Math.hypot(x, y) * (1 / r - 1);
    }),
  );
}

/** O espaço entre dois recortes. Negativo = um em cima do outro. */
function espacoEntre(a: CradleNiche, b: CradleNiche): number {
  const ra = cutSize(a);
  const rb = cutSize(b);
  const dx = Math.abs(a.x_mm - b.x_mm);
  const dy = Math.abs(a.y_mm - b.y_mm);

  if (a.shape === "circle" && b.shape === "circle") {
    return Math.hypot(dx, dy) - (ra.w + rb.w) / 2;
  }

  return Math.max(dx - (ra.w + rb.w) / 2, dy - (ra.d + rb.d) / 2);
}

export type NicheProblem = "outside" | "overlap" | "tight";

/** O que há de errado com cada recorte, o pior de cada um. */
export function layoutProblems(
  layout: CradleLayout,
  base: CradleBase,
): Record<string, NicheProblem> {
  const saida: Record<string, NicheProblem> = {};

  for (const n of layout.niches) {
    const borda = folgaDaBorda(n, base);
    const vizinho = Math.min(
      Infinity,
      ...layout.niches.filter((o) => o.id !== n.id).map((o) => espacoEntre(n, o)),
    );

    if (borda < -EPS) saida[n.id] = "outside";
    else if (vizinho < -EPS) saida[n.id] = "overlap";
    else if (borda < layout.margin_mm - EPS || vizinho < layout.spacing_mm - EPS) {
      saida[n.id] = "tight";
    }
  }

  return saida;
}

const arredonda = (v: number) => Math.round(v * 10) / 10;

/** Enfileira os recortes até a largura dada e centraliza o conjunto na base. */
function emFileiras(niches: CradleNiche[], largura: number, espaco: number): CradleNiche[] {
  const fileiras: { itens: CradleNiche[]; w: number; d: number }[] = [];

  for (const n of niches) {
    const { w, d } = cutSize(n);
    const atual = fileiras.at(-1);

    if (atual && atual.w + espaco + w <= largura + EPS) {
      atual.itens.push(n);
      atual.w += espaco + w;
      atual.d = Math.max(atual.d, d);
    } else {
      fileiras.push({ itens: [n], w, d });
    }
  }

  const total = fileiras.reduce((s, f) => s + f.d, 0) + espaco * (fileiras.length - 1);
  let y = -total / 2;

  return fileiras.flatMap((f) => {
    let x = -f.w / 2;
    const meio = y + f.d / 2;
    y += f.d + espaco;

    return f.itens.map((n) => {
      const { w } = cutSize(n);
      const posto = { ...n, x_mm: arredonda(x + w / 2), y_mm: arredonda(meio) };
      x += w + espaco;
      return posto;
    });
  });
}

/**
 * Encaixa um a um no canto livre mais perto do fundo, e centraliza o conjunto.
 * Aproveita o vão que a fileira desperdiça: o cartão embaixo da caneca, ao lado
 * da garrafa comprida.
 */
function encaixados(niches: CradleNiche[], largura: number, espaco: number): CradleNiche[] {
  const postos: { n: CradleNiche; x: number; y: number; w: number; d: number }[] = [];

  for (const n of niches) {
    const { w, d } = cutSize(n);
    // Os cantos possíveis: encostado na borda ou logo depois de alguém.
    const xs = [0, ...postos.map((p) => p.x + p.w + espaco)];
    const ys = [0, ...postos.map((p) => p.y + p.d + espaco)];

    const [canto] = ys
      .flatMap((y) => xs.map((x) => ({ x, y })))
      .filter(
        ({ x, y }) =>
          (x === 0 || x + w <= largura + EPS) &&
          postos.every(
            (p) =>
              x >= p.x + p.w + espaco - EPS ||
              p.x >= x + w + espaco - EPS ||
              y >= p.y + p.d + espaco - EPS ||
              p.y >= y + d + espaco - EPS,
          ),
      )
      .sort((a, b) => a.y - b.y || a.x - b.x);

    postos.push({ n, ...canto, w, d });
  }

  const totalW = Math.max(...postos.map((p) => p.x + p.w));
  const totalD = Math.max(...postos.map((p) => p.y + p.d));

  return postos.map(({ n, x, y, w, d }) => ({
    ...n,
    x_mm: arredonda(x + w / 2 - totalW / 2),
    y_mm: arredonda(y + d / 2 - totalD / 2),
  }));
}

/**
 * Arruma os recortes no centro da base.
 *
 * Primeiro em fileiras, que ficam mais bonitas; se alguma coisa não couber,
 * encaixando. Tenta várias larguras, na ordem da lista e do maior para o menor,
 * e fica com a que deixa menos recortes fora e mais sobra na borda. Não gira produto nenhum: quem sabe se a garrafa pode deitar é a pessoa.
 */
export function arrangeNiches(layout: CradleLayout, base: CradleBase): CradleNiche[] {
  const { niches, spacing_mm: espaco, margin_mm: margem } = layout;
  if (niches.length === 0) return niches;

  const maior = Math.max(...niches.map((n) => cutSize(n).w));
  const util = Math.max(base.width - 2 * margem, maior);
  const area = (n: CradleNiche) => cutSize(n).w * cutSize(n).d;
  const ordens = [
    niches,
    [...niches].sort((a, b) => cutSize(b).d - cutSize(a).d),
    [...niches].sort((a, b) => area(b) - area(a)),
  ];

  let melhor = niches;
  let nota = [Infinity, -Infinity];

  for (const arruma of [emFileiras, encaixados]) {
    if (nota[0] === 0) break;

    for (const ordem of ordens) {
      for (let i = 0; i <= 24; i++) {
        const tentativa = arruma(ordem, maior + ((util - maior) * i) / 24, espaco);
        const sobras = tentativa.map((n) => folgaDaBorda(n, base));
        const fora = sobras.filter((s) => s < margem - EPS).length;
        const sobra = Math.min(...sobras);

        if (fora < nota[0] || (fora === nota[0] && sobra > nota[1] + EPS)) {
          melhor = tentativa;
          nota = [fora, sobra];
        }
      }
    }
  }

  // A lista na tela continua na ordem em que a pessoa a fez.
  return niches.map((n) => melhor.find((m) => m.id === n.id) ?? n);
}

/** O lugar livre mais perto do centro para um recorte novo; sem lugar, o centro. */
export function freeSpot(
  layout: CradleLayout,
  base: CradleBase,
  novo: CradleNiche,
): { x_mm: number; y_mm: number } {
  const passo = Math.max(Math.max(base.width, base.depth) / 60, 1);
  const pontos: { x_mm: number; y_mm: number }[] = [];

  for (let x = 0; x <= base.width / 2; x += passo) {
    for (let y = 0; y <= base.depth / 2; y += passo) {
      for (const sx of [1, -1]) {
        for (const sy of [1, -1]) pontos.push({ x_mm: arredonda(sx * x), y_mm: arredonda(sy * y) });
      }
    }
  }

  pontos.sort((a, b) => Math.hypot(a.x_mm, a.y_mm) - Math.hypot(b.x_mm, b.y_mm));

  return (
    pontos.find((p) => {
      const n = { ...novo, ...p };
      return (
        folgaDaBorda(n, base) >= layout.margin_mm - EPS &&
        layout.niches.every((o) => espacoEntre(n, o) >= layout.spacing_mm - EPS)
      );
    }) ?? { x_mm: 0, y_mm: 0 }
  );
}

/** O berço pronto para o 3D: tudo em milímetros, a partir do centro da base. */
export interface CradleScene {
  widthMm: number;
  depthMm: number;
  heightMm: number;
  round: boolean;
  /** Papelão e papel têm uma caixinha sob cada recorte; a espuma é vazada. */
  pockets: boolean;
  /** A cor da base, pelo papel que a forra. */
  colorHex: string | null;
  /** O relevo de cada papel do berço, pela cor dele. */
  reliefs: Record<string, PaperRelief>;
  cuts: {
    shape: CradleNiche["shape"];
    x: number;
    y: number;
    w: number;
    d: number;
    /** A cor da caixinha, pelo forro dela. */
    colorHex: string | null;
  }[];
}

/**
 * O que o 3D desenha do berço; null quando não há recorte para mostrar.
 *
 * Recorte que sai da base ou cai em cima de outro fica de fora: não há furo
 * assim numa chapa, e o editor já diz o que está errado.
 */
export function cradleScene(spec: QuoteSpecification, materials: Material[]): CradleScene | null {
  const layout = spec.cradle_layout;
  const linha = spec.components?.find((c) => c.role === "cradle");
  const tipo = spec.cradle_type;

  if (!layout || !linha || !tipo || tipo === "divider_grid") return null;

  const espessura = materials.find((m) => m.id === spec.material_id)?.thickness_mm ?? 0;
  const base = cradleBase(spec, espessura);
  const cabem: CradleNiche[] = [];

  for (const n of layout.niches) {
    if (folgaDaBorda(n, base) >= -EPS && cabem.every((o) => espacoEntre(n, o) >= -EPS)) {
      cabem.push(n);
    }
  }

  if (cabem.length === 0) return null;

  const daCaixa = spec.components?.find((c) => c.role === "wrap")?.material_id ?? null;
  const reliefs: Record<string, PaperRelief> = {};

  /**
   * O material à vista, pela mesma regra do preço: só o berço de papelão leva
   * forro, que sem escolha própria é o revestimento da caixa. Sem forro,
   * aparece a peça.
   */
  const cor = (peca: number | null | undefined, forro: number | null | undefined) => {
    const forrado = tipo === "board_niche" ? (forro === undefined ? daCaixa : forro) : null;
    const id = forrado ?? (tipo === "foam" ? null : peca) ?? linha.material_id;
    const material = materials.find((m) => m.id === id);
    const relevo = material && paperRelief(material);
    if (relevo) reliefs[material.color_hex] = relevo;

    return material?.color_hex ?? null;
  };

  return {
    widthMm: base.width,
    depthMm: base.depth,
    heightMm: base.height,
    round: base.round,
    pockets: tipo !== "foam",
    colorHex: cor(layout.base_board_material_id, layout.base_lining_material_id),
    reliefs,
    cuts: cabem.map((n) => ({
      shape: n.shape,
      x: n.x_mm,
      y: n.y_mm,
      ...cutSize(n),
      colorHex: cor(n.board_material_id, n.lining_material_id),
    })),
  };
}
