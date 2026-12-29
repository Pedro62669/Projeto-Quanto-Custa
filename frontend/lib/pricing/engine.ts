import { collarBoxPieces, collarHeight, collarInterior, collarMeasures, neckHeight } from "./collar-box";
import { cradlePieces, hasCradlePieces } from "./cradle-pieces";
import { elevationPlatePieces } from "./elevation-plate";
import { extraConsumption } from "./extra-lines";
import { foldableBoxPieces } from "./foldable-box";
import {
  basePiecesAlone,
  liftOffLidPieces,
  resolveSheetParams,
  WITHOUT_DEFAULT_MATERIAL,
} from "./lift-off-lid";
import { bookBoxPieces } from "./book-box";
import { drawerBoxPieces } from "./drawer-box";
import { magnetBoxPieces } from "./magnet-box";
import {
  isOval,
  roundBoxPieces,
  roundCollarBoxPieces,
  roundCollarInterior,
} from "./round-box";
import { round } from "./round";
import { sheetLine } from "./sheet-yield";
import type {
  BoxModel,
  CradlePiece,
  CradlePieceLine,
  CradleType,
  CompanyHourBreakdown,
  CompanyHourParams,
  CostSettings,
  CustomPartLine,
  EfficiencyPercent,
  EfficiencyScenarioResult,
  Material,
  PieceCost,
  PieceStatus,
  PricingBreakdown,
  PricingMode,
  QuoteSpecification,
  SheetParams,
  SheetPiece,
  SheetPieceLine,
} from "./types";

/**
 * ⚠️  ESPELHO de backend/app/Services/Pricing/PricingEngine.php
 *
 * Este módulo existe por uma única razão: latência. Aguardar um round-trip HTTP
 * a cada tecla digitada tornaria a calculadora lenta e o preview 3D dessincro-
 * nizado dos números. Então calculamos localmente para exibir na hora.
 *
 * REGRAS DE CONVIVÊNCIA COM O BACKEND:
 *  1. O backend é a AUTORIDADE. Ao salvar, ele recalcula e o resultado dele
 *     prevalece — o que este arquivo produz nunca é persistido.
 *  2. Toda alteração de fórmula aqui exige a alteração equivalente no PHP.
 *  3. ENGINE_VERSION deve acompanhar a constante VERSION do PHP; a tela alerta
 *     o usuário se a API responder com uma versão diferente (motor defasado
 *     após um deploy parcial).
 */
export const ENGINE_VERSION = "1.20.0";

const MM2_PER_M2 = 1_000_000;
const MM3_PER_M3 = 1_000_000_000;
const MINUTES_PER_HOUR = 60;

/* ────────────────────────────────────────────────────────────────────────────
 * Geometria — espelha BlankCalculator.php
 * ──────────────────────────────────────────────────────────────────────────── */

const GLUE_FLAP_MM = 35;
const LID_CLEARANCE_MM = 2;
const LID_HEIGHT_RATIO = 0.35;
const SEAL_MM = 10;

/**
 * Virada do revestimento sobre as bordas, em mm — cartonagem rígida.
 *
 * ⚠️ Espelha TURN_IN_MM de BlankCalculator.php.
 *
 * O papel não para na quina: dobra por cima dela e cola no lado de dentro.
 * Entra DUAS vezes por eixo (uma borda de cada lado), e é a razão de o
 * revestimento sempre consumir mais chapa que o cinza que ele cobre.
 */
const TURN_IN_MM = 15;

/** Sobra de esquadrejo do papelão cinza, em mm. ⚠️ Espelha RIGID_TRIM_MM. */
const RIGID_TRIM_MM = 8;

/**
 * Canaleta entre os painéis da capa, em múltiplos da espessura.
 *
 * ⚠️ Espelha HINGE_GAP_RATIO de BlankCalculator.php.
 *
 * É a fenda que permite a capa dobrar, e ela é VAZIA: quem une os painéis é o
 * papel de revestimento, que atravessa o vão e vira a dobradiça. Por isso a
 * canaleta não consome papelão, mas consome revestimento.
 */
const HINGE_GAP_RATIO = 1.5;

/**
 * Quanto a aba envolvente avança sob o fundo, em fração da profundidade.
 * ⚠️ Espelha MAGNET_WRAP_UNDER_RATIO de BlankCalculator.php.
 */
const MAGNET_WRAP_UNDER_RATIO = 0.25;

export interface BlankDimensions {
  width: number;
  height: number;
}

/** Modelos com seção circular: a largura passa a significar o diâmetro. */
export function isCylindrical(model: BoxModel): boolean {
  return model === "tube" || model === "rigid_round_collar" || model === "rigid_round_neck";
}

/**
 * O material deste modelo é cobrado por FOLHA, peça a peça?
 * ⚠️ Espelha BoxModel::usesSheetPieces() do PHP.
 */
export function usesSheetPieces(model: BoxModel): boolean {
  return (
    model === "rigid_telescopic" ||
    measuresBase(model) ||
    model === "rigid_book" ||
    model === "rigid_magnet" ||
    model === "rigid_foldable" ||
    model === "drawer" ||
    model === "rigid_basket" ||
    model === "tube"
  );
}

/**
 * As medidas informadas são as da base, e a tampa tem a mesma seção dela?
 * ⚠️ Espelha BoxModel::measuresBase() do PHP.
 */
export function measuresBase(model: BoxModel): boolean {
  return isCollar(model);
}


/** Modelos que têm uma tampa como peça separada. */
export function hasSeparateLid(model: BoxModel): boolean {
  return (
    model === "tray" ||
    model === "tube" ||
    model === "rigid_telescopic" ||
    isCollar(model)
  );
}

/**
 * Família da capa rígida: painéis articulados + berço colado.
 *
 * Livro e ímã compartilham a construção inteira — a diferença está nas abas e
 * no fecho. ⚠️ Espelha isBook() do PHP.
 */
export function isBook(model: BoxModel): boolean {
  return (
    model === "rigid_book" ||
    model === "rigid_book_flap" ||
    model === "rigid_foldable" ||
    isMagnet(model)
  );
}

/** Família ímã: a aba frontal aloja o fecho magnético. */
export function isMagnet(model: BoxModel): boolean {
  return (
    model === "rigid_magnet" ||
    model === "rigid_magnet_side" ||
    model === "rigid_magnet_wrap"
  );
}

/**
 * A caixa comporta ferragem? A ímã; a cesta, pela alça e pelos rebites; e a
 * dobrável, que costuma fechar com ímã — o documento dela não o lista, então
 * nada é sugerido.
 */
export function acceptsHardware(model: BoxModel): boolean {
  return isMagnet(model) || model === "rigid_foldable" || model === "rigid_basket";
}

/** A capa tem um quarto painel que fecha a lateral aberta (só o livro). */
export function hasClosingFlap(model: BoxModel): boolean {
  return model === "rigid_book_flap";
}

/**
 * Ímãs sugeridos para o formulário e para o desenho.
 *
 * SUGESTÃO e não regra: quem cobra é a lista de materiais. O número existe
 * para o usuário não começar do zero e esquecer de lançar a ferragem — o
 * esquecimento mais caro do modelo, porque o ímã não aparece na foto.
 *
 * ⚠️ Espelha suggestedMagnets() do PHP.
 */
export function suggestedMagnets(model: BoxModel): number {
  if (model === "rigid_magnet_side") return 4;
  if (model === "rigid_magnet" || model === "rigid_magnet_wrap") return 2;

  return 0;
}

export interface BookLayout {
  bercoW: number;
  bercoD: number;
  bercoH: number;
  capaW: number;
  capaD: number;
  lombada: number;
  aba: number;
  magnetFlap: number;
  sideFlap: number;
  sideFlapCount: number;
  canaleta: number;
  dobradicas: number;
}

/**
 * Geometria da caixa livro, em mm — a fonte única dos dois blanks e do 3D.
 *
 * ⚠️ Espelha bookLayout() de BlankCalculator.php. O renderizador lê daqui os
 * MESMOS números que entram no preço: um painel que exista na figura e não na
 * conta (ou o contrário) é uma divergência que nenhum teste deste projeto
 * enxerga, porque a paridade só compara PHP com TS.
 *
 * As medidas informadas são as INTERNAS do berço. A lombada precisa vencer a
 * altura do berço MAIS as duas capas que ela une — é o erro clássico do
 * modelo: lombada curta deixa a caixa arqueada e sem fechar.
 */
export function bookLayout(
  model: BoxModel,
  widthMm: number,
  heightMm: number,
  depthMm: number,
  t: number,
): BookLayout {
  const bercoW = widthMm + 2 * t;
  const bercoD = depthMm + 2 * t;
  const bercoH = heightMm + t;

  const capaW = bercoW + 2 * LID_CLEARANCE_MM;
  const capaD = bercoD + 2 * LID_CLEARANCE_MM;

  const lombada = bercoH + 2 * t;
  const canaleta = HINGE_GAP_RATIO * t;

  const aba = hasClosingFlap(model) ? bercoH + t : 0;

  /*
   * Aba do fecho magnético: cobre a FRENTE INTEIRA da caixa fechada — a mesma
   * altura da lombada — e para rente ao fundo. A envolvente contorna a quina
   * da contracapa e dobra sob o fundo; é o quanto ela avança ali que a separa
   * das outras duas. ⚠️ Espelha bookLayout() de BlankCalculator.php.
   */
  const magnetFlap =
    model === "rigid_magnet_wrap"
      ? lombada + t + MAGNET_WRAP_UNDER_RATIO * capaD
      : isMagnet(model)
        ? lombada
        : 0;

  // Correm ao longo da PROFUNDIDADE da capa: painéis à parte, e não um
  // prolongamento da capa corrida.
  const sideFlap = model === "rigid_magnet_side" ? bercoH + t : 0;
  const sideFlapCount = model === "rigid_magnet_side" ? 2 : 0;

  // Dobradiças no REVESTIMENTO: as duas da capa mais uma por aba articulada.
  const dobradicas =
    2 + (hasClosingFlap(model) ? 1 : 0) + (magnetFlap > 0 ? 1 : 0) + sideFlapCount;

  return {
    bercoW,
    bercoD,
    bercoH,
    capaW,
    capaD,
    lombada,
    aba,
    magnetFlap,
    sideFlap,
    sideFlapCount,
    canaleta,
    dobradicas,
  };
}

/**
 * Cartonagem RÍGIDA: papelão cinza revestido com papel, em vez de uma chapa
 * vincada que se sustenta sozinha. ⚠️ Espelha BoxModel::isRigid() do PHP.
 */
export function isRigid(model: BoxModel): boolean {
  return (
    model === "rigid_telescopic" ||
    model === "tube" ||
    model === "drawer" ||
    model === "rigid_basket" ||
    isCollar(model) ||
    isBook(model)
  );
}

/**
 * Família do colarinho: base, tampa e o colarinho entre as duas.
 * ⚠️ Espelha BoxModel::isCollar() do PHP.
 */
export function isCollar(model: BoxModel): boolean {
  return (
    model === "rigid_collar" ||
    model === "rigid_neck" ||
    model === "rigid_round_collar" ||
    model === "rigid_round_neck"
  );
}

/**
 * A tampa pousa no topo do colarinho e deixa o pescoço à mostra?
 * ⚠️ Espelha BoxModel::isNeck() do PHP.
 */
export function isNeck(model: BoxModel): boolean {
  return model === "rigid_neck" || model === "rigid_round_neck";
}

/** As duas alturas da família do colarinho, como o usuário as informou. */
export interface AlturasDoColarinho {
  collar_height_mm?: number | null;
  neck_height_mm?: number | null;
}

/**
 * Não há planificação a calcular: as peças vêm da mão do usuário.
 * ⚠️ Espelha BoxModel::isFree() do PHP.
 */
export function isFree(model: BoxModel): boolean {
  return model === "free";
}

/**
 * Soma as peças medidas à mão do modelo livre.
 *
 * ⚠️ Espelha PricingEngine::customPartsConsumption() do PHP.
 *
 * Separa estrutura de revestimento porque são linhas diferentes da ficha de
 * custo, e cada peça aplica a PRÓPRIA perda — o usuário mistura papelão (12%),
 * kraft (8%) e tecido (15%) no mesmo orçamento, e um percentual único trataria
 * os três igual.
 */
export function customPartsConsumption(parts: CustomPartLine[]): {
  structureNetM2: number;
  structureGrossM2: number;
  structureCost: number;
  wrapNetM2: number;
  wrapGrossM2: number;
  wrapCost: number;
} {
  if (parts.length === 0) {
    /*
     * Sem peça não há caixa. O PHP lança DomainException (que vira 422); aqui a
     * mensagem é a mesma, para a tela dizer a mesma coisa que a API diria.
     */
    throw new Error(
      "O modelo livre precisa de ao menos uma peça. " +
        "Informe as chapas e folhas que serão cortadas, com medida e quantidade.",
    );
  }

  const totais = {
    structureNetM2: 0,
    structureGrossM2: 0,
    structureCost: 0,
    wrapNetM2: 0,
    wrapGrossM2: 0,
    wrapCost: 0,
  };

  for (const part of parts) {
    // Quantidade é POR CAIXA — o lote entra depois, com o resto do orçamento.
    const liquida = ((part.width_mm * part.length_mm) / MM2_PER_M2) * part.quantity;
    const bruta = liquida * (1 + part.waste_percent / 100);

    if (part.role === "wrap") {
      totais.wrapNetM2 += liquida;
      totais.wrapGrossM2 += bruta;
      totais.wrapCost += bruta * part.cost_per_m2;
    } else {
      totais.structureNetM2 += liquida;
      totais.structureGrossM2 += bruta;
      totais.structureCost += bruta * part.cost_per_m2;
    }
  }

  return totais;
}

/**
 * Área do REVESTIMENTO por peça, em m² — só na cartonagem rígida.
 *
 * A mesma planificação do cinza acrescida da virada em todas as bordas, mais a
 * espessura, porque o papel percorre a lateral do painel antes de dobrar.
 * Devolve 0 nos modelos dobrados, onde o material é um só.
 *
 * ⚠️ Espelha wrapAreaInSquareMeters() de BlankCalculator.php.
 */
export function wrapAreaInSquareMeters(
  model: BoxModel,
  widthMm: number,
  heightMm: number,
  depthMm: number,
  thicknessMm: number,
  lidMm?: LidDimensions | null,
  alturas: AlturasDoColarinho = {},
): number {
  if (!isRigid(model)) return 0;

  const t = thicknessMm;

  const panel = (w: number, h: number, d: number): number =>
    (w + 2 * h + 2 * t + 2 * TURN_IN_MM) * (d + 2 * h + 2 * t + 2 * TURN_IN_MM);

  /*
   * Caixa livro: AQUI a canaleta conta. O papel é uma folha só que cobre os
   * três painéis E os vãos entre eles — é ele que vira a dobradiça. Descontar
   * a canaleta daria uma folha curta demais para colar.
   */
  if (isBook(model)) {
    const l = bookLayout(model, widthMm, heightMm, depthMm, t);

    const capaAberta =
      2 * l.capaW + l.lombada + l.aba + l.magnetFlap + l.dobradicas * l.canaleta;

    const capa = (capaAberta + 2 * TURN_IN_MM) * (l.capaD + 2 * TURN_IN_MM);

    // Cada aba lateral é revestida como painel próprio: fica exposta pelos
    // dois lados ao abrir a caixa.
    const laterais =
      l.sideFlapCount *
      ((l.sideFlap + 2 * TURN_IN_MM) * (l.capaD + 2 * TURN_IN_MM));

    return (capa + laterais + panel(widthMm, heightMm, depthMm)) / MM2_PER_M2;
  }

  const lid =
    lidMm ?? defaultLidDimensions(model, widthMm, heightMm, depthMm, t)!;

  // Colarinho: só base e tampa aqui — o colarinho tem área própria, porque
  // pode ser outro material (ver collarWrapAreaInSquareMeters).
  if (isCollar(model)) {
    const l = collarLayout(model, widthMm, heightMm, depthMm, t, lid, alturas);

    const area = isCylindrical(model)
      ? roundWrapPiece(l.baseW, l.baseH, t) + roundWrapPiece(lid.widthMm, lid.heightMm, t)
      : panel(l.baseW, l.baseH, l.baseD) + panel(lid.widthMm, lid.heightMm, lid.depthMm);

    return area / MM2_PER_M2;
  }

  const area =
    panel(widthMm, heightMm, depthMm) +
    panel(lid.widthMm, lid.heightMm, lid.depthMm);

  return area / MM2_PER_M2;
}

/** Medidas físicas da tampa, em milímetros. */
export interface LidDimensions {
  widthMm: number;
  depthMm: number;
  heightMm: number;
}

/** Medidas da tampa informadas pelo usuário; null em um eixo = automático. */
export interface LidOverrides {
  lid_width_mm?: number | null;
  lid_depth_mm?: number | null;
  lid_height_mm?: number | null;
  /** De onde sai o K7, quanto a tampa passa da base. */
  sheet_params?: SheetParams | null;
}

/**
 * Dimensões FÍSICAS SUGERIDAS da tampa (não do plano de corte).
 *
 * Espelha BlankCalculator::defaultLidDimensions(). Responde "que tamanho tem
 * a peça", enquanto blankDimensions responde "quanto material comprar".
 *
 * É a fonte única consumida pelo painel de medidas, pelos campos do
 * formulário e pelo renderizador 3D — sem ela, as constantes de folga e de
 * altura da tampa acabariam duplicadas em três lugares.
 *
 * Devolve null para modelos sem tampa separada.
 */
export function defaultLidDimensions(
  model: BoxModel,
  widthMm: number,
  heightMm: number,
  depthMm: number,
  thicknessMm = 0,
  params?: SheetParams | null,
): LidDimensions | null {
  if (!hasSeparateLid(model)) return null;

  // Com colarinho, a tampa tem a seção da base; a altura sugerida também.
  if (measuresBase(model)) return { widthMm, depthMm, heightMm };

  // A tampa encaixa POR FORA da base: vence a folga de encaixe e a espessura
  // das paredes dela própria.
  // A tampa solta é exceção: usa o acréscimo do documento 3.8.1.3.
  const folga =
    model === "rigid_telescopic" || model === "tube"
      ? resolveSheetParams(params).lid_extra_mm
      : 2 * LID_CLEARANCE_MM + 2 * thicknessMm;

  // Num cilindro largura e profundidade são o mesmo diâmetro; devolver
  // valores diferentes produziria uma tampa oval.
  // A caixa redonda pode ser oval: quem iguala os dois eixos dela é o motor.
  const baseDepth = isCylindrical(model) && model !== "tube" ? widthMm : depthMm;

  // No colarinho base e tampa dividem a caixa fechada ao meio — e, com
  // pescoço, o que sobra depois dele. A caixa fechada é o vão mais três
  // espessuras: fundo da base, fundo do colarinho e teto da tampa.
  const altura = isNeck(model)
    ? (heightMm + 3 * thicknessMm - NECK_HEIGHT_RATIO * heightMm) / 2
    : isCollar(model)
      ? (heightMm + 3 * thicknessMm) / 2
      : heightMm * LID_HEIGHT_RATIO;

  return {
    widthMm: widthMm + folga,
    depthMm: baseDepth + folga,
    heightMm: altura,
  };
}

/** Geometria da família do colarinho, em mm. */
export interface CollarLayout {
  /** Colarinho por fora: medida interna mais as duas paredes dele. */
  collarW: number;
  collarD: number;
  /** Altura total do colarinho, que é uma bandeja com fundo. */
  collarH: number;
  /** Base: a MESMA seção da tampa — é o que alinha as paredes fechada. */
  baseW: number;
  baseD: number;
  baseH: number;
  /** Pescoço à mostra entre a tampa e a base; zero na caixa com colarinho. */
  neckH: number;
}

/** Pescoço sugerido, em fração da altura. ⚠️ Espelha NECK_HEIGHT_RATIO do PHP. */
const NECK_HEIGHT_RATIO = 0.15;

/**
 * Geometria da família do colarinho.
 *
 * ⚠️ Espelha BlankCalculator::collarLayout() — inclusive as recusas, com as
 * mesmas mensagens: o motor não precifica peça que não fecha.
 */
export function collarLayout(
  model: BoxModel,
  widthMm: number,
  heightMm: number,
  depthMm: number,
  t: number,
  lid: LidDimensions,
  alturas: AlturasDoColarinho = {},
): CollarLayout {
  // Na redonda a largura é o diâmetro, e a profundidade não existe.
  if (isCylindrical(model)) depthMm = widthMm;

  const fechada = heightMm + 3 * t;
  const ateOTeto = heightMm + t;

  let pescoco: number;
  let colarinho: number;

  if (isNeck(model)) {
    pescoco = alturas.neck_height_mm ?? NECK_HEIGHT_RATIO * heightMm;
    colarinho = ateOTeto;

    if (pescoco <= 0) {
      throw new Error(
        "Na caixa com pescoço, o pescoço precisa ter altura. Sem ele, use a caixa com colarinho.",
      );
    }
  } else {
    pescoco = 0;
    colarinho = alturas.collar_height_mm ?? ateOTeto;

    if (colarinho > ateOTeto + 0.001) {
      throw new Error(
        `O colarinho (${round(colarinho, 1)} mm) não cabe na caixa fechada: até o teto da ` +
          `tampa são ${round(ateOTeto, 1)} mm. Diminua a altura do colarinho.`,
      );
    }
  }

  const baseH = fechada - lid.heightMm - pescoco;

  if (baseH <= t) {
    throw new Error(
      `A tampa (${round(lid.heightMm, 1)} mm)` +
        (pescoco > 0 ? ` e o pescoço (${round(pescoco, 1)} mm)` : "") +
        ` não deixa base para segurar o colarinho: a caixa fechada tem ${round(fechada, 1)} mm. ` +
        "Diminua a altura da tampa" +
        (pescoco > 0 ? " ou a do pescoço" : "") +
        ".",
    );
  }

  if (t + colarinho <= baseH) {
    throw new Error(
      `O colarinho (${round(colarinho, 1)} mm) não passa da borda da base ` +
        `(${round(baseH - t, 1)} mm): a tampa não teria onde encaixar. Aumente a altura do ` +
        "colarinho ou diminua a da base, subindo a tampa.",
    );
  }

  return {
    collarW: widthMm + 2 * t,
    collarD: depthMm + 2 * t,
    collarH: colarinho,
    baseW: lid.widthMm,
    baseD: lid.depthMm,
    baseH,
    neckH: pescoco,
  };
}

/**
 * Área do revestimento do colarinho, em m² — zero fora da família.
 *
 * O papel cobre as duas faces das paredes e passa por cima da borda (duas
 * alturas e uma espessura, pela volta inteira mais a emenda), e ainda forra o
 * fundo do colarinho.
 *
 * ⚠️ Espelha collarWrapAreaInSquareMeters() de BlankCalculator.php.
 */
export function collarWrapAreaInSquareMeters(
  model: BoxModel,
  widthMm: number,
  heightMm: number,
  depthMm: number,
  thicknessMm: number,
  lidMm?: LidDimensions | null,
  alturas: AlturasDoColarinho = {},
): number {
  if (!isCollar(model)) return 0;

  const t = thicknessMm;
  const lid = lidMm ?? defaultLidDimensions(model, widthMm, heightMm, depthMm, t)!;
  const l = collarLayout(model, widthMm, heightMm, depthMm, t, lid, alturas);

  // Redonda: a volta é a circunferência de fora, e o forro do fundo é um disco
  // cobrado pelo quadrado de onde sai.
  const volta = isCylindrical(model) ? Math.PI * l.collarW : 2 * (l.collarW + l.collarD);

  const faixa = (volta + TURN_IN_MM) * (2 * l.collarH + t);
  const fundo = isCylindrical(model) ? widthMm ** 2 : widthMm * depthMm;

  return (faixa + fundo) / MM2_PER_M2;
}

/**
 * Medidas efetivas: o que o usuário informou, ou a sugestão.
 *
 * Cada eixo é independente — dá para fixar só a altura da tampa e deixar
 * largura e profundidade acompanhando a base.
 */
export function resolveLidDimensions(
  model: BoxModel,
  widthMm: number,
  heightMm: number,
  depthMm: number,
  thicknessMm = 0,
  overrides: LidOverrides = {},
): LidDimensions | null {
  const padrao = defaultLidDimensions(
    model,
    widthMm,
    heightMm,
    depthMm,
    thicknessMm,
    overrides.sheet_params,
  );

  if (!padrao) return null;

  // A seção não é escolha: é a mesma da base.
  if (measuresBase(model)) {
    return { ...padrao, heightMm: overrides.lid_height_mm ?? padrao.heightMm };
  }

  return {
    widthMm: overrides.lid_width_mm ?? padrao.widthMm,
    depthMm: overrides.lid_depth_mm ?? padrao.depthMm,
    heightMm: overrides.lid_height_mm ?? padrao.heightMm,
  };
}

/**
 * Dimensões do plano de corte (blank) em milímetros.
 *
 * Não é a soma das 6 faces: uma embalagem é uma chapa única dobrada, com abas
 * de colagem e de fechamento que se sobrepõem. Somar faces subestima o consumo
 * de material — num RSC, em 15–30%.
 */
export function blankDimensions(
  model: BoxModel,
  widthMm: number,
  heightMm: number,
  depthMm: number,
  thicknessMm = 0,
  /** Medidas efetivas da tampa; null usa a sugestão. */
  lidMm: LidDimensions | null = null,
  /** Alturas do colarinho e do pescoço; só a família do colarinho lê. */
  alturas: AlturasDoColarinho = {},
): BlankDimensions {
  const t = thicknessMm; // compensação de dobra: cada vinco consome ~1 espessura

  switch (model) {
    case "rsc":
      return {
        width: 2 * (widthMm + depthMm) + GLUE_FLAP_MM + 4 * t,
        height: heightMm + depthMm + 2 * t,
      };

    case "tray": {
      // Base (fundo + 4 paredes rebatidas)
      const baseW = widthMm + 2 * heightMm + 2 * t;
      const baseH = depthMm + 2 * heightMm + 2 * t;

      // Tampa: planificação das medidas físicas EFETIVAS. Usar a sugestão
      // aqui faria uma tampa customizada mais alta sair de graça.
      const lid =
        lidMm ?? defaultLidDimensions(model, widthMm, heightMm, depthMm, t)!;

      const lidW = lid.widthMm + 2 * lid.heightMm;
      const lidH = lid.depthMm + 2 * lid.heightMm;

      // Duas peças reduzidas a um retângulo de área equivalente.
      const totalArea = baseW * baseH + lidW * lidH;
      const width = Math.max(baseW, lidW);

      return { width, height: totalArea / width };
    }

    /*
     * Cartonagem rígida: este blank é o do PAPELÃO CINZA. O revestimento tem
     * área própria — ver wrapAreaInSquareMeters().
     *
     * Cada peça é uma cruz: o fundo com as quatro paredes ao redor. Diferente
     * da bandeja dobrada, a cruz aqui não é vincada — é o desenho de corte de
     * cinco painéis que serão colados em esquadro. Para o consumo de chapa dá
     * no mesmo, e os quatro cantos vazios são apara já coberta pelo desperdício.
     *
     * ⚠️ Espelha rigidTelescopicBlank() de BlankCalculator.php.
     */
    case "rigid_telescopic": {
      const lid =
        lidMm ?? defaultLidDimensions(model, widthMm, heightMm, depthMm, t)!;

      const baseW = widthMm + 2 * heightMm + 2 * t + RIGID_TRIM_MM;
      const baseH = depthMm + 2 * heightMm + 2 * t + RIGID_TRIM_MM;

      const lidW = lid.widthMm + 2 * lid.heightMm + 2 * t + RIGID_TRIM_MM;
      const lidH = lid.depthMm + 2 * lid.heightMm + 2 * t + RIGID_TRIM_MM;

      const totalArea = baseW * baseH + lidW * lidH;
      const width = Math.max(baseW, lidW);

      return { width, height: totalArea / width };
    }

    /*
     * Família do colarinho: base + tampa (mesma seção) + o colarinho, as três
     * na cruz da tampa solta. ⚠️ Espelha rigidCollarBlank() de BlankCalculator.php.
     */
    case "rigid_collar":
    case "rigid_neck":
    case "rigid_round_collar":
    case "rigid_round_neck": {
      const lid =
        lidMm ?? defaultLidDimensions(model, widthMm, heightMm, depthMm, t)!;
      const l = collarLayout(model, widthMm, heightMm, depthMm, t, lid, alturas);

      // Redonda: três copos de cinza enrolado. ⚠️ Mesma ordem do PHP.
      if (isCylindrical(model)) {
        const pecas = [
          roundCup(l.baseW, l.baseH, t),
          roundCup(lid.widthMm, lid.heightMm, t),
          roundCup(widthMm, l.collarH, t),
        ];

        const totalArea = pecas.reduce((soma, p) => soma + p.area, 0);
        const width = Math.max(...pecas.map((p) => p.corpo));

        return { width, height: totalArea / width };
      }

      const baseW = l.baseW + 2 * l.baseH + 2 * t + RIGID_TRIM_MM;
      const baseH = l.baseD + 2 * l.baseH + 2 * t + RIGID_TRIM_MM;

      const lidW = lid.widthMm + 2 * lid.heightMm + 2 * t + RIGID_TRIM_MM;
      const lidH = lid.depthMm + 2 * lid.heightMm + 2 * t + RIGID_TRIM_MM;

      const colarW = widthMm + 2 * l.collarH + 2 * t + RIGID_TRIM_MM;
      const colarH = depthMm + 2 * l.collarH + 2 * t + RIGID_TRIM_MM;

      const totalArea = baseW * baseH + lidW * lidH + colarW * colarH;
      const width = Math.max(baseW, lidW, colarW);

      return { width, height: totalArea / width };
    }

    /*
     * Caixa livro: capa de painéis + berço de quatro paredes.
     *
     * A CANALETA NÃO ENTRA AQUI, e é o que separa este modelo dos demais: os
     * painéis da capa são cortados separados, e o vão entre eles é ar —
     * papelão que ninguém compra. Somá-lo cobraria do cliente o espaço vazio
     * da dobradiça. Ele reaparece em wrapAreaInSquareMeters(), onde é real.
     *
     * ⚠️ Espelha bookBlank() de BlankCalculator.php.
     */
    case "rigid_book":
    case "rigid_book_flap":
    case "rigid_magnet":
    case "rigid_magnet_side":
    case "rigid_magnet_wrap": {
      const l = bookLayout(model, widthMm, heightMm, depthMm, t);

      const capaCorrida =
        2 * l.capaW + l.lombada + l.aba + l.magnetFlap + RIGID_TRIM_MM;
      const capaAltura = l.capaD + RIGID_TRIM_MM;

      const areaLaterais = l.sideFlapCount * (l.sideFlap * l.capaD);

      const bercoCruzW = widthMm + 2 * heightMm + 2 * t + RIGID_TRIM_MM;
      const bercoCruzH = depthMm + 2 * heightMm + 2 * t + RIGID_TRIM_MM;

      const totalArea =
        capaCorrida * capaAltura + areaLaterais + bercoCruzW * bercoCruzH;

      const width = Math.max(capaCorrida, bercoCruzW);

      return { width, height: totalArea / width };
    }

    case "pouch":
      return {
        width: widthMm + 2 * SEAL_MM,
        height: 2 * heightMm + depthMm + 2 * SEAL_MM,
      };

    case "sleeve":
    case "drawer": {
      // Caixa luva e caixa gaveta: gaveta interna (bandeja) + luva externa.
      //
      // A luva envolve a gaveta JÁ MONTADA — vence as paredes dela (duas
      // espessuras por eixo) mais a folga de deslize. Dimensioná-la pela
      // caixa "por fora" produziria uma gaveta que não entra.
      //
      // A única diferença entre os dois é o FUNDO da luva: a caixa luva é
      // aberta nas duas pontas, a gaveta tem um painel do tamanho da boca
      // fechando a de trás. Espelha BlankCalculator::luvaComGavetaBlank().
      const gavetaW = widthMm + 2 * heightMm + 2 * t;
      const gavetaH = depthMm + 2 * heightMm + 2 * t;

      const secaoLargura = widthMm + 2 * t + LID_CLEARANCE_MM;
      const secaoAltura = heightMm + 2 * t + LID_CLEARANCE_MM;

      const luvaW = 2 * (secaoLargura + secaoAltura) + GLUE_FLAP_MM;
      const luvaH = depthMm;

      let totalArea = gavetaW * gavetaH + luvaW * luvaH;

      if (model === "drawer") {
        totalArea += secaoLargura * secaoAltura;
      }
      const width = Math.max(gavetaW, luvaW);

      return { width, height: totalArea / width };
    }

    case "tube": {
      // A largura é o DIÂMETRO; a profundidade é ignorada.
      //
      // O corpo é planificado pela circunferência da LINHA MÉDIA da parede:
      // enrolar uma chapa faz a face externa percorrer caminho maior que a
      // interna, e usar o diâmetro interno produziria um tubo que não fecha.
      const bodyW = Math.PI * (widthMm + t) + GLUE_FLAP_MM;

      // Os discos são orçados pelo QUADRADO que os circunscreve: recortar um
      // disco descarta os cantos, e esse descarte é consumo real de material.
      let totalArea = bodyW * heightMm + widthMm ** 2;
      let widest = Math.max(bodyW, widthMm);

      const lid =
        lidMm ?? defaultLidDimensions(model, widthMm, heightMm, depthMm, t);

      if (lid) {
        const lidSkirtW = Math.PI * (lid.widthMm + t) + GLUE_FLAP_MM;

        totalArea += lidSkirtW * lid.heightMm + lid.widthMm ** 2;
        widest = Math.max(widest, lidSkirtW, lid.widthMm);
      }

      return { width: widest, height: totalArea / widest };
    }

    // Só existem na cobrança por folha: ver foldableBoxPieces() e basePiecesAlone().
    case "rigid_foldable":
    case "rigid_basket":
    case "free":
      /*
       * O modelo livre não tem planificação — chegar aqui é erro de quem
       * chamou, não entrada inválida do usuário.
       *
       * calculatePricing() desvia antes, em isFree(). Devolver {0,0} em
       * silêncio seria pior que estourar: produziria uma área zero que se
       * propaga até um preço só de mão de obra, plausível e errado.
       */
      throw new Error(
        "blankDimensions não se aplica ao modelo livre — as peças vêm de custom_parts.",
      );
  }
}

/**
 * O vão livre dentro da caixa, que é o que o berço veste. Só a família do
 * colarinho o tem diferente das medidas informadas.
 */
export function boxInterior(
  spec: QuoteSpecification,
  t: number,
): { width: number; height: number; depth: number } {
  const { box_model: model, width_mm: w, height_mm: h, sheet_params: params } = spec;
  // Redonda: um diâmetro só, seja qual for a profundidade recebida.
  const d = isCylindrical(model) && !isOval(model, params) ? w : spec.depth_mm;

  if (!isCollar(model)) return { width: w, height: h, depth: d };

  const lid = resolveLidDimensions(model, w, h, spec.depth_mm, 0, spec);
  const tampa = lid?.heightMm ?? 0;
  const acima = tampa + (isNeck(model) ? neckHeight(h, tampa, spec.neck_height_mm) : 0);

  if (isCylindrical(model)) {
    return roundCollarInterior(w, h, spec.depth_mm, acima, t, params);
  }

  const colarinho = collarMeasures(
    w,
    h,
    spec.depth_mm,
    acima,
    isNeck(model) ? null : spec.collar_height_mm,
    t,
    params,
  );

  return collarInterior(h, acima, colarinho, t, params);
}

/* ────────────────────────────────────────────────────────────────────────────
 * Berços de acomodação — espelha CradleCalculator.php
 * ──────────────────────────────────────────────────────────────────────────── */

/** ⚠️ Espelham as constantes de CradleCalculator.php. */
export const CRADLE_CLEARANCE_MM = 1;
const DEFAULT_STRIP_THICKNESS_MM = 1.9;
const STRIP_TRIM_MM = 4;

/** Minutos que cada tipo de berço acrescenta. ⚠️ Espelha extraProductionMinutes(). */
export function cradleExtraMinutes(type: CradleType): number {
  switch (type) {
    case "foam":
      return 1.5;
    case "board_niche":
      return 8;
    case "paper_niche":
      return 4.5;
    case "paper_fold":
      return 2;
    case "divider_grid":
      return 3.5;
  }
}

/** Cobrado por volume (m³) em vez de área (m²)? */
export function isCradleVolumetric(type: CradleType): boolean {
  return type === "foam";
}

/**
 * O que um berço consome, na grandeza que o tipo dele cobra.
 *
 * ⚠️ Espelha CradleCalculator::consumption() passo a passo. As dimensões que
 * entram são as INTERNAS da caixa: o berço veste o vão útil, com folga para
 * entrar.
 */
export function cradleConsumption(
  type: CradleType,
  widthMm: number,
  heightMm: number,
  depthMm: number,
  rows = 1,
  columns = 1,
  heightRatio = 1,
  stripThicknessMm = 0,
): { area_m2: number; volume_m3: number; strips: number } {
  const w = Math.max(widthMm - 2 * CRADLE_CLEARANCE_MM, 0);
  const d = Math.max(depthMm - 2 * CRADLE_CLEARANCE_MM, 0);
  const h = Math.max(heightMm * heightRatio, 0);

  switch (type) {
    /*
     * Espuma: o bloco inteiro. O nicho recortado NÃO é descontado — o vazio
     * sai de um bloco já comprado, e o miolo é sobra. Descontá-lo faria o
     * berço mais elaborado sair mais barato que o simples.
     */
    case "foam":
      return { area_m2: 0, volume_m3: (w * d * h) / MM3_PER_M3, strips: 0 };

    // Nichos de cartonagem: fundo + quatro paredes, uma bandeja rasa.
    case "board_niche":
      return {
        area_m2: ((w + 2 * h) * (d + 2 * h)) / MM2_PER_M2,
        volume_m3: 0,
        strips: 0,
      };

    // Base de cartonagem MAIS a colmeia de papel: mais área que o nicho
    // rígido apesar de mais barato — o papel é fino e a colmeia tem muitas
    // paredes.
    case "paper_niche":
      return {
        area_m2: (w * d + 2 * (w + d) * h) / MM2_PER_M2,
        volume_m3: 0,
        strips: 0,
      };

    // Peça única dobrada: a cruz clássica.
    case "paper_fold":
      return {
        area_m2: ((w + 2 * h) * (d + 2 * h)) / MM2_PER_M2,
        volume_m3: 0,
        strips: 0,
      };

    case "divider_grid": {
      const transversais = Math.max(rows - 1, 0);
      const longitudinais = Math.max(columns - 1, 0);

      if (transversais + longitudinais === 0) {
        return { area_m2: 0, volume_m3: 0, strips: 0 };
      }

      const espessura =
        stripThicknessMm > 0 ? stripThicknessMm : DEFAULT_STRIP_THICKNESS_MM;

      /*
       * Cada tira perde a espessura das que a cruzam — sem isso a grade não
       * fecha no vão e as tiras estufam as paredes. A ranhura fêmea-fêmea não
       * desconta área: é um rasgo, e o que sai dele é apara.
       */
      const compTransversal =
        Math.max(w - longitudinais * espessura, 0) + STRIP_TRIM_MM;
      const compLongitudinal =
        Math.max(d - transversais * espessura, 0) + STRIP_TRIM_MM;

      const area =
        transversais * (compTransversal * h) +
        longitudinais * (compLongitudinal * h);

      return {
        area_m2: area / MM2_PER_M2,
        volume_m3: 0,
        strips: transversais + longitudinais,
      };
    }
  }
}

/* ────────────────────────────────────────────────────────────────────────────
 * Hora-empresa — espelha CompanyHourCalculator::compute() do PHP
 * ──────────────────────────────────────────────────────────────────────────── */

/**
 * Os três cenários, na ordem em que a interface exibe.
 *
 * ⚠️ Espelha EfficiencyScenario::comparison(), label() e description().
 * Do otimista ao conservador: a leitura de cima para baixo mostra o custo
 * SUBINDO conforme a estimativa fica realista, que é a lição do painel.
 */
export const EFFICIENCY_SCENARIOS: {
  percent: EfficiencyPercent;
  label: string;
  description: string;
}[] = [
  {
    percent: 100,
    label: "Sem eficiência (otimista)",
    description:
      "Considera que toda hora paga é hora produzida. Subestima o custo.",
  },
  {
    percent: 85,
    label: "Recomendado (equilibrado)",
    description: "Reserva 15% para setup, ajustes e imprevistos do dia a dia.",
  },
  {
    percent: 75,
    label: "Conservador (muitos imprevistos)",
    description:
      "Para operações com muita troca de pedido, retrabalho ou atendimento.",
  },
];

export interface CompanyHourArgs {
  /** Só as despesas ATIVAS; a tela filtra antes de chamar. */
  fixedCostAmounts: number[];
  equipment: { purchase_value: number; useful_life_months: number }[];
  params: CompanyHourParams;
}

/**
 * Custo da hora e do minuto da empresa, calculado no navegador.
 *
 * ⚠️ Espelha CompanyHourCalculator::compute() passo a passo, incluindo a ORDEM
 * dos arredondamentos. Divergir aqui faz a tela de configuração mostrar uma
 * hora e o motor de preço cobrar outra — e o usuário descobre isso pelo
 * orçamento errado, não por um erro na tela.
 *
 * Existe para que mexer na jornada, no fator ou no botão de depreciação
 * recalcule na hora, sem uma ida ao servidor por caractere digitado.
 */
export function calculateCompanyHour({
  fixedCostAmounts,
  equipment,
  params,
}: CompanyHourArgs): CompanyHourBreakdown {
  const fixedCostsTotal = round(
    fixedCostAmounts.reduce((total, value) => total + value, 0),
    2,
  );

  /*
   * Cada máquina é arredondada ANTES de entrar no total — o mesmo que o
   * append `monthly_depreciation` faz para a tela. Somar os valores cheios
   * daria um total que não fecha com a soma das linhas que o usuário vê.
   */
  const depreciationTotal = round(
    equipment.reduce(
      (total, m) =>
        total +
        (m.useful_life_months > 0
          ? round(m.purchase_value / m.useful_life_months, 2)
          : 0),
      0,
    ),
    2,
  );

  const costBase = round(
    fixedCostsTotal + (params.include_depreciation ? depreciationTotal : 0),
    2,
  );

  const monthlyHours = params.hours_per_day * params.days_per_month;

  if (monthlyHours <= 0) {
    throw new Error(
      "Informe as horas por dia e os dias por mês: sem jornada não há hora produtiva para ratear os custos.",
    );
  }

  const scenario = (
    cenario: (typeof EFFICIENCY_SCENARIOS)[number],
  ): EfficiencyScenarioResult => {
    const productiveHours = monthlyHours * (cenario.percent / 100);

    // 2 casas na hora: é o número que a tela exibe e o usuário confere.
    const hourCost = round(costBase / productiveHours, 2);

    /*
     * O minuto deriva da hora JÁ ARREDONDADA. Quem multiplicar o custo do
     * minuto por 60 na calculadora precisa chegar exatamente no custo da hora
     * que está na tela — um centavo de diferença entre dois números exibidos
     * lado a lado destrói a confiança na conta inteira.
     */
    const minuteCost = round(hourCost / 60, 4);

    return {
      efficiency_percent: cenario.percent,
      label: cenario.label,
      description: cenario.description,
      productive_hours: round(productiveHours, 2),
      hour_cost: hourCost,
      minute_cost: minuteCost,
    };
  };

  const ativo =
    EFFICIENCY_SCENARIOS.find((c) => c.percent === params.efficiency_percent) ??
    EFFICIENCY_SCENARIOS[1];

  return {
    parameters: params,
    cost_base: {
      fixed_costs: fixedCostsTotal,
      depreciation: params.include_depreciation ? depreciationTotal : 0,
      total: costBase,
    },
    monthly_hours: round(monthlyHours, 2),

    /*
     * Usa o total CHEIO do parque, e não a parcela que entrou na base: a
     * pergunta "quanto de máquina tem nesta caixa" não muda porque o usuário
     * desligou o botão — desligar muda como ele COBRA, não o que consome.
     */
    depreciation_per_unit:
      params.monthly_production_volume > 0
        ? round(depreciationTotal / params.monthly_production_volume, 4)
        : 0,

    active_scenario: scenario(ativo),
    comparison: EFFICIENCY_SCENARIOS.map(scenario),
  };
}

/* ────────────────────────────────────────────────────────────────────────────
 * Precificação — espelha PricingEngine.php
 * ──────────────────────────────────────────────────────────────────────────── */

export interface CalculateArgs {
  spec: QuoteSpecification;
  material: Material;
  settings: CostSettings;
}

/**
 * Cadeia de cálculo:
 *   área líquida ─(+desperdício)→ área bruta ─(×R$/m²)→ custo material
 *   tempo ─→ mão de obra + hora-máquina + energia
 *   custo direto ─(+rateio)→ CMV ─(+lucro)→ preço ─(+impostos)→ preço final
 */
export function calculatePricing({
  spec,
  material,
  settings,
}: CalculateArgs): PricingBreakdown {
  // ── 1. Geometria ──────────────────────────────────────────────────────────
  let lid: LidDimensions | null;
  let blank: { width: number; height: number };
  let netAreaPerUnit: number;
  let grossAreaPerUnit: number;
  let materialCost: number;
  let netWrapAreaPerUnit: number;
  let grossWrapAreaPerUnit: number;
  let wrapCost: number;
  let netCollarWrapAreaPerUnit = 0;
  let sheetLines: SheetPieceLine[] = [];

  // O vão que o berço veste.
  const vao = boxInterior(spec, material.thickness_mm ?? 0);

  if (isFree(spec.box_model)) {
    /*
     * Modelo livre: não há equação a aplicar.
     *
     * Todos os outros modelos derivam a planificação de largura, altura e
     * profundidade. Aqui a construção é desconhecida — é a caixa que o cliente
     * desenhou — e quem mede é o usuário. O motor apenas soma o que ele mediu.
     */
    const consumo = customPartsConsumption(spec.custom_parts ?? []);

    lid = null;

    // Não existe UM blank: existem N retângulos. Zero é a resposta honesta, e é
    // o que a ficha técnica lê para listar as peças em vez de desenhar.
    blank = { width: 0, height: 0 };

    netAreaPerUnit = consumo.structureNetM2;
    grossAreaPerUnit = consumo.structureGrossM2;
    materialCost = consumo.structureCost;

    netWrapAreaPerUnit = consumo.wrapNetM2;
    grossWrapAreaPerUnit = consumo.wrapGrossM2;
    wrapCost = consumo.wrapCost;
  } else if (usesSheetPieces(spec.box_model)) {
    /*
     * Cobrado por FOLHA: a caixa é uma lista de peças, cada uma com o próprio
     * material, e o custo é a parte da folha que ela gasta.
     */
    lid = resolveLidDimensions(
      spec.box_model,
      spec.width_mm,
      spec.height_mm,
      spec.depth_mm,
      0,
      spec,
    );

    let pecas: SheetPiece[];

    if (spec.box_model === "rigid_magnet") {
      // A tampa é a capa: não há peça de tampa com medidas próprias.
      pecas = magnetBoxPieces(spec.width_mm, spec.height_mm, spec.depth_mm, spec.sheet_params);
    } else if (spec.box_model === "rigid_book") {
      pecas = bookBoxPieces(spec.width_mm, spec.height_mm, spec.depth_mm, spec.sheet_params);
    } else if (spec.box_model === "drawer") {
      pecas = drawerBoxPieces(spec.width_mm, spec.height_mm, spec.depth_mm, spec.sheet_params);
    } else if (spec.box_model === "rigid_foldable") {
      pecas = foldableBoxPieces(spec.width_mm, spec.height_mm, spec.depth_mm, spec.sheet_params);
    } else if (spec.box_model === "rigid_basket") {
      pecas = basePiecesAlone(spec.width_mm, spec.height_mm, spec.depth_mm, spec.sheet_params);
    } else if (!lid) {
      throw new Error("Este modelo precisa de uma tampa.");
    } else if (isCollar(spec.box_model) && isCylindrical(spec.box_model)) {
      const t = material.thickness_mm ?? 0;
      // As mesmas regras do colarinho quadrado, logo abaixo.
      const comPescoco = isNeck(spec.box_model);
      const acima =
        lid.heightMm +
        (comPescoco ? neckHeight(spec.height_mm, lid.heightMm, spec.neck_height_mm) : 0);

      if (!isOval(spec.box_model, spec.sheet_params)) lid = { ...lid, depthMm: lid.widthMm };

      pecas = roundCollarBoxPieces(
        spec.width_mm,
        spec.height_mm,
        spec.depth_mm,
        lid.heightMm,
        collarHeight(spec.height_mm, acima, comPescoco ? null : spec.collar_height_mm, t),
        spec.sheet_params,
      );
    } else if (measuresBase(spec.box_model)) {
      const t = material.thickness_mm ?? 0;
      // Com pescoço a tampa para antes, e o colarinho cresce o que fica à mostra.
      const comPescoco = isNeck(spec.box_model);
      const acima =
        lid.heightMm +
        (comPescoco ? neckHeight(spec.height_mm, lid.heightMm, spec.neck_height_mm) : 0);
      const colarinho = collarMeasures(
        spec.width_mm,
        spec.height_mm,
        spec.depth_mm,
        acima,
        comPescoco ? null : spec.collar_height_mm,
        t,
        spec.sheet_params,
      );

      pecas = collarBoxPieces(
        spec.width_mm,
        spec.height_mm,
        spec.depth_mm,
        lid.heightMm,
        colarinho,
        spec.sheet_params,
      );
    } else if (spec.box_model === "tube") {
      // Redonda: um diâmetro só, seja qual for a profundidade recebida.
      if (!isOval(spec.box_model, spec.sheet_params)) {
        lid = { ...lid, depthMm: lid.widthMm };
      }

      pecas = roundBoxPieces(
        spec.width_mm,
        spec.height_mm,
        spec.depth_mm,
        lid,
        spec.sheet_params,
      );
    } else {
      pecas = liftOffLidPieces(
        spec.width_mm,
        spec.height_mm,
        spec.depth_mm,
        lid,
        spec.sheet_params,
      );
    }

    const redonda = isCylindrical(spec.box_model) && !isOval(spec.box_model, spec.sheet_params);

    pecas = [
      ...pecas,
      ...elevationPlatePieces(
        spec.width_mm,
        redonda ? spec.width_mm : spec.depth_mm,
        spec.sheet_params,
      ),
    ];

    const consumo = sheetConsumption(spec, material, pecas);

    sheetLines = consumo.lines;
    netAreaPerUnit = consumo.structure.net;
    grossAreaPerUnit = consumo.structure.gross;
    materialCost = consumo.structure.cost;
    netWrapAreaPerUnit = consumo.wrap.net;
    wrapCost = consumo.wrap.cost;
    netCollarWrapAreaPerUnit = consumo.collarWrapNet;

    // São várias chapas, e não uma planificação: ver o modelo livre.
    blank = { width: 0, height: 0 };
  } else {
    // A tampa é resolvida ANTES do plano de corte: o consumo de material precisa
    // refletir a tampa REAL, não a sugerida.
    lid = resolveLidDimensions(
      spec.box_model,
      spec.width_mm,
      spec.height_mm,
      spec.depth_mm,
      material.thickness_mm ?? 0,
      spec,
    );

    blank = blankDimensions(
      spec.box_model,
      spec.width_mm,
      spec.height_mm,
      spec.depth_mm,
      material.thickness_mm ?? 0,
      lid,
      alturasDoColarinho(spec),
    );

    netAreaPerUnit = (blank.width * blank.height) / MM2_PER_M2;

    // Desperdício incide sobre a ÁREA (aparas, refile, setup), não sobre o custo.
    grossAreaPerUnit = netAreaPerUnit * (1 + spec.waste_percent / 100);

    /*
     * ── 2. Matéria-prima ──────────────────────────────────────────────────
     *
     * Sem custo por m² não há cálculo de área: é ímã (contado) ou espuma
     * (comprada em bloco). ⚠️ Espelha a DomainException de
     * Material::costPerSquareMeter(); tratar o null como zero produziria uma
     * caixa de graça — plausível na tela e errada na conta.
     */
    if (material.cost_per_m2 === null) {
      throw new Error(
        `"${material.name}" é cotado por peça ou por bloco e não tem custo por m². ` +
          "Escolha um material medido em área, como papelão ou papel.",
      );
    }

    materialCost = grossAreaPerUnit * material.cost_per_m2;

    /*
     * Revestimento: a segunda área da cartonagem rígida.
     *
     * O papel cobre o cinza e vira sobre as bordas, então consome MAIS chapa que
     * a estrutura — e custa mais por m². Tratar os dois como um material só
     * subestimaria justamente o mais caro. O desperdício incide igual: a mesma
     * guilhotina, as mesmas aparas.
     */
    netWrapAreaPerUnit = wrapAreaInSquareMeters(
      spec.box_model,
      spec.width_mm,
      spec.height_mm,
      spec.depth_mm,
      material.thickness_mm ?? 0,
      lid,
      alturasDoColarinho(spec),
    );

    grossWrapAreaPerUnit = netWrapAreaPerUnit * (1 + spec.waste_percent / 100);

    wrapCost =
      spec.wrap_cost_per_m2 == null ? 0 : grossWrapAreaPerUnit * spec.wrap_cost_per_m2;

    /*
     * Revestimento do colarinho: área própria, preço próprio. Sem material
     * próprio ele é revestido — e cobrado — com o papel da caixa; sem papel
     * nenhum, nada. ⚠️ Mesma ordem de contas do PricingEngine.php.
     */
    netCollarWrapAreaPerUnit = collarWrapAreaInSquareMeters(
      spec.box_model,
      spec.width_mm,
      spec.height_mm,
      spec.depth_mm,
      material.thickness_mm ?? 0,
      lid,
      alturasDoColarinho(spec),
    );

    const custoDoColarinho =
      isCollar(spec.box_model)
        ? (spec.collar_wrap_cost_per_m2 ?? spec.wrap_cost_per_m2 ?? null)
        : null;

    if (custoDoColarinho != null) {
      wrapCost +=
        netCollarWrapAreaPerUnit * (1 + spec.waste_percent / 100) * custoDoColarinho;
    }
  }

  const grossAreaTotal = grossAreaPerUnit * spec.quantity;

  /*
   * Ferragem: contada, não medida. Sem desperdício percentual em cima — ímã
   * não tem apara, e quem quebra um lança a perda na quantidade, onde ela é
   * visível e discutível.
   */
  const hardwareCost = (spec.hardware ?? []).reduce(
    (total, item) => total + item.cost_per_piece * item.quantity,
    0,
  );

  /*
   * Berço de acomodação. A grandeza depende do TIPO: espuma é volume, o resto
   * é área. O desperdício incide nos dois — a espuma também tem apara de
   * corte, e ignorá-la faria o berço mais caro parecer o único sem perda.
   */
  let cradleCost = 0;
  let cradleMinutes = 0;
  let cradleAreaPerUnit = 0;
  let cradleVolumePerUnit = 0;
  let cradleLines: CradlePieceLine[] = [];

  if (spec.cradle && hasCradlePieces(spec.cradle.type, spec.cradle.layout)) {
    // Com os recortes desenhados: peças cobradas pela parte da folha, sem perda.
    const consumo = sheetConsumption<CradlePiece>(
      spec,
      material,
      cradlePieces(
        spec.cradle.type,
        vao,
        spec.cradle.height_ratio,
        isCylindrical(spec.box_model),
        spec.cradle.layout,
      ),
      spec.cradle.piece_costs ?? {},
    );

    cradleLines = consumo.lines;
    cradleAreaPerUnit = consumo.structure.net;
    cradleCost = consumo.structure.cost + consumo.wrap.cost;
    cradleMinutes = cradleExtraMinutes(spec.cradle.type);
  } else if (spec.cradle) {
    const c = cradleConsumption(
      spec.cradle.type,
      vao.width,
      vao.height,
      vao.depth,
      spec.cradle.rows,
      spec.cradle.columns,
      spec.cradle.height_ratio,
      spec.cradle.strip_thickness_mm,
    );

    cradleAreaPerUnit = c.area_m2;
    cradleVolumePerUnit = c.volume_m3;

    const grandeza = isCradleVolumetric(spec.cradle.type)
      ? cradleVolumePerUnit
      : cradleAreaPerUnit;

    cradleCost =
      grandeza * (1 + spec.waste_percent / 100) * spec.cradle.cost_per_unit;

    cradleMinutes = cradleExtraMinutes(spec.cradle.type);
  }

  // As linhas digitadas valem em qualquer modelo, inclusive no livre.
  const extras = extraConsumption(
    spec.extra_lines ?? [],
    spec.extra_costs ?? {},
    spec.quantity,
    spec.waste_percent,
  );
  const extraCost = extras.cost;

  // ── 3. Mão de obra e operacional ──────────────────────────────────────────
  // O tempo do berço entra na jornada da peça: é trabalho real, e deixá-lo de
  // fora faria a mão de obra da caixa com nichos custar o mesmo que a de uma
  // caixa vazia.
  const hours =
    (spec.production_minutes_per_unit + cradleMinutes) / MINUTES_PER_HOUR;

  /*
   * Dois regimes de custo indireto, e nunca os dois ao mesmo tempo.
   *
   * ESTIMATIVA (modo desligado, comportamento histórico): mão de obra por R$/h
   * digitado, indiretos por percentual sobre o custo direto. Dois palpites.
   *
   * HORA-EMPRESA (modo ligado): o minuto já carrega a despesa fixa real da
   * empresa, rateada pelas horas que de fato produzem.
   *
   * O rateio percentual ZERA no segundo regime porque cobra exatamente as
   * mesmas despesas — mantê-lo somaria aluguel sobre aluguel, com o erro
   * crescendo junto com o tempo de produção da peça.
   *
   * Espelha PricingEngine.php passo a passo; divergir aqui quebra a paridade.
   */
  const companyMinuteCost = settings.use_company_hour
    ? (settings.company_minute_cost ?? null)
    : null;

  const laborCost =
    companyMinuteCost !== null
      ? (spec.production_minutes_per_unit + cradleMinutes) * companyMinuteCost
      : hours * settings.labor_hour_rate;

  // Com o modo ligado e depreciação inclusa, este campo passa a valer
  // MANUTENÇÃO apenas — a depreciação já entrou pela hora-empresa.
  const machineCost = hours * settings.machine_hour_rate;
  const energyCost = hours * settings.machine_power_kw * settings.energy_tariff_per_kwh;

  // ── 4. CMV ────────────────────────────────────────────────────────────────
  const directCost =
    materialCost +
    wrapCost +
    hardwareCost +
    cradleCost +
    extraCost +
    laborCost +
    machineCost +
    energyCost;

  const overheadCost =
    companyMinuteCost !== null ? 0 : directCost * (settings.overhead_percent / 100);

  const rawUnitCost = directCost + overheadCost;

  // ── 5. Preço ──────────────────────────────────────────────────────────────
  const rawUnitPrice = applyProfitAndTax(
    rawUnitCost,
    spec.profit_margin_percent,
    spec.pricing_mode,
    settings.tax_percent,
  );

  // ── 6. Totais ─────────────────────────────────────────────────────────────
  const unit_cost = money(rawUnitCost);
  const unit_price = money(rawUnitPrice);

  const total_cost = money(unit_cost * spec.quantity, 2);
  const total_price = money(unit_price * spec.quantity, 2);
  const tax_amount = money(total_price * (settings.tax_percent / 100), 2);
  const profit_amount = money(total_price - total_cost - tax_amount, 2);

  return {
    area_m2_per_unit: round(netAreaPerUnit, 6),
    area_m2_total: round(grossAreaTotal, 6),
    blank_width_mm: round(blank.width, 2),
    blank_height_mm: round(blank.height, 2),
    wrap_area_m2_per_unit: round(netWrapAreaPerUnit, 6),
    collar_wrap_area_m2_per_unit: round(netCollarWrapAreaPerUnit, 6),
    cradle_area_m2_per_unit: round(cradleAreaPerUnit, 6),
    cradle_volume_m3_per_unit: round(cradleVolumePerUnit, 9),

    lid_width_mm: lid ? round(lid.widthMm, 2) : null,
    lid_depth_mm: lid ? round(lid.depthMm, 2) : null,
    lid_height_mm: lid ? round(lid.heightMm, 2) : null,

    material_cost: money(materialCost),
    wrap_cost: money(wrapCost),
    hardware_cost: money(hardwareCost),
    cradle_cost: money(cradleCost),
    cradle_minutes: round(cradleMinutes, 2),
    labor_cost: money(laborCost),
    machine_cost: money(machineCost),
    energy_cost: money(energyCost),
    overhead_cost: money(overheadCost),
    unit_cost,

    unit_price,
    total_cost,
    total_price,
    profit_amount,
    tax_amount,

    effective_margin_percent:
      total_price > 0 ? round((profit_amount / total_price) * 100, 2) : 0,

    /*
     * Frações sobre o PREÇO, não sobre o custo — sobre o custo elas somariam
     * sempre 100% e não diriam nada. O guarda de preço zero cobre o caminho
     * "margem zero com custo zero", que a suíte de paridade exercita.
     */
    material_share_percent:
      unit_price > 0
        ? round(
            ((materialCost + wrapCost + hardwareCost + cradleCost + extraCost) / unit_price) * 100,
            2,
          )
        : 0,

    labor_share_percent:
      unit_price > 0 ? round((laborCost / unit_price) * 100, 2) : 0,

    sheet_lines: sheetLines,
    cradle_lines: cradleLines,
    extra_cost: money(extraCost),
    extra_lines: extras.lines,
  };
}

/** Um material que só tem o custo por m²: cobrado por área mais perda. */
const semFolha = (cost_per_m2: number): PieceCost => ({
  cost_per_m2,
  sheet_cost: null,
  sheet_width_mm: null,
  sheet_length_mm: null,
  allow_rotation: true,
});

/**
 * Soma as peças cobradas por folha.
 *
 * ⚠️ Espelha PricingEngine::sheetConsumption(), na mesma ordem de contas — ver
 * lá por que a perda percentual não entra e o que acontece sem medida de folha.
 */
function sheetConsumption<P extends SheetPiece | CradlePiece = SheetPiece>(
  spec: QuoteSpecification,
  material: Material,
  pieces: P[],
  /** Só no berço: o material de cada peça, pela chave de material dela. */
  cradleCosts?: Record<string, PieceCost | null>,
) {
  type Linha = P & PieceStatus;
  const structure = { net: 0, gross: 0, cost: 0 };
  const wrap = { net: 0, gross: 0, cost: 0 };
  let collarWrapNet = 0;
  const lines: Linha[] = [];
  const escolhidos: Record<string, PieceCost | null | undefined> =
    cradleCosts ?? spec.piece_costs ?? {};

  for (const peca of pieces) {
    const ehPapelao = peca.role === "structure";
    const soma = ehPapelao ? structure : wrap;
    let custo: PieceCost | null;

    const chave = "material_key" in peca ? peca.material_key : peca.key;

    if (escolhidos[chave] !== undefined) {
      custo = escolhidos[chave] ?? null;
    } else if (ehPapelao && cradleCosts) {
      custo = semFolha(spec.cradle?.cost_per_unit ?? 0);
    } else if (ehPapelao) {
      if (material.cost_per_m2 === null) {
        throw new Error(
          `"${material.name}" é cotado por peça ou por bloco e não tem custo por m². ` +
            "Escolha um material medido em área, como papelão ou papel.",
        );
      }
      custo = semFolha(material.cost_per_m2);
    } else {
      // O colarinho usa o forro dele, ou o da caixa.
      const porM2 =
        (WITHOUT_DEFAULT_MATERIAL as readonly string[]).includes(peca.key)
          ? null
          : peca.group === "collar"
            ? (spec.collar_wrap_cost_per_m2 ?? spec.wrap_cost_per_m2)
            : spec.wrap_cost_per_m2;

      custo = porM2 == null ? null : semFolha(porM2);
    }

    const situacao: PieceStatus = {
      priced: custo !== null,
      by_area: false,
      per_sheet: null,
      rotated: false,
      fits: true,
      sheets: null,
      cost_per_box: 0,
    };
    const linha: Linha = Object.assign(
      {},
      peca,
      { length_mm: round(peca.length_mm, 2), width_mm: round(peca.width_mm, 2) },
      situacao,
    );

    lines.push(linha);
    if (custo === null) continue;

    const area = ((peca.length_mm * peca.width_mm) / MM2_PER_M2) * peca.quantity;
    let bruta: number;
    let valor: number;

    if (custo.sheet_cost === null || !custo.sheet_width_mm || !custo.sheet_length_mm) {
      linha.by_area = true;
      bruta = area * (1 + spec.waste_percent / 100);
      valor = bruta * custo.cost_per_m2;
    } else {
      const folha = sheetLine({
        piece_width_mm: peca.width_mm,
        piece_length_mm: peca.length_mm,
        quantity_per_box: peca.quantity,
        order_quantity: spec.quantity,
        sheet_width_mm: custo.sheet_width_mm,
        sheet_length_mm: custo.sheet_length_mm,
        sheet_cost: custo.sheet_cost,
        allow_rotation: custo.allow_rotation,
      });

      linha.per_sheet = folha.per_sheet;
      linha.rotated = folha.rotated;
      linha.fits = folha.fits;
      linha.sheets = folha.sheets;

      bruta =
        (((custo.sheet_width_mm * custo.sheet_length_mm) / MM2_PER_M2) * peca.quantity) /
        folha.per_sheet;
      valor = (peca.quantity * custo.sheet_cost) / folha.per_sheet;
    }

    linha.cost_per_box = round(valor, 4);
    // O forro do colarinho tem área à parte no resultado; o custo soma junto.
    if (!ehPapelao && peca.group === "collar") collarWrapNet += area;
    else soma.net += area;

    soma.gross += bruta;
    soma.cost += valor;
  }

  return { structure, wrap, collarWrapNet, lines };
}

/**
 * Converte o CMV em preço de venda, aplicando lucro e impostos.
 *
 * markup: preço = custo × (1 + m), depois embute o imposto.
 *   "Acrescente X% sobre o custo." Não promete margem sobre a venda: 30% de
 *   markup entrega 23,1% de margem real (menos ainda depois do imposto).
 *
 * margin: preço = custo ÷ (1 − m − imposto).
 *   "Quero X% líquidos sobre o preço de venda." Margem e imposto saem do MESMO
 *   divisor porque ambos são fatias do preço final. Aplicá-los em sequência
 *   parece equivalente e não é: com 30% de margem e 8% de imposto, a margem
 *   real cairia para 27,6% — quebrando a promessa que a UI faz ao usuário.
 */
function applyProfitAndTax(
  cost: number,
  percent: number,
  mode: PricingMode,
  taxPercent: number,
): number {
  const tax = Math.max(taxPercent, 0);

  if (mode === "margin") {
    // Clamp para manter o divisor positivo: em 100% o preço tenderia ao
    // infinito e a tela mostraria "Infinity". O backend rejeita com erro
    // explícito; aqui apenas evitamos exibir lixo durante a digitação.
    const divisor = Math.max(1 - (percent + tax) / 100, 0.01);
    return cost / divisor;
  }

  const price = cost * (1 + percent / 100);

  if (tax <= 0) return price;

  // Imposto "por dentro": após recolher a alíquota, deve sobrar o pré-imposto.
  return price / (1 - Math.min(tax, 99.99) / 100);
}

/**
 * Arredondamento decimal compatível com o round() do PHP.
 *
 * Multiplicar por 10^n e arredondar falha nos limites exatos de meio centavo:
 * 81,585 é armazenado em binário como 81,58499999…, então `81.585 * 100`
 * resulta em 8158,4999… e arredonda para BAIXO — enquanto o PHP devolve
 * 81,59. Isso fazia o preview divergir do valor gravado pelo servidor.
 *
 * Deslocar a vírgula pela notação exponencial em STRING contorna o problema:
 * "81.585e2" é interpretado como exatamente 8158,5.
 */
/**
 * Um copo de cinza: corpo enrolado (circunferência da linha média mais o
 * refile) e disco do diâmetro interno, cobrado pelo quadrado.
 * ⚠️ Espelha BlankCalculator::roundCup().
 */
export function roundCup(
  diametroInterno: number,
  altura: number,
  t: number,
): { corpo: number; area: number } {
  const corpo = Math.PI * (diametroInterno + t) + RIGID_TRIM_MM;

  return { corpo, area: corpo * altura + diametroInterno ** 2 };
}

/**
 * Revestimento de um copo redondo, em mm²: tira com as duas viradas e a emenda,
 * mais o disco do fundo. ⚠️ Espelha BlankCalculator::roundWrapPiece().
 */
export function roundWrapPiece(diametroInterno: number, altura: number, t: number): number {
  const tira =
    (Math.PI * (diametroInterno + 2 * t) + TURN_IN_MM) * (altura + 2 * TURN_IN_MM);

  return tira + (diametroInterno + 2 * t) ** 2;
}

/**
 * Valores unitários com 4 casas: uma embalagem pode custar R$ 0,0842 e ser
 * multiplicada por 50.000 unidades — arredondar para centavos aqui distorceria
 * o total em centenas de reais.
 */
function money(value: number, precision = 4): number {
  return round(value, precision);
}

/**
 * As alturas da família do colarinho que valem para o modelo escolhido.
 *
 * ⚠️ Espelha PricingInput::fromValidated(): cada medida só vale no modelo que
 * a usa, e uma altura esquecida no formulário de outro modelo não muda nada.
 */
function alturasDoColarinho(spec: AlturasDoColarinho & { box_model: BoxModel }): AlturasDoColarinho {
  return {
    collar_height_mm:
      isCollar(spec.box_model) && !isNeck(spec.box_model) ? (spec.collar_height_mm ?? null) : null,
    neck_height_mm: isNeck(spec.box_model) ? (spec.neck_height_mm ?? null) : null,
  };
}
