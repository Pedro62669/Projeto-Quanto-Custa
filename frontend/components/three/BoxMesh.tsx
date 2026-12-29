"use client";

import {
  createContext,
  useContext,
  useRef,
  useMemo,
  useEffect,
  Suspense,
  type ReactNode,
} from "react";
import { useFrame, useThree } from "@react-three/fiber";
import { Edges, useTexture } from "@react-three/drei";
import * as THREE from "three";
import type { BoxModel, SheetParams } from "@/lib/pricing/types";
import type { BasketHandles, BoxColors } from "@/lib/box-scene";
import type { PaperRelief } from "@/lib/paper-relief";
import { aplicaRelevo } from "@/components/three/relevo";
import type { CradleScene } from "@/lib/cradle-layout";
import { neckHeight } from "@/lib/pricing/collar-box";
import { plateMeasures } from "@/lib/pricing/elevation-plate";
import { foldableMeasures } from "@/lib/pricing/foldable-box";
import { resolveSheetParams } from "@/lib/pricing/lift-off-lid";
import { magnetCover } from "@/lib/pricing/magnet-box";
import { isOval } from "@/lib/pricing/round-box";
import {
  resolveLidDimensions,
  isCylindrical,
  hasSeparateLid,
  isBook,
  bookLayout,
  isCollar,
  isNeck,
  suggestedMagnets,
  usesSheetPieces,
  type CollarLayout,
  type LidDimensions,
} from "@/lib/pricing/engine";

/**
 * Escala da cena: a MAIOR aresta da embalagem sempre ocupa este número de
 * unidades do mundo 3D. É o que permite renderizar uma caixa de joia (40mm) e
 * um container de mudança (1200mm) com a mesma câmera, sem reenquadrar.
 */
const SCENE_MAX_UNITS = 2;

/** Velocidade da interpolação — maior = mais responsivo, menor = mais suave. */
const LERP_SPEED = 8;

/** O que um quadro vale quando a animação retoma depois de uma pausa. */
const DELTA_DE_RETOMADA = 1 / 60;

/**
 * Teto do delta de um quadro em andamento, em segundos.
 *
 * Folgado de propósito: existe só para a aba que ficou em segundo plano e
 * voltou não entregar meio minuto de uma vez. Um computador lento, a 10 quadros
 * por segundo, passa por baixo dele e anima no tempo certo.
 */
const DELTA_MAXIMO = 0.25;

/**
 * O delta que a animação deve usar neste quadro.
 *
 * Em frameloop="demand" o relógio corre enquanto nada é desenhado: o primeiro
 * quadro depois de a cena ficar parada chega com o tempo ocioso inteiro como
 * delta — segundos —, o fator do lerp vai a 1 e a animação salta direto para o
 * fim. Esse quadro passa a valer como um quadro comum.
 *
 * Quem diz se houve pausa é a própria animação (`emAndamento`), e não o tamanho
 * do delta. Um limiar confundia as duas coisas: numa máquina lenta TODO quadro
 * é longo, cada um era tratado como retomada e a caixa levava dez vezes mais
 * para abrir — justamente onde a espera já é maior. Sabendo que o quadro
 * anterior foi dela, a animação pode confiar no tempo que de fato passou.
 */
export function deltaDeQuadro(delta: number, emAndamento: boolean): number {
  return emAndamento ? Math.min(delta, DELTA_MAXIMO) : DELTA_DE_RETOMADA;
}

/**
 * Espessura mínima de parede, em unidades de cena.
 *
 * Papel de 0,4mm numa caixa de 300mm daria uma parede de 0,0027 unidades —
 * invisível na tela e sujeita a z-fighting. Este piso garante que a peça
 * continue LEGÍVEL como caixa oca, mesmo com materiais finíssimos.
 */
const MIN_WALL_UNITS = 0.022;

/**
 * Distância entre a base e a tampa, em fração da altura da base.
 *
 * A tampa é desenhada FLUTUANDO acima — vista explodida. Encaixada, ela
 * esconderia o interior da caixa e o usuário perderia justamente o que a
 * renderização oca veio mostrar. Separada, comunica que são duas peças.
 */
const LID_GAP_RATIO = 0.28;

export interface BoxDimensions {
  /** Largura (frente) em milímetros. */
  widthMm: number;
  /** Altura em milímetros. */
  heightMm: number;
  /** Profundidade (lateral) em milímetros. */
  depthMm: number;
}

export interface BoxMeshProps extends BoxDimensions {
  /** Modelo da embalagem — define quais faces são abertas. */
  boxModel?: BoxModel;
  /** Espessura do material em mm; vira a espessura visível das paredes. */
  thicknessMm?: number | null;
  /** Cor do material, em hexadecimal (vem do cadastro da matéria-prima). */
  colorHex?: string;
  /** Textura opcional; se ausente ou se falhar o carregamento, usa-se a cor. */
  textureUrl?: string | null;
  /** Destaca os vincos/dobras da planificação. */
  showEdges?: boolean;

  /**
   * Abertura da peça móvel, de 0 (fechada) a 1 (totalmente aberta).
   *
   * É estado de VISUALIZAÇÃO: não entra na especificação do orçamento, não
   * altera o consumo de material e não é persistido. Abrir a caixa na tela
   * não pode mudar o preço.
   */
  aperture?: number;

  /** Medidas da tampa informadas pelo usuário; null em um eixo = automático. */
  lidWidthMm?: number | null;
  lidDepthMm?: number | null;
  lidHeightMm?: number | null;

  /** A cor de cada parte, pelo revestimento dela. Ausente, tudo sai em `colorHex`. */
  colors?: BoxColors | null;

  /** O relevo de cada papel, pela cor dele. */
  reliefs?: Record<string, PaperRelief>;

  /** As alças da cesta; null = sem alça. */
  handles?: BasketHandles | null;

  /** Cor da placa de elevação. Ausente, ela sai na cor da caixa. */
  plateColorHex?: string | null;

  /** Sem a tampa (ou a luva), para ver o que vai dentro. */
  openView?: boolean;

  /** O berço com os recortes; null = sem berço desenhado. */
  cradle?: CradleScene | null;

  /** Altura total do colarinho (mm), na caixa com colarinho; null = até o teto. */
  collarHeightMm?: number | null;

  /** Altura do pescoço à mostra (mm), na caixa com pescoço; null = sugerida. */
  neckHeightMm?: number | null;

  /** As escolhas da ficha por folha: na caixa ímã, as partes da tampa. */
  sheetParams?: SheetParams | null;
}

/**
 * Quais faces cada modelo tem abertas.
 *
 * A geometria segue o domínio: um saco é fechado e uma bandeja é justamente a
 * caixa SEM TAMPA — aberta em cima.
 */
const APERTURAS: Record<BoxModel, { topo: boolean; fundo: boolean }> = {
  // O RSC é desenhado por componente próprio (CaixaEnvioMesh, com as oito
  // abas); a entrada existe para o mapa continuar exaustivo.
  rsc: { topo: true, fundo: false },
  tray: { topo: true, fundo: false },
  pouch: { topo: false, fundo: false },
  // O tubo é desenhado por revolução (ver TuboMesh), não por painéis; a
  // entrada existe só para o mapa continuar exaustivo sobre BoxModel.
  tube: { topo: true, fundo: false },
  // Caixa luva e caixa gaveta são desenhadas por componente próprio
  // (GavetaMesh); as entradas existem para o mapa continuar exaustivo.
  sleeve: { topo: true, fundo: false },
  drawer: { topo: true, fundo: false },
  /*
   * Tampa solta rígida: a mesma silhueta da bandeja — base aberta em cima com
   * a tampa por fora —, então o desenho reaproveita o caminho de painéis dela.
   *
   * O que a rígida tem a mais é INVISÍVEL neste nível: o revestimento é uma
   * camada de papel de décimos de milímetro sobre o cinza, e desenhá-la
   * mudaria a silhueta em menos de um pixel. A diferença que importa está no
   * preço, não na figura — e está coberta por wrap_cost.
   */
  rigid_telescopic: { topo: true, fundo: false },
  // Desenhadas por componente próprio (ColarinhoMesh): são três peças.
  rigid_collar: { topo: true, fundo: false },
  rigid_neck: { topo: true, fundo: false },
  // As redondas também: copos de revolução (ColarinhoRedondoMesh).
  rigid_round_collar: { topo: true, fundo: false },
  rigid_round_neck: { topo: true, fundo: false },
  // A família livro é desenhada por componente próprio (LivroMesh): a capa é
  // articulada, e não um arranjo de painéis parados. As entradas existem para
  // o mapa continuar exaustivo sobre BoxModel.
  rigid_book: { topo: true, fundo: false },
  rigid_book_flap: { topo: true, fundo: false },
  rigid_magnet: { topo: true, fundo: false },
  rigid_magnet_side: { topo: true, fundo: false },
  rigid_magnet_wrap: { topo: true, fundo: false },
  rigid_foldable: { topo: true, fundo: false },
  // Cesta ou bandeja: painéis parados, e as alças por fora (ver AlcasMesh).
  rigid_basket: { topo: true, fundo: false },
  /*
   * Modelo livre: não há caixa a desenhar.
   *
   * A entrada existe só para o mapa continuar exaustivo sobre BoxModel — é o
   * TypeScript que cobra, e cobra bem: foi ele que pegou cada modelo novo que
   * esquecemos de mapear. Quem renderiza o modelo livre é o editor de peças,
   * não uma cena 3D: sem construção conhecida, qualquer caixa desenhada aqui
   * seria uma ficção com aparência de conferência.
   */
  free: { topo: true, fundo: false },
};

/**
 * Modelos em que a tampa ou a luva cobre o interior até quando a caixa está
 * aberta. Nos outros a tampa sai da frente, ou não existe.
 */
export function hidesInterior(model: BoxModel): boolean {
  return !(model === "rsc" || model === "rigid_basket" || model === "free" || isBook(model));
}

/**
 * Modelos que têm peça móvel — e portanto uma abertura para animar.
 *
 * Vive aqui, e não no motor de precificação, de propósito: é uma pergunta
 * sobre o DESENHO ("esta peça se move?"), não sobre o custo. A luva e o saco
 * não têm o que abrir; oferecer um slider inerte para eles seria um controle
 * que mente sobre o que faz.
 */
export function hasAperture(model: BoxModel): boolean {
  // A caixa livro entra porque a capa é articulada: o slider percorre o giro
  // da tampa em torno da lombada, que é a peça móvel do modelo.
  //
  // O RSC entrou junto com o modelo do Blender: enquanto era desenhado sem
  // abas, não havia peça móvel nenhuma e o slider teria sido inerte. Agora ele
  // percorre as oito abas fechando.
  return (
    hasSeparateLid(model) ||
    temGaveta(model) ||
    model === "rsc" ||
    isBook(model)
  );
}

/** Modelos em que uma gaveta corre dentro de uma luva. */
function temGaveta(model: BoxModel): boolean {
  return model === "sleeve" || model === "drawer";
}

/** Segmentos da revolução: acima disso o ganho visual não paga o custo. */
const TUBO_SEGMENTOS = 64;

/**
 * Quanto a gaveta aparece para fora da luva, em fração da profundidade.
 *
 * Desenhar a gaveta fechada mostraria só uma cinta retangular — o usuário não
 * teria como saber que escolheu uma caixa de duas peças. Puxada, a imagem
 * explica o modelo sozinha.
 */
const SLIDE_RATIO = 0.45;

/**
 * Suaviza a abertura ao longo do tempo e devolve o valor corrente por ref.
 *
 * Arrastar o slider já é contínuo, mas clicar na trilha ou usar as setas do
 * teclado salta o valor — e um salto ao lado das dimensões, que interpolam,
 * pareceria defeito. Interpolar aqui dá o mesmo movimento aos três caminhos.
 *
 * Devolve ref e não estado porque quem consome são transformações de objetos
 * three: atualizá-las por setState custaria um render do React por quadro,
 * exatamente o que o resto deste arquivo evita.
 */
function useAberturaSuave(alvo: number) {
  const atual = useRef(alvo);
  const animando = useRef(false);
  const invalidate = useThree((s) => s.invalidate);

  // O alvo muda só nesta closure, sem tocar prop de objeto three — o R3F não
  // percebe a mudança e, em frameloop="demand", o primeiro quadro da
  // interpolação nunca viria. O invalidate do useFrame cuida dos seguintes.
  useEffect(() => {
    invalidate();
  }, [alvo, invalidate]);

  useFrame((state, delta) => {
    // Fator dependente do delta: a suavidade não muda com o FPS da máquina.
    const alpha = 1 - Math.exp(-LERP_SPEED * deltaDeQuadro(delta, animando.current));
    atual.current += (alvo - atual.current) * alpha;

    // Em frameloop="demand" nada redesenha sozinho: enquanto a interpolação
    // não chegou ao alvo, é preciso pedir o próximo quadro explicitamente.
    animando.current = Math.abs(alvo - atual.current) > 0.0005;
    if (animando.current) state.invalidate();
  });

  return atual;
}

/**
 * Converte milímetros em unidades de cena mantendo a PROPORÇÃO real entre
 * largura, altura e profundidade — que é o ponto do preview: o usuário precisa
 * perceber que digitou uma caixa achatada ou uma coluna estreita.
 */
function toSceneScale(
  { widthMm, heightMm, depthMm }: BoxDimensions,
  /** Altura total do conjunto em mm (base + vão + tampa), se houver tampa. */
  alturaConjuntoMm = heightMm,
): {
  size: THREE.Vector3;
  mmPorUnidade: number;
} {
  /*
   * A referência é o CONJUNTO, não só a caixa.
   *
   * Normalizar apenas pela caixa fazia uma tampa alta estourar o quadro: o
   * usuário digitava 160mm de tampa e a peça saía pela borda do canvas.
   * Incluir a altura empilhada aqui garante que tudo caiba, e como o fator é
   * o mesmo nos três eixos, as proporções continuam fiéis.
   */
  const largest = Math.max(widthMm, depthMm, alturaConjuntoMm, 1); // guarda contra 0
  const factor = SCENE_MAX_UNITS / largest;

  return {
    size: new THREE.Vector3(widthMm * factor, heightMm * factor, depthMm * factor),
    mmPorUnidade: factor,
  };
}

/**
 * Altura total do conjunto, em mm: base + vão da vista explodida + tampa.
 *
 * Exportada porque o BoxViewer precisa dela para mirar a câmera no centro do
 * que está desenhado — cravar um alvo fixo descentraliza assim que a tampa
 * muda de tamanho.
 *
 * NÃO recebe a abertura de propósito: mede sempre o conjunto TOTALMENTE
 * ABERTO. Se a normalização acompanhasse o slider, a caixa cresceria enquanto
 * o usuário a fecha — o quadro sobraria e a peça seria reescalada —, dando a
 * impressão de que as medidas mudaram. Fixar na abertura máxima mantém o
 * tamanho estável durante o arrasto e garante que nada saia do quadro.
 */
export function assemblyHeightMm(props: BoxMeshProps): number {
  const modelo = props.boxModel ?? "rsc";

  // Colarinho e pescoço: a tampa sobe até passar do topo do colarinho.
  if (isCollar(modelo)) {
    const g = geometriaDoColarinho(props);

    return g.t + g.layout.collarH + props.heightMm * LID_GAP_RATIO + g.lid.heightMm;
  }

  const tampa = resolveLidDimensions(
    modelo,
    props.widthMm,
    props.heightMm,
    isCylindrical(modelo) ? props.widthMm : props.depthMm,
    props.thicknessMm ?? 0,
    {
      lid_width_mm: props.lidWidthMm,
      lid_depth_mm: props.lidDepthMm,
      lid_height_mm: props.lidHeightMm,
      sheet_params: props.sheetParams,
    },
  );

  if (!tampa) {
    const sobe = props.handles
      ? medidasDasAlcas(props.widthMm, props.depthMm, props.handles.count).sobe
      : 0;

    return props.heightMm + sobe;
  }

  return props.heightMm * (1 + LID_GAP_RATIO) + tampa.heightMm;
}

/**
 * Giro da capa do livro totalmente aberta, em radianos (~100°).
 *
 * Passa um pouco do reto: capa dura aberta cai além dos 90° por causa da
 * espessura da lombada, e parar exatamente no reto deixa a peça com cara de
 * papel. Constante porque DOIS lugares dependem dela — a dobradiça, que gira
 * até aqui, e o envelope abaixo, que precisa saber até onde a tampa sobe.
 */
const LIVRO_GIRO_ABERTO = Math.PI * 0.555;

/** Quanto a tampa do livro alcança para cima e para trás, por unidade de comprimento. */
const LIVRO_ALCANCE = {
  sobe: Math.sin(LIVRO_GIRO_ABERTO),
  recua: Math.abs(Math.cos(LIVRO_GIRO_ABERTO)),
};

/** A geometria da capa, mais o que só a caixa ímã por folha tem. */
type LivroMm = ReturnType<typeof bookLayout> & {
  /** Fecho inferior (KF2), em pé na frente da base; zero = não tem. */
  fechoInferior: number;
  /** Falso na capa sem tampa inferior: a base fica com o fundo à mostra. */
  temContracapa: boolean;
  /** Aba das laterais da dobrável, que não tem berço; zero nas outras. */
  abaDaLateral: number;
};

/**
 * As medidas da capa que o preço usou.
 *
 * Na caixa ímã elas vêm da ficha por folha. A lombada do desenho segue a da
 * caixa montada, senão a tampa atravessaria a base; e o fecho não passa do chão.
 */
function livroMm(
  modelo: BoxModel,
  w: number,
  h: number,
  d: number,
  t: number,
  params?: SheetParams | null,
): LivroMm {
  const l = { ...bookLayout(modelo, w, h, d, t), fechoInferior: 0, temContracapa: true, abaDaLateral: 0 };

  if (modelo === "rigid_foldable") {
    const m = foldableMeasures(h, d, params);

    return {
      ...l,
      capaW: w,
      capaD: d + (params?.fold_extra_top_mm ?? 0),
      lombada: h,
      bercoW: w,
      bercoD: d,
      bercoH: h,
      magnetFlap: Math.min(m.closure, h),
      fechoInferior: Math.min(m.front, h),
      // As abas de um mesmo lado se encontram no meio, no máximo.
      abaDaLateral: Math.max(Math.min(m.flap, w / 2), 1),
    };
  }

  if (modelo === "rigid_book") {
    const p = resolveSheetParams(params);

    return {
      ...l,
      capaW: Math.max(w + p.cover_extra_length_mm, l.bercoW),
      capaD: Math.max(d + p.book_extra_width_mm, l.bercoD),
      temContracapa: p.book_parts === 3,
    };
  }

  if (modelo !== "rigid_magnet") return l;

  // Sem a lombada digitada: uma recusada pelo motor não pode derrubar a cena.
  const c = magnetCover(w, h, d, {
    ...params,
    cover_spine_mm: null,
    cover_guard_reduction_mm: 0,
  });

  return {
    ...l,
    capaW: Math.max(c.length, l.bercoW),
    capaD: Math.max(c.top, l.bercoD),
    magnetFlap: Math.min(c.closure, l.lombada),
    fechoInferior: Math.min(c.front, l.lombada),
    temContracapa: c.bottom > 0,
  };
}

/**
 * A caixa que envolve o livro ABERTO, em mm.
 *
 * Aberta, a tampa fica quase em pé: sobe o próprio comprimento (mais a aba,
 * que estica junto) e recua só uma fração dele. A conta anterior somava
 * `capaD + lombada + capaW` como se a tampa deitasse para trás — o que ela
 * nunca faz —, e a peça era reduzida a quase metade do tamanho para caber num
 * espaço que não ocupava. Era por isso que a família livro aparecia pequena no
 * meio do quadro enquanto os outros modelos o preenchiam.
 */
function livroEnvelopeMm(l: LivroMm, espessuraMm: number) {
  const braco = l.capaD + l.aba + l.magnetFlap;

  return {
    w: l.capaW + 2 * l.sideFlap,
    h: l.lombada + LIVRO_ALCANCE.sobe * braco,
    d: l.capaD + espessuraMm + LIVRO_ALCANCE.recua * braco,
  };
}

/** Até onde as abas do RSC abrem sem furar o chão, e o que isso ocupa em planta. */
function rscAberto(widthMm: number, heightMm: number, depthMm: number) {
  const abaMm = depthMm / 2;

  /*
   * A aba aberta não pode furar o chão.
   *
   * A 120° a ponta desce `aba × |cos 120°|` abaixo do vinco — meia aba. Numa
   * caixa rasa e funda (40mm de altura, 400 de profundidade) isso passa do
   * fundo e a peça atravessa o piso da cena. O limite abre o quanto der até a
   * ponta raspar o chão, e só então para.
   */
  const anguloAberto = Math.min(
    ABA_ABERTA,
    Math.acos(-Math.min(1, abaMm > 0 ? heightMm / abaMm : 1)),
  );

  const alcance = Math.sin(anguloAberto);

  return {
    abaMm,
    anguloAberto,
    w: widthMm + 2 * Math.min(abaMm, widthMm / 2) * alcance,
    d: depthMm + 2 * abaMm * alcance,
  };
}

/**
 * A caixa que envolve o conjunto na pose TOTALMENTE ABERTA, em mm.
 *
 * É a fonte única do enquadramento. Cada modelo se normaliza pela própria pose
 * aberta (a gaveta puxada, as abas do RSC escancaradas, a capa do livro de
 * pé), e a câmera precisa enxergar a MESMA caixa — senão mira no meio de uma
 * peça e calcula a distância para outra. Antes, o enquadramento usava só as
 * três medidas digitadas: acertava nos modelos de painéis parados e errava em
 * todos os que têm peça móvel.
 *
 * Mede sempre a pose aberta, nunca a atual: se acompanhasse o slider, a caixa
 * mudaria de tamanho enquanto o usuário a fecha.
 */
function envelopeAbertoMm(props: BoxMeshProps): { w: number; h: number; d: number } {
  const modelo = props.boxModel ?? "rsc";

  if (isBook(modelo)) {
    const espessura = props.thicknessMm ?? 0;

    return livroEnvelopeMm(
      livroMm(modelo, props.widthMm, props.heightMm, props.depthMm, espessura, props.sheetParams),
      espessura,
    );
  }

  if (temGaveta(modelo)) {
    return {
      w: props.widthMm,
      h: props.heightMm,
      d: props.depthMm * (1 + SLIDE_RATIO),
    };
  }

  if (modelo === "rsc") {
    const aberto = rscAberto(props.widthMm, props.heightMm, props.depthMm);

    return { w: aberto.w, h: props.heightMm, d: aberto.d };
  }

  return {
    w: props.widthMm,
    h: assemblyHeightMm(props),
    d: isCylindrical(modelo) && !isOval(modelo, props.sheetParams) ? props.widthMm : props.depthMm,
  };
}

/** mm → unidades de cena, pelo mesmo fator que desenha a peça. */
function fatorDoEnvelope(e: { w: number; h: number; d: number }): number {
  return SCENE_MAX_UNITS / Math.max(e.w, e.h, e.d, 1); // guarda contra 0
}

/** Altura do conjunto já convertida para unidades de cena (≤ SCENE_MAX_UNITS). */
export function assemblyHeightUnits(props: BoxMeshProps): number {
  const envelope = envelopeAbertoMm(props);

  return envelope.h * fatorDoEnvelope(envelope);
}

/**
 * Raio da esfera que envolve o conjunto, em unidades de cena.
 *
 * É o que a câmera precisa para enquadrar: a normalização já garante que a
 * MAIOR aresta ocupe SCENE_MAX_UNITS, mas não que a peça preencha o quadro. Um
 * cubo tem raio ~1,73; uma bandeja rasa e larga, ~1,41; uma coluna estreita,
 * ~1,03. Com distância fixa, a mesma câmera que emoldura o cubo deixa a coluna
 * pequena no meio de um vazio — e é justamente a peça estreita que o usuário
 * precisa examinar de perto.
 *
 * Exportada em vez de recalculada no BoxViewer para que a normalização viva num
 * lugar só: enquadrar com um fator diferente do que desenha daria uma câmera
 * que erra por um múltiplo, e o erro só apareceria em medidas extremas.
 */
export function assemblyRadiusUnits(props: BoxMeshProps): number {
  const envelope = envelopeAbertoMm(props);

  return (Math.hypot(envelope.w, envelope.h, envelope.d) / 2) * fatorDoEnvelope(envelope);
}

/**
 * Material com textura. Isolado em seu próprio componente porque useTexture()
 * suspende, e um hook não pode ser chamado condicionalmente — separar permite
 * envolvê-lo em <Suspense> sem violar as regras dos hooks.
 */
function TexturedMaterial({
  url,
  colorHex,
  side = THREE.FrontSide,
  attach,
}: {
  url: string;
  colorHex: string;
  side?: THREE.Side;
  attach?: string;
}) {
  /**
   * A configuração da textura vai no callback do useTexture, e não no corpo do
   * componente. Mutar durante o render é efeito colateral: o React Compiler
   * pode memoizar o valor e pular a mutação, deixando a textura sem repetição
   * e com o espaço de cor errado. O callback roda uma vez, no carregamento.
   */
  const texture = useTexture(url, (loaded) => {
    const textures = Array.isArray(loaded) ? loaded : [loaded];

    for (const item of textures) {
      // Repetir em vez de esticar: papelão e tecido têm trama, e uma trama
      // esticada em caixas grandes denuncia o preview como falso.
      item.wrapS = item.wrapT = THREE.RepeatWrapping;
      item.repeat.set(2, 2);
      item.colorSpace = THREE.SRGBColorSpace;
    }
  });

  return (
    <meshStandardMaterial
      attach={attach}
      map={texture}
      color={colorHex}
      {...PAPEL}
      side={side}
    />
  );
}

/**
 * Grão de papel, escrito no shader do material padrão.
 *
 * Uma chapa de papelão nunca é de uma cor só: a fibra clareia e escurece em
 * manchas largas, e por cima delas há um pontilhado fino. Sem isso cada face
 * sai um polígono liso, e a peça lê como plástico pintado — por mais certa que
 * a geometria esteja.
 *
 * É ruído PROCEDURAL, e não uma textura mapeada, por causa de como os painéis
 * são feitos: cada um é um cubo unitário esticado por escala, e um mapa UV
 * esticaria junto — o grão sairia riscado numa parede comprida e miúdo numa
 * aba curta. Aqui a coordenada do ruído é a posição no espaço DA PEÇA
 * multiplicada pela escala de mundo dela: o grão tem o mesmo tamanho em todo
 * painel, e viaja com a tampa quando ela gira em vez de escorrer por baixo.
 *
 * A amplitude é baixa de propósito (±4% na cor). A cor é dado do cadastro: o
 * grão pode dar textura a ela, não mudá-la.
 */
function graoDePapel(shader: { vertexShader: string; fragmentShader: string }) {
  shader.vertexShader = shader.vertexShader
    .replace("#include <common>", "#include <common>\nvarying vec3 vGrao;")
    .replace(
      "#include <begin_vertex>",
      `#include <begin_vertex>
      vGrao = position * vec3(
        length(modelMatrix[0].xyz),
        length(modelMatrix[1].xyz),
        length(modelMatrix[2].xyz)
      );`,
    );

  shader.fragmentShader = shader.fragmentShader
    .replace(
      "#include <common>",
      `#include <common>
      varying vec3 vGrao;

      float graoHash(vec3 p) {
        p = fract(p * 0.3183099 + vec3(0.71, 0.113, 0.419));
        p *= 17.0;
        return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
      }

      // Ruído de valor, interpolado: sem a interpolação o pontilhado cintila
      // quando a câmera gira, porque cada ponto pisca de um pixel para outro.
      float graoRuido(vec3 p) {
        vec3 i = floor(p);
        vec3 f = fract(p);
        f = f * f * (3.0 - 2.0 * f);

        return mix(
          mix(mix(graoHash(i), graoHash(i + vec3(1, 0, 0)), f.x),
              mix(graoHash(i + vec3(0, 1, 0)), graoHash(i + vec3(1, 1, 0)), f.x), f.y),
          mix(mix(graoHash(i + vec3(0, 0, 1)), graoHash(i + vec3(1, 0, 1)), f.x),
              mix(graoHash(i + vec3(0, 1, 1)), graoHash(i + vec3(1, 1, 1)), f.x), f.y),
          f.z
        );
      }`,
    )
    .replace(
      "#include <color_fragment>",
      `#include <color_fragment>
      float graoFino = graoRuido(vGrao * 46.0);
      float graoLargo = graoRuido(vGrao * 7.0);
      float grao = graoFino * 0.55 + graoLargo * 0.45;
      diffuseColor.rgb *= 0.96 + 0.08 * grao;`,
    )
    .replace(
      "#include <roughnessmap_fragment>",
      `#include <roughnessmap_fragment>
      roughnessFactor = clamp(roughnessFactor + (grao - 0.5) * 0.14, 0.0, 1.0);`,
    );
}

/**
 * Os números do papel, num lugar só.
 *
 * Dois materiais são criados neste arquivo (o dos painéis e o do tubo). Com
 * os valores escritos em cada um, bastava ajustar um para o tubo ficar com um
 * brilho que as outras caixas não têm.
 *
 * Fosco, mas não morto: 0,82 de rugosidade ainda deixa o ambiente desenhar um
 * degradê na face, que é o que dá a ela aparência de chapa.
 */
const PAPEL = { roughness: 0.82, metalness: 0, envMapIntensity: 0.9 } as const;

/** Papel metalizado: reflete o ambiente, sem virar espelho. */
const METALIZADO = { roughness: 0.36, metalness: 0.6, envMapIntensity: 1.3 } as const;

/** O relevo de cada papel da caixa, pela cor em que ele aparece. */
const Relevos = createContext<Record<string, PaperRelief>>({});
const SEM_RELEVO: Record<string, PaperRelief> = {};

function FlatMaterial({
  colorHex,
  side = THREE.FrontSide,
  attach,
  redonda = false,
}: {
  colorHex: string;
  side?: THREE.Side;
  attach?: string;
  /** Peça de revolução: o relevo acompanha a parede desenrolada. */
  redonda?: boolean;
}) {
  const relevo = useContext(Relevos)[colorHex] ?? null;
  const shader = `papel-${relevo ?? "liso"}-${redonda}`;

  return (
    <meshStandardMaterial
      // O shader é montado uma vez por material: outro relevo pede outro.
      key={shader}
      attach={attach}
      color={colorHex}
      // Papelão/papel são superfícies foscas: brilho especular alto faria a
      // peça parecer plástico e distorceria a leitura do material escolhido.
      {...PAPEL}
      {...(relevo === "metalizado" && METALIZADO)}
      side={side}
      onBeforeCompile={(s) => {
        graoDePapel(s);
        if (relevo) aplicaRelevo(s, relevo, redonda);
      }}
      // Sem a chave o three reaproveitaria o shader de um relevo em outro.
      customProgramCacheKey={() => shader}
    />
  );
}

/**
 * A cor da peça, para quem desenha os vincos.
 *
 * Contexto e não prop porque os vincos são criados em seis lugares, três
 * níveis abaixo de quem conhece a cor — e todos eles recebem o material já
 * pronto, como nó React. Passar a cor por prop seria abrir a assinatura de
 * cada modelo para um dado que só o traço usa.
 */
const COR_PADRAO = "#C8A06A";

const CorDaPeca = createContext(COR_PADRAO);

/** A textura do material de fora, e a cor das partes que ele reveste. */
const Textura = createContext<{ url: string; hex: string } | null>(null);

/** A superfície de uma cor, com a textura quando ela é do material de fora. */
function Superficie({
  hex,
  side,
  attach,
  redonda,
}: {
  hex: string;
  side?: THREE.Side;
  attach?: string;
  redonda?: boolean;
}) {
  const textura = useContext(Textura);
  const lisa = <FlatMaterial colorHex={hex} side={side} attach={attach} redonda={redonda} />;

  if (textura?.hex !== hex) return lisa;

  return (
    <Suspense fallback={lisa}>
      <TexturedMaterial url={textura.url} colorHex={hex} side={side} attach={attach} />
    </Suspense>
  );
}

/** As faces de um BoxGeometry, na ordem em que o three numera os materiais. */
const FACE = { direita: 0, esquerda: 1, cima: 2, baixo: 3, frente: 4, tras: 5 } as const;
type Face = keyof typeof FACE;

/** Por fora uma cor, por dentro outra. `dentro` é a face voltada para o vão. */
interface Pele {
  fora: string;
  dentro: string;
  face: Face;
  /** A face de trás de `face`, quando tem papel próprio: o topo da tampa. */
  topo?: string;
}

/** Os seis materiais de uma chapa revestida: a face de dentro e o topo podem ter outra cor. */
function PeleDaChapa({ fora, dentro, face, topo = fora }: Pele) {
  const deDentro = FACE[face];
  // As faces vêm aos pares: 0 e 1, 2 e 3, 4 e 5.
  const oposta = deDentro ^ 1;

  return Object.values(FACE).map((i) => (
    <Superficie
      key={i}
      hex={i === deDentro ? dentro : i === oposta ? topo : fora}
      attach={`material-${i}`}
    />
  ));
}

/** Acetato: a única parte que deixa ver o que está atrás. */
function Acetato({ hex }: { hex: string }) {
  return (
    <meshStandardMaterial
      color={hex}
      transparent
      opacity={0.3}
      // Sem isto a parede da frente apagaria a de trás.
      depthWrite={false}
      roughness={0.08}
      metalness={0}
      side={THREE.DoubleSide}
    />
  );
}

/** Uma chapa parada, revestida por fora e por dentro. */
function Chapa({
  escala,
  posicao,
  pele,
  acetato = false,
  showEdges,
}: {
  escala: [number, number, number];
  posicao: [number, number, number];
  pele: Pele;
  acetato?: boolean;
  showEdges: boolean;
}) {
  return (
    <CorDaPeca value={pele.fora}>
      {/* A chave troca a malha inteira: uma leva um material, a outra seis. */}
      <mesh
        key={acetato ? "acetato" : "papel"}
        scale={escala}
        position={posicao}
        castShadow={!acetato}
        receiveShadow={!acetato}
      >
        <boxGeometry args={[1, 1, 1]} />
        {acetato ? <Acetato hex={pele.fora} /> : <PeleDaChapa {...pele} />}
        {showEdges && <Vincos />}
      </mesh>
    </CorDaPeca>
  );
}

/**
 * Os vincos de dobra, realçados.
 *
 * O traço é a própria cor do material ESCURECIDA, e não preto: um vinco é
 * papel amassado, que fica mais escuro que a face — num kraft ele é marrom, num
 * papel branco é cinza. Preto puro sobre papel claro desenha uma grade por cima
 * da peça em vez de uma dobra nela.
 *
 * (Aqui morava `color="#00000030"`. O three não lê hexadecimal de oito dígitos:
 * descartava o valor com um aviso no console e o traço saía BRANCO, que é a cor
 * padrão da linha. As arestas claras que a peça tinha eram esse defeito.)
 */
function Vincos({ threshold = 15 }: { threshold?: number }) {
  const cor = useContext(CorDaPeca);

  const traco = useMemo(
    () => {
      const c = new THREE.Color(cor);
      // Num papel quase preto o vinco escurecido sumiria: nele o traço clareia.
      const escuro = 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b < 0.03;

      return "#" + (escuro ? c.lerp(new THREE.Color("#ffffff"), 0.12) : c.multiplyScalar(0.42)).getHexString();
    },
    [cor],
  );

  return <Edges threshold={threshold} color={traco} transparent opacity={0.55} lineWidth={1} />;
}

/**
 * Um painel da caixa (fundo, tampa ou parede).
 *
 * Recebe geometria unitária e é dimensionado por escala no useFrame do pai:
 * assim as paredes acompanham a animação sem recriar BufferGeometry a cada
 * tecla digitada.
 */
const Painel = ({
  refObj,
  showEdges,
  ...pele
}: Pele & {
  refObj: React.RefObject<THREE.Mesh | null>;
  showEdges: boolean;
}) => (
  <CorDaPeca value={pele.fora}>
    <mesh ref={refObj} castShadow receiveShadow>
      <boxGeometry args={[1, 1, 1]} />
      <PeleDaChapa {...pele} />
      {/* Arestas escurecidas: sugerem os vincos de dobra da planificação. */}
      {showEdges && <Vincos />}
    </mesh>
  </CorDaPeca>
);

/** A placa de elevação pronta para desenhar. */
interface PlacaNaCena {
  larguraMm: number;
  profundidadeMm: number;
  corHex: string;
}

/** Folga entre a placa e as paredes, em espessuras de parede. */
const FOLGA_DA_PLACA = 0.3;

/** Tamanho da placa num eixo, sem atravessar a parede (que é desenhada mais grossa que a real). */
function ladoDaPlaca(mm: number, fator: number, vao: number, t: number): number {
  return Math.max(Math.min(mm * fator, vao - 2 * FOLGA_DA_PLACA * t), 0.001);
}

/**
 * A placa de elevação, deitada no fundo da caixa.
 *
 * Os documentos dão largura e profundidade, e nenhuma altura: por isso ela
 * apoia no fundo, em vez de flutuar numa altura inventada. Nas redondas o
 * retângulo cobrado é o que se corta; o que vai na caixa é o disco dele.
 */
function PlacaMesh({
  placa,
  fator,
  vaoW,
  vaoD,
  piso,
  t,
  z = 0,
  redonda = false,
  showEdges,
}: {
  placa: PlacaNaCena;
  fator: number;
  /** O espaço livre dentro da caixa, em unidades de cena. */
  vaoW: number;
  vaoD: number;
  /** A face de cima do fundo. */
  piso: number;
  t: number;
  z?: number;
  redonda?: boolean;
  showEdges: boolean;
}) {
  const w = ladoDaPlaca(placa.larguraMm, fator, vaoW, t);
  const d = ladoDaPlaca(placa.profundidadeMm, fator, vaoD, t);

  return (
    <CorDaPeca value={placa.corHex}>
      <mesh scale={[w, t, d]} position={[0, piso + t / 2, z]} castShadow receiveShadow>
        {redonda ? (
          <cylinderGeometry args={[0.5, 0.5, 1, TUBO_SEGMENTOS]} />
        ) : (
          <boxGeometry args={[1, 1, 1]} />
        )}
        <FlatMaterial colorHex={placa.corHex} />
        {showEdges && <Vincos threshold={redonda ? 30 : undefined} />}
      </mesh>
    </CorDaPeca>
  );
}

/** O contorno de um recorte ou da base. No Shape o Y aponta para o fundo da caixa. */
function contorno<T extends THREE.Path>(
  forma: T,
  redondo: boolean,
  x: number,
  y: number,
  w: number,
  d: number,
): T {
  if (redondo) {
    forma.absellipse(x, -y, w / 2, d / 2, 0, 2 * Math.PI, false, 0);
    return forma;
  }

  forma.moveTo(x - w / 2, -y - d / 2);
  forma.lineTo(x + w / 2, -y - d / 2);
  forma.lineTo(x + w / 2, -y + d / 2);
  forma.lineTo(x - w / 2, -y + d / 2);
  forma.closePath();
  return forma;
}

/**
 * O berço dentro da caixa, com os recortes onde o editor os pôs.
 *
 * Um bloco vazado desenha os dois casos: na espuma é o que ela é, e no papelão
 * as paredes do furo são as da caixinha que desce até o fundo — o que muda é o
 * piso e o forro dela, que pode ser de outro papel. O oco entre uma caixinha e outra fica sob a chapa e ninguém o vê.
 *
 * Fica centralizado e preenche o vão: a parede desenhada é mais grossa que a
 * real, então o conjunto encolhe por igual o que faltar, sem deformar o círculo.
 */
function BercoMesh({
  berco,
  fator,
  vaoW,
  vaoD,
  alto,
  piso,
  t,
  z = 0,
  showEdges,
}: {
  berco: CradleScene;
  fator: number;
  /** O espaço livre dentro da caixa, em unidades de cena. */
  vaoW: number;
  vaoD: number;
  /** Do piso até onde o berço pode subir sem encostar na tampa fechada. */
  alto: number;
  piso: number;
  t: number;
  z?: number;
  showEdges: boolean;
}) {
  // Um fio de folga, para as faces do berço não coincidirem com as da parede.
  const w = Math.max(Math.min(berco.widthMm * fator, vaoW - 0.1 * t), 0.001);
  const d = Math.max(Math.min(berco.depthMm * fator, vaoD - 0.1 * t), 0.001);
  const h = Math.max(Math.min(berco.heightMm * fator, alto), t);

  const { bloco, caixinhas, extrusao, extrusaoDoForro, extrusaoDoPiso } = useMemo(() => {
    const escala = 0.999 * Math.min(w / berco.widthMm, d / berco.depthMm);
    const recorte = <T extends THREE.Path>(forma: T, c: CradleScene["cuts"][number]) =>
      contorno(forma, c.shape === "circle", c.x * escala, c.y * escala, c.w * escala, c.d * escala);

    const bloco = contorno(new THREE.Shape(), berco.round, 0, 0, w, d);
    bloco.holes = berco.cuts.map((c) => recorte(new THREE.Path(), c));

    return {
      bloco,
      caixinhas: berco.pockets
        ? berco.cuts.map((c) => {
            // O forro é uma casca fina encostada na parede do furo.
            const casca = recorte(new THREE.Shape(), c);
            const fio = (0.2 * t) / escala;
            casca.holes = [
              recorte(new THREE.Path(), { ...c, w: Math.max(c.w - fio, 0.1), d: Math.max(c.d - fio, 0.1) }),
            ];

            return { casca, piso: recorte(new THREE.Shape(), c), cor: c.colorHex };
          })
        : [],
      extrusao: { depth: h, bevelEnabled: false, curveSegments: TUBO_SEGMENTOS },
      // Um fio abaixo da borda, para não disputar com a face de cima da base.
      extrusaoDoForro: { depth: 0.995 * h, bevelEnabled: false, curveSegments: TUBO_SEGMENTOS },
      extrusaoDoPiso: { depth: t / 2, bevelEnabled: false, curveSegments: TUBO_SEGMENTOS },
    };
  }, [berco, w, d, h, t]);

  const cor = berco.colorHex ?? COR_PADRAO;

  return (
    <CorDaPeca value={cor}>
      {/* A extrusão sobe em Z; deitada, o Z dela vira a altura. */}
      <group position={[0, piso, z]} rotation-x={-Math.PI / 2}>
        <mesh castShadow receiveShadow>
          <extrudeGeometry args={[bloco, extrusao]} />
          <FlatMaterial colorHex={cor} />
          {showEdges && <Vincos threshold={30} />}
        </mesh>
        {caixinhas.map((c, i) => (
          <group key={i}>
            <mesh receiveShadow>
              <extrudeGeometry args={[c.casca, extrusaoDoForro]} />
              <FlatMaterial colorHex={c.cor ?? cor} />
            </mesh>
            <mesh receiveShadow>
              <extrudeGeometry args={[c.piso, extrusaoDoPiso]} />
              <FlatMaterial colorHex={c.cor ?? cor} />
            </mesh>
          </group>
        ))}
      </group>
    </CorDaPeca>
  );
}

/** O que vai dentro da caixa: a placa no fundo e o berço em cima dela. */
function DentroDaCaixa({
  placa,
  berco,
  alto,
  redonda,
  ...vao
}: {
  placa: PlacaNaCena | null;
  berco: CradleScene | null;
  fator: number;
  vaoW: number;
  vaoD: number;
  alto: number;
  piso: number;
  t: number;
  z?: number;
  redonda?: boolean;
  showEdges: boolean;
}) {
  const daPlaca = placa ? vao.t : 0;

  return (
    <>
      {placa && <PlacaMesh {...vao} placa={placa} redonda={redonda} />}
      {berco && (
        <BercoMesh {...vao} berco={berco} piso={vao.piso + daPlaca} alto={alto - daPlaca} />
      )}
    </>
  );
}

/**
 * Caixa livro: capa de painéis articulados + berço colado na contracapa.
 *
 * Componente próprio, como a gaveta e o tubo, porque a peça tem uma
 * ARTICULAÇÃO — não é um arranjo de painéis parados. A tampa e a lombada giram
 * em torno das canaletas, e o slider de abertura percorre esse giro.
 *
 * A geometria lê bookLayout() do motor de preço: os mesmos números que entram
 * na conta desenham a figura. Um painel que exista aqui e não lá — ou o
 * contrário — é uma divergência que nenhum teste do projeto enxerga, porque a
 * paridade só compara PHP com TS, nunca o preço com o desenho.
 */
function LivroMesh({
  boxModel,
  widthMm,
  heightMm,
  depthMm,
  espessuraMm,
  sheetParams,
  placa,
  berco,
  abertura,
  cores,
  showEdges,
}: {
  boxModel: BoxModel;
  widthMm: number;
  heightMm: number;
  depthMm: number;
  espessuraMm: number;
  sheetParams?: SheetParams | null;
  placa: PlacaNaCena | null;
  berco: CradleScene | null;
  abertura: number;
  cores: BoxColors;
  showEdges: boolean;
}) {
  const l = livroMm(boxModel, widthMm, heightMm, depthMm, espessuraMm, sheetParams);

  /*
   * O enquadramento usa a capa ABERTA, não a caixa fechada.
   *
   * Aberta, a tampa fica de pé e a peça passa a ter quase o triplo da altura.
   * Normalizar pela caixa fechada faria a tampa sair do enquadramento no meio
   * da animação — o mesmo cuidado que a gaveta toma com o deslize máximo. O
   * envelope é o mesmo que a câmera lê (ver envelopeAbertoMm).
   */
  const fator = fatorDoEnvelope(livroEnvelopeMm(l, espessuraMm));

  const capaW = l.capaW * fator;
  const capaD = l.capaD * fator;
  const lombada = l.lombada * fator;

  // Livro e ímã nunca têm as duas: uma soma resolve os dois casos sem um
  // condicional que teria que ser repetido em cada uso abaixo.
  const abaTotal = (l.aba + l.magnetFlap) * fator;
  const sideFlap = l.sideFlap * fator;

  const imas = suggestedMagnets(boxModel);

  const bercoW = l.bercoW * fator;
  const bercoD = l.bercoD * fator;
  const bercoH = l.bercoH * fator;

  // Espessura visível com piso, senão o painel some em caixas grandes.
  const t = Math.min(
    Math.max(espessuraMm * fator, MIN_WALL_UNITS),
    bercoW / 4,
    bercoH / 2,
  );

  /*
   * A aba ENVOLVENTE tem dois lances, e não um.
   *
   * Ela desce pela frente e dobra por baixo do fundo — é o quanto ela avança
   * ali que a separa das outras duas caixas ímã, e é esse trecho a mais que o
   * motor cobra. Desenhada como um painel só, o comprimento inteiro descia
   * reto: fechada, a aba atravessava o chão e pendia um quarto da profundidade
   * abaixo da caixa, como se a peça estivesse suspensa no ar.
   *
   * O primeiro lance cobre exatamente a frente (lombada + uma espessura, para
   * chegar à face de baixo da contracapa); o que sobra do comprimento cobrado
   * é o segundo lance, que gira mais 90° e deita sob o fundo. A soma dos dois
   * continua sendo `magnetFlap` — o desenho não ganha nem perde papel.
   */
  const envolvente = boxModel === "rigid_magnet_wrap";
  const abaSob = envolvente ? Math.max(abaTotal - (lombada + t), 0) : 0;
  const abaDianteira = abaTotal - abaSob;

  const tampaRef = useRef<THREE.Group>(null);
  const abaRef = useRef<THREE.Group>(null);
  const abaSobRef = useRef<THREE.Group>(null);
  const lateralEsqRef = useRef<THREE.Group>(null);
  const lateralDirRef = useRef<THREE.Group>(null);
  const suave = useAberturaSuave(abertura);

  useFrame(() => {
    /*
     * A capa gira em torno da canaleta traseira, e a aba em torno da borda da
     * tampa. Rotação e não translação: é uma dobradiça, e mover a peça em
     * linha reta faria a tampa flutuar solta da lombada.
     *
     * O giro da tampa vai a -100°, e não a -90°: capa dura aberta passa um
     * pouco do reto por causa da espessura da lombada, e parar exatamente no
     * reto deixa a peça com cara de papel.
     */
    if (tampaRef.current) {
      tampaRef.current.rotation.x = -LIVRO_GIRO_ABERTO * suave.current;
    }

    /*
     * A aba vai de DOBRADA para reta, e não o contrário.
     *
     * O repouso da peça é a caixa fechada, e nela a aba desce sobre a parede da
     * frente — é lá que o ímã dela encontra o par embutido no corpo. Começar em
     * zero deixava a língua esticada para fora com a caixa fechada, apontando
     * para o nada.
     *
     * Positivo em X porque a aba se estende em +Z a partir da dobradiça, e um
     * giro positivo nesse eixo leva +Z para baixo.
     *
     * Ela ainda sai ANTES da tampa: precisa soltar da parede para a capa poder
     * girar. Por isso termina o movimento na primeira metade do curso — o que
     * agora significa chegar a zero, não sair dele.
     */
    if (abaRef.current) {
      abaRef.current.rotation.x =
        (Math.PI / 2) * (1 - Math.min(suave.current * 2, 1));
    }

    /*
     * O lance de baixo da envolvente solta primeiro de todos: ele está preso
     * sob o fundo, e enquanto não sair a aba da frente não tem como subir.
     * Mesmo sentido de giro da aba — os dois lances desenrolam para o mesmo
     * lado, como uma cinta sendo aberta.
     */
    if (abaSobRef.current) {
      abaSobRef.current.rotation.x =
        (Math.PI / 2) * (1 - Math.min(suave.current * 3, 1));
    }

    /*
     * As laterais abrem PARA FORA, em sentidos opostos. Elas saem primeiro de
     * todas (saturam a um terço do curso): na peça real é preciso liberá-las
     * antes de levantar a tampa, senão elas travam nas paredes do berço.
     */
    const lateral = (Math.PI / 2) * Math.min(suave.current * 3, 1);

    if (lateralEsqRef.current) lateralEsqRef.current.rotation.z = -lateral;
    if (lateralDirRef.current) lateralDirRef.current.rotation.z = lateral;
  });

  const painel = (
    sx: number,
    sy: number,
    sz: number,
    px: number,
    py: number,
    pz: number,
    key: string,
    pele: Pele,
  ) => (
    <Chapa key={key} escala={[sx, sy, sz]} posicao={[px, py, pz]} pele={pele} showEdges={showEdges} />
  );

  // A capa por fora e a guarda por dentro; a bandeja e o forro dela.
  const capa = (face: Face): Pele => ({ fora: cores.lid, dentro: cores.lidInside, face });
  const bandeja = (face: Face): Pele => ({ fora: cores.base, dentro: cores.baseInside, face });

  /*
   * Os ímãs, na ponta da aba. Desenhados porque são a razão do modelo: sem
   * eles a peça parece uma caixa livro, e o usuário não enxerga o que está
   * pagando na lista de materiais.
   *
   * Recebe o comprimento do lance em que ficam: na envolvente eles vão no
   * lance de baixo, que é o que encosta no fundo.
   */
  const imasNaPonta = (comprimento: number) =>
    imas > 0 &&
    Array.from({ length: imas }, (_, i) => (
      <mesh
        key={`ima-${i}`}
        position={[
          // Espalhados na largura, simétricos em torno do centro.
          ((i + 0.5) / imas - 0.5) * capaW * 0.6,
          -t * 0.6,
          comprimento * 0.82,
        ]}
        castShadow
      >
        <cylinderGeometry args={[t * 0.9, t * 0.9, t * 0.5, 16]} />
        <meshStandardMaterial color="#8A8F98" roughness={0.35} metalness={0.85} />
      </mesh>
    ));

  // A lombada fica na borda TRASEIRA: é onde o livro abre.
  const zLombada = -capaD / 2 - t / 2;

  return (
    // A envolvente sobe uma espessura: é o vão por onde o lance de baixo da
    // aba passa entre o fundo e o chão.
    // Sem contracapa é a base que apoia no chão, uma espessura mais baixa.
    <group position={[0, l.temContracapa ? t / 2 + (abaSob > 0 ? t : 0) : -t / 2, 0]}>
      {/* ── Contracapa: o painel que apoia no chão ─────────────────────── */}
      {l.temContracapa && painel(capaW, t, capaD, 0, 0, 0, "contracapa", capa("cima"))}

      {/* ── Lombada: em pé na borda traseira, unindo as duas capas ─────── */}
      {l.temContracapa
        ? painel(capaW, lombada, t, 0, lombada / 2, zLombada, "lombada", capa("frente"))
        : painel(capaW, lombada - t / 2, t, 0, lombada / 2 + t / 4, zLombada, "lombada", capa("frente"))}

      {/* ── Fecho inferior: em pé na frente, por onde o de cima encosta ── */}
      {l.fechoInferior > 0 &&
        painel(
          capaW,
          l.fechoInferior * fator,
          t,
          0,
          (l.fechoInferior * fator) / 2,
          capaD / 2 + t / 2,
          "fecho-inferior",
          capa("tras"),
        )}

      {/*
       * ── Tampa: gira em torno do topo da lombada ──────────────────────
       *
       * O grupo tem origem NA DOBRADIÇA e o painel é deslocado meia
       * profundidade para frente: assim a rotação acontece na canaleta, e não
       * no centro da tampa (que a faria varrer o interior da caixa).
       */}
      <group ref={tampaRef} position={[0, lombada, zLombada]}>
        {painel(capaW, t, capaD, 0, 0, capaD / 2, "tampa", capa("baixo"))}

        {/*
         * Aba dianteira: fechamento do livro ou fecho magnético.
         *
         * As duas ocupam a mesma posição e nunca coexistem — o livro tem `aba`,
         * o ímã tem `magnetFlap`. Desenhá-las pelo mesmo grupo mantém uma
         * dobradiça só na cena, que é o que a peça real tem.
         */}
        {abaDianteira > 0 && (
          <group ref={abaRef} position={[0, 0, capaD]}>
            {painel(capaW, t, abaDianteira, 0, 0, abaDianteira / 2, "aba", capa("baixo"))}

            {/* Sem segundo lance, os ímãs ficam na ponta desta aba. */}
            {abaSob === 0 && imasNaPonta(abaDianteira)}

            {abaSob > 0 && (
              <group ref={abaSobRef} position={[0, 0, abaDianteira]}>
                {painel(capaW, t, abaSob, 0, 0, abaSob / 2, "aba-sob", capa("baixo"))}
                {imasNaPonta(abaSob)}
              </group>
            )}
          </group>
        )}

        {/*
         * Abas laterais: descem pelas bordas da tampa e se recolhem para
         * dentro ao fechar. Giram no sentido oposto uma da outra.
         */}
        {sideFlap > 0 && (
          <>
            <group ref={lateralEsqRef} position={[-capaW / 2, 0, capaD / 2]}>
              {painel(t, sideFlap, capaD, -t / 2, -sideFlap / 2, 0, "aba-lat-esq", capa("direita"))}
            </group>
            <group ref={lateralDirRef} position={[capaW / 2, 0, capaD / 2]}>
              {painel(t, sideFlap, capaD, t / 2, -sideFlap / 2, 0, "aba-lat-dir", capa("esquerda"))}
            </group>
          </>
        )}
      </group>

      {/*
       * ── Dobrável: duas laterais, cada uma com uma aba em cada ponta ───
       *
       * Não há berço. As abas colam por dentro da lombada e do fecho inferior;
       * a capa é a frente, o fundo e as costas da caixa.
       */}
      {l.abaDaLateral > 0 &&
        [-1, 1].map((lado) => {
          const aba = l.abaDaLateral * fator;
          // Uma espessura abaixo da tampa, para as faces não coincidirem.
          const alto = Math.max(lombada - t, t);
          // E uma atrás do fecho superior, que desce por fora das abas da frente.
          const fundo = -bercoD / 2;
          const frente = bercoD / 2 - 1.1 * t;

          return (
            <group key={lado} position={[0, t / 2 + alto / 2, 0]}>
              {painel(
                t,
                alto,
                frente - fundo,
                (lado * (bercoW - t)) / 2,
                0,
                (frente + fundo) / 2,
                "lateral",
                bandeja(lado < 0 ? "direita" : "esquerda"),
              )}
              {[fundo + t / 2, frente - t / 2].map((z, ponta) =>
                painel(
                  aba,
                  alto,
                  t,
                  lado * (bercoW / 2 - t - aba / 2),
                  0,
                  z,
                  `aba-${ponta}`,
                  bandeja(ponta === 0 ? "frente" : "tras"),
                ),
              )}
            </group>
          );
        })}

      {/* Na dobrável o fundo é a contracapa, e a placa entra entre as abas. */}
      <DentroDaCaixa
        placa={placa}
        berco={berco}
        // Até a face de baixo da tampa fechada.
        alto={l.abaDaLateral > 0 ? lombada - 1.1 * t : bercoH - 0.1 * t}
        fator={fator}
        vaoW={bercoW - 2 * t}
        vaoD={l.abaDaLateral > 0 ? bercoD - 3.1 * t : bercoD - 2 * t}
        piso={l.abaDaLateral > 0 ? t / 2 : 1.5 * t}
        t={t}
        z={l.abaDaLateral > 0 ? -0.55 * t : 0}
        showEdges={showEdges}
      />

      {/* ── Berço: bandeja de quatro paredes colada sobre a contracapa ─── */}
      {l.abaDaLateral === 0 && (
      <group position={[0, t / 2, 0]}>
        {painel(bercoW, t, bercoD, 0, t / 2, 0, "berco-fundo", bandeja("cima"))}
        {painel(t, bercoH, bercoD, -(bercoW - t) / 2, t + bercoH / 2, 0, "berco-esq", bandeja("direita"))}
        {painel(t, bercoH, bercoD, (bercoW - t) / 2, t + bercoH / 2, 0, "berco-dir", bandeja("esquerda"))}
        {painel(bercoW - 2 * t, bercoH, t, 0, t + bercoH / 2, (bercoD - t) / 2, "berco-frente", bandeja("tras"))}
        {painel(bercoW - 2 * t, bercoH, t, 0, t + bercoH / 2, -(bercoD - t) / 2, "berco-tras", bandeja("frente"))}
      </group>
      )}
    </group>
  );
}

/**
 * Caixa luva e caixa gaveta: luva externa + gaveta deslizando para fora.
 *
 * Os modelos diferem no FUNDO da luva. Na caixa luva ela é um tubo, aberta nas
 * duas pontas; na caixa gaveta um painel fecha a ponta de trás, e a
 * gaveta só sai pela frente.
 *
 * Componente próprio, como o TuboMesh, porque são DUAS peças com posições
 * relativas — não cabe no arranjo de painéis de uma caixa única.
 *
 * As medidas informadas são as internas da gaveta; a luva é derivada delas,
 * vencendo as paredes da gaveta e a folga de deslize, exatamente como no
 * cálculo de material.
 */
function GavetaMesh({
  widthMm,
  heightMm,
  depthMm,
  espessuraMm,
  abertura,
  cores,
  showEdges,
  fundoFechado,
  placa,
  berco,
  semTampa,
}: {
  widthMm: number;
  heightMm: number;
  depthMm: number;
  espessuraMm: number;
  abertura: number;
  cores: BoxColors;
  showEdges: boolean;
  /** Fecha a ponta de trás da luva: é o que faz da caixa luva uma gaveta. */
  fundoFechado: boolean;
  placa: PlacaNaCena | null;
  berco: CradleScene | null;
  semTampa: boolean;
}) {
  // Usa o deslize MÁXIMO, não o atual: normalizar pela posição corrente faria
  // a peça inchar conforme o usuário fecha a gaveta.
  const profundidadeVisivel = depthMm * (1 + SLIDE_RATIO);
  const fator =
    SCENE_MAX_UNITS / Math.max(widthMm, heightMm, profundidadeVisivel, 1);

  const w = widthMm * fator;
  const h = heightMm * fator;
  const d = depthMm * fator;

  // Espessura visível limitada a um terço da menor dimensão, senão em caixas
  // pequenas as paredes se atravessam.
  const t = Math.min(
    Math.max(espessuraMm * fator, MIN_WALL_UNITS),
    w / 3,
    h / 3,
  );

  // Folga de deslize: a mesma ideia do cálculo, em proporção visível.
  const folga = t * 0.6;

  // Gaveta montada (fundo + paredes) e seção interna da luva em volta dela.
  const gavetaW = w + 2 * t;
  const gavetaH = h + t;
  const secaoW = gavetaW + folga;
  const secaoH = gavetaH + folga;

  const deslizeMaximo = d * SLIDE_RATIO;
  const deslize = deslizeMaximo * abertura;

  const gavetaRef = useRef<THREE.Group>(null);
  const suave = useAberturaSuave(abertura);

  useFrame(() => {
    if (gavetaRef.current) {
      gavetaRef.current.position.z = deslizeMaximo * suave.current;
    }
  });

  const painel = (
    sx: number,
    sy: number,
    sz: number,
    px: number,
    py: number,
    pz: number,
    key: string,
    pele: Pele,
  ) => (
    <Chapa
      key={key}
      escala={[sx, sy, sz]}
      posicao={[px, py, pz]}
      pele={pele}
      showEdges={showEdges}
    />
  );

  const luva = (face: Face): Pele => ({ fora: cores.lid, dentro: cores.lidInside, face });
  const gaveta = (face: Face): Pele => ({ fora: cores.base, dentro: cores.baseInside, face });

  return (
    // Eleva o conjunto para que a base da luva encoste no chão, e o recua metade
    // do deslize: a câmera mira o centro, e a gaveta só sai para a frente.
    <group position={[0, semTampa ? 0 : t, semTampa ? 0 : -deslizeMaximo / 2]}>
      <group visible={!semTampa}>
      {/* ── Luva: cinta fechada em volta da gaveta ─────────────────────── */}
      {painel(secaoW + 2 * t, t, d, 0, -t / 2, 0, "luva-fundo", luva("cima"))}
      {painel(secaoW + 2 * t, t, d, 0, secaoH + t / 2, 0, "luva-topo", luva("baixo"))}
      {painel(t, secaoH, d, -(secaoW + t) / 2, secaoH / 2, 0, "luva-esq", luva("direita"))}
      {painel(t, secaoH, d, (secaoW + t) / 2, secaoH / 2, 0, "luva-dir", luva("esquerda"))}

      {/*
       * Fundo da luva — só na caixa gaveta. Fecha a ponta OPOSTA à saída da
       * gaveta (que desliza para +z), cobrindo a boca inteira, paredes da luva
       * incluídas, e assenta por fora dela.
       */}
      {fundoFechado &&
        painel(secaoW + 2 * t, secaoH + 2 * t, t, 0, secaoH / 2, -(d + t) / 2, "luva-tras", { ...luva("frente"), topo: cores.lidTop })}
      </group>

      {/*
       * ── Gaveta: bandeja que desliza ───────────────────────────────────
       *
       * As cinco peças vivem num grupo próprio para que o deslize seja UMA
       * transformação animada, e não cinco posições recalculadas em paralelo
       * — que poderiam sair de sincronia entre si durante o movimento.
       */}
      <group ref={gavetaRef} position={[0, 0, deslize]}>
        {painel(gavetaW, t, d, 0, t / 2, 0, "gav-fundo", gaveta("cima"))}
        {painel(t, gavetaH, d, -(gavetaW - t) / 2, gavetaH / 2, 0, "gav-esq", gaveta("direita"))}
        {painel(t, gavetaH, d, (gavetaW - t) / 2, gavetaH / 2, 0, "gav-dir", gaveta("esquerda"))}
        {painel(gavetaW - 2 * t, gavetaH, t, 0, gavetaH / 2, (d - t) / 2, "gav-frente", gaveta("tras"))}
        {painel(gavetaW - 2 * t, gavetaH, t, 0, gavetaH / 2, -(d - t) / 2, "gav-tras", gaveta("frente"))}

        {/* A placa e o berço correm junto com a gaveta. */}
        <DentroDaCaixa
          placa={placa}
          berco={berco}
          fator={fator}
          vaoW={w}
          vaoD={d - 2 * t}
          alto={h - 0.1 * t}
          piso={t}
          t={t}
          showEdges={showEdges}
        />
      </group>
    </group>
  );
}

/**
 * Geometria da família do colarinho para o desenho, em mm.
 *
 * O desenho não pode recusar: enquanto o usuário digita, as alturas passam por
 * combinações que o motor rejeita (e a tela já mostra o erro). O colarinho alto
 * demais para no teto, para a caixa continuar na tela.
 */
function geometriaDoColarinho(props: BoxMeshProps): {
  layout: CollarLayout;
  lid: LidDimensions;
  t: number;
} {
  const modelo = props.boxModel ?? "rigid_collar";
  const t = props.thicknessMm ?? 0;

  const pedida = resolveLidDimensions(modelo, props.widthMm, props.heightMm, props.depthMm, t, {
    lid_width_mm: props.lidWidthMm,
    lid_depth_mm: props.lidDepthMm,
    lid_height_mm: props.lidHeightMm,
  })!;

  /*
   * As medidas são as da BASE: as seções vêm direto delas. A redução do
   * colarinho não muda o desenho — a folga lá é desenhada em proporção à
   * espessura.
   */
  const neckH = isNeck(modelo) ? neckHeight(props.heightMm, pedida.heightMm, props.neckHeightMm) : 0;
  const teto = Math.max(props.heightMm + pedida.heightMm + neckH - 2 * t, 1);
  const pedidaDoColarinho = isNeck(modelo) ? null : props.collarHeightMm;

  return {
    layout: {
      collarW: Math.max(props.widthMm - 5, 1),
      collarD: Math.max(props.depthMm - 5, 1),
      collarH: Math.min(pedidaDoColarinho ?? teto, teto),
      baseW: props.widthMm,
      baseD: props.depthMm,
      baseH: props.heightMm,
      neckH,
    },
    lid: pedida,
    t,
  };
}

type TipoDeColarinho = NonNullable<SheetParams["collar_type"]>;

/**
 * Família do colarinho: base, colarinho e tampa.
 *
 * Componente próprio, como a gaveta, porque são TRÊS peças com posições
 * relativas. Base e tampa têm a mesma seção; o colarinho é uma bandeja (fundo
 * e quatro paredes) assentada no fundo da base e sobrando acima dela.
 *
 * Fechada, a tampa desce até a base na caixa com colarinho, e pousa no topo do
 * colarinho na caixa com pescoço — deixando o pescoço à mostra entre as duas.
 * Abrir é a tampa subindo até passar do colarinho.
 */
function ColarinhoMesh({
  geometria,
  placa,
  berco,
  semTampa,
  heightMm,
  abertura,
  cores,
  tipo,
  showEdges,
}: {
  geometria: ReturnType<typeof geometriaDoColarinho>;
  placa: PlacaNaCena | null;
  berco: CradleScene | null;
  semTampa: boolean;
  heightMm: number;
  abertura: number;
  cores: BoxColors;
  tipo: TipoDeColarinho;
  showEdges: boolean;
}) {
  const { layout: l, lid } = geometria;

  // Envelope ABERTO, como os outros modelos: a peça não muda de escala
  // enquanto o usuário arrasta o controle de abertura.
  const vaoMm = heightMm * LID_GAP_RATIO;
  const alturaAbertaMm = geometria.t + l.collarH + vaoMm + lid.heightMm;

  const fator =
    SCENE_MAX_UNITS /
    Math.max(lid.widthMm + 2 * geometria.t, lid.depthMm + 2 * geometria.t, alturaAbertaMm, 1);

  // Espessura visível: real quando dá para ver, mínima quando não, e nunca
  // tão grossa que as paredes se atravessem.
  const t = Math.min(
    Math.max(geometria.t * fator, MIN_WALL_UNITS),
    (l.collarW * fator) / 6,
    (l.collarD * fator) / 6,
  );

  // Seções, de dentro para fora: vão, colarinho, folga, base/tampa.
  const vaoW = Math.max(l.collarW * fator - 2 * t, t);
  const vaoD = Math.max(l.collarD * fator - 2 * t, t);
  const colarW = vaoW + 2 * t;
  const colarD = vaoD + 2 * t;
  const folga = t * 0.6;
  const caixaW = colarW + 2 * folga + 2 * t;
  const caixaD = colarD + 2 * folga + 2 * t;

  const hb = l.baseH * fator;
  const hl = lid.heightMm * fator;
  const pescoco = l.neckH * fator;

  // Borda de baixo da tampa fechada: na base, ou acima do pescoço.
  const tampaFechada = hb + pescoco;

  /*
   * O colarinho assenta no fundo da base (y = t). No pescoço ele vai sempre
   * até o teto da tampa — é nele que ela pousa. No colarinho, até onde o
   * usuário pediu, sem nunca atravessar o teto nem ficar abaixo da borda da
   * base (a espessura desenhada não é a real, e as contas em mm não bastam).
   */
  const teto = tampaFechada + hl - t;
  const colarinhoTopo =
    l.neckH > 0
      ? teto
      : Math.min(Math.max(t + l.collarH * fator, hb + t), teto);
  const hc = colarinhoTopo - t;

  // A tampa sobe até passar do colarinho, mais o vão da vista explodida.
  const subidaMaxima = colarinhoTopo - tampaFechada + vaoMm * fator;

  const tampaRef = useRef<THREE.Group>(null);
  const suave = useAberturaSuave(abertura);

  useFrame(() => {
    if (tampaRef.current) {
      tampaRef.current.position.y = tampaFechada + subidaMaxima * suave.current;
    }
  });

  const painel = (
    sx: number,
    sy: number,
    sz: number,
    px: number,
    py: number,
    pz: number,
    key: string,
    pele: Pele,
    transparente = false,
  ) => (
    <Chapa
      key={key}
      escala={[sx, sy, sz]}
      posicao={[px, py, pz]}
      pele={pele}
      acetato={transparente}
      showEdges={showEdges}
    />
  );

  const base = (face: Face): Pele => ({ fora: cores.base, dentro: cores.baseInside, face });
  const tampa = (face: Face): Pele => ({ fora: cores.lid, dentro: cores.lidInside, face });
  const colar = (face: Face): Pele => ({ fora: cores.collar, dentro: cores.collarInside, face });

  // Só a bandeja tem fundo; as laterais e o acetato são uma cinta em pé.
  const acetato = tipo === "acetate";
  const comFundo = tipo === "board";

  return (
    <group>
      {/* ── Base: fundo e quatro paredes ───────────────────────────────── */}
      {painel(caixaW, t, caixaD, 0, t / 2, 0, "base-fundo", base("cima"))}
      {painel(t, hb, caixaD, -(caixaW - t) / 2, hb / 2, 0, "base-esq", base("direita"))}
      {painel(t, hb, caixaD, (caixaW - t) / 2, hb / 2, 0, "base-dir", base("esquerda"))}
      {painel(caixaW - 2 * t, hb, t, 0, hb / 2, (caixaD - t) / 2, "base-frente", base("tras"))}
      {painel(caixaW - 2 * t, hb, t, 0, hb / 2, -(caixaD - t) / 2, "base-tras", base("frente"))}

      {/* ── Colarinho: bandeja ou cinta, no fundo da base ──────────────── */}
      {comFundo &&
        painel(colarW, t, colarD, 0, t + t / 2, 0, "colar-fundo", colar("cima"))}
      {painel(t, hc, colarD, -(colarW - t) / 2, t + hc / 2, 0, "colar-esq", colar("direita"), acetato)}
      {painel(t, hc, colarD, (colarW - t) / 2, t + hc / 2, 0, "colar-dir", colar("esquerda"), acetato)}
      {painel(colarW - 2 * t, hc, t, 0, t + hc / 2, (colarD - t) / 2, "colar-frente", colar("tras"), acetato)}
      {painel(colarW - 2 * t, hc, t, 0, t + hc / 2, -(colarD - t) / 2, "colar-tras", colar("frente"), acetato)}

      <DentroDaCaixa
        placa={placa}
        berco={berco}
        alto={tampaFechada + hl - (comFundo ? 3.1 : 2.1) * t}
        fator={fator}
        vaoW={vaoW}
        vaoD={vaoD}
        piso={comFundo ? 2 * t : t}
        t={t}
        showEdges={showEdges}
      />

      {/*
       * ── Tampa: teto e quatro saias, mesma seção da base ─────────────
       *
       * Num grupo próprio, ancorado na BORDA DE BAIXO da tampa: o
       * deslocamento animado é uma transformação só.
       */}
      <group ref={tampaRef} visible={!semTampa} position={[0, tampaFechada + subidaMaxima * abertura, 0]}>
        {painel(caixaW, t, caixaD, 0, hl - t / 2, 0, "tampa-topo", { ...tampa("baixo"), topo: cores.lidTop })}
        {painel(t, hl - t, caixaD, -(caixaW - t) / 2, (hl - t) / 2, 0, "tampa-esq", tampa("direita"))}
        {painel(t, hl - t, caixaD, (caixaW - t) / 2, (hl - t) / 2, 0, "tampa-dir", tampa("esquerda"))}
        {painel(caixaW - 2 * t, hl - t, t, 0, (hl - t) / 2, (caixaD - t) / 2, "tampa-frente", tampa("tras"))}
        {painel(caixaW - 2 * t, hl - t, t, 0, (hl - t) / 2, -(caixaD - t) / 2, "tampa-tras", tampa("frente"))}
      </group>
    </group>
  );
}

/**
 * A família do colarinho em cilindro: base, colarinho e tampa como COPOS.
 *
 * As mesmas alturas e posições do ColarinhoMesh, desenhadas por revolução como
 * o tubo (ver perfilCopo e perfilTampa): o colarinho é um anel dentro do copo
 * da base, e a tampa um copo invertido com o mesmo raio da base.
 */
function ColarinhoRedondoMesh({
  geometria,
  placa,
  berco,
  semTampa,
  diametroMenorMm,
  heightMm,
  abertura,
  cores,
  acetato,
  showEdges,
}: {
  geometria: ReturnType<typeof geometriaDoColarinho>;
  placa: PlacaNaCena | null;
  berco: CradleScene | null;
  semTampa: boolean;
  /** Null na redonda. */
  diametroMenorMm: number | null;
  heightMm: number;
  abertura: number;
  cores: BoxColors;
  acetato: boolean;
  showEdges: boolean;
}) {
  const { layout: l, lid } = geometria;
  const profundidadeMm = diametroMenorMm ?? l.baseW;

  const vaoMm = heightMm * LID_GAP_RATIO;
  const alturaAbertaMm = geometria.t + l.collarH + vaoMm + lid.heightMm;

  const fator =
    SCENE_MAX_UNITS /
    Math.max(lid.widthMm + 2 * geometria.t, profundidadeMm + 2 * geometria.t, alturaAbertaMm, 1);

  // Oval: a redonda achatada em um eixo, como no tubo.
  const achatamento = l.baseW > 0 ? profundidadeMm / l.baseW : 1;

  // Espessura visível com o piso das outras peças, e no máximo um sexto do
  // raio, para o copo estreito não virar um bastão maciço.
  const t = Math.min(
    Math.max(geometria.t * fator, MIN_WALL_UNITS),
    (l.collarW * fator) / 12,
  );

  // Raios, de dentro para fora: vão, colarinho, folga, base/tampa.
  const rVao = Math.max((l.collarW * fator) / 2 - t, t);
  const rColar = rVao + t;
  const rCaixa = rColar + t * 0.6;

  const hb = l.baseH * fator;
  const hl = lid.heightMm * fator;
  const pescoco = l.neckH * fator;
  const tampaFechada = hb + pescoco;

  // As mesmas regras do ColarinhoMesh para o topo do colarinho.
  const teto = tampaFechada + hl - t;
  const colarinhoTopo =
    l.neckH > 0 ? teto : Math.min(Math.max(t + l.collarH * fator, hb + t), teto);
  const hc = colarinhoTopo - t;

  const subidaMaxima = colarinhoTopo - tampaFechada + vaoMm * fator;

  const tampaRef = useRef<THREE.Group>(null);
  const suave = useAberturaSuave(abertura);

  useFrame(() => {
    if (tampaRef.current) {
      tampaRef.current.position.y = tampaFechada + subidaMaxima * suave.current;
    }
  });

  return (
    <group>
      <group scale={[1, 1, achatamento]}>
        <Copo
          rInterno={rCaixa}
          rExterno={rCaixa + t}
          altura={hb}
          fundo={t}
          fora={cores.base}
          dentro={cores.baseInside}
          showEdges={showEdges}
        />

        {/* O colarinho é uma tira em volta: não tem fundo. */}
        <group position={[0, t, 0]}>
          <Revolucao
            perfil={perfilAnel(rVao, rColar, hc)}
            cor={cores.collar}
            acetato={acetato}
            showEdges={showEdges}
          />
        </group>

        <group
          ref={tampaRef}
          visible={!semTampa}
          position={[0, tampaFechada + subidaMaxima * abertura, 0]}
        >
          <TampaRedonda rInterno={rCaixa} rExterno={rCaixa + t} altura={hl} topo={t} cores={cores} showEdges={showEdges} />
        </group>
      </group>

      {/* Fora do grupo achatado: a placa já tem os dois diâmetros. */}
      <DentroDaCaixa
        placa={placa}
        berco={berco}
        alto={tampaFechada + hl - 2.1 * t}
        fator={fator}
        vaoW={2 * rVao}
        vaoD={2 * rVao * achatamento}
        piso={t}
        t={t}
        redonda
        showEdges={showEdges}
      />
    </group>
  );
}

/* ── Caixa de envio (RSC) ─────────────────────────────────────────────── */

/**
 * Ângulo das abas de cima, medido a partir da parede (0 = a aba continua a
 * parede para cima), positivo para FORA.
 *
 * Os dois valores vêm de `caixa-envio/caixa-envio.blend`, que é a peça
 * modelada: −90° é a aba deitada fechando a caixa, e +120° é a pose em que ela
 * passa da horizontal e cai um pouco para fora — o escancarado que faz uma
 * caixa de envio ser reconhecida à primeira vista.
 */
const ABA_FECHADA = -Math.PI / 2;
const ABA_ABERTA = (120 * Math.PI) / 180;

/**
 * A ordem da dobra: as MENORES fecham primeiro.
 *
 * Uma caixa americana não fecha as quatro abas de uma vez. As abas internas —
 * as das paredes curtas — deitam primeiro, e as externas pousam por cima delas.
 * É o que a fita sela depois, e é a única ordem possível: invertida, a aba de
 * baixo teria que atravessar a de cima para chegar ao lugar.
 *
 * A ordem vem do `.blend`, das chaves de `Hinge_TopFlap_*`. Abrindo, as externas
 * saem primeiro (quadros 1→20) e só então as internas (20→40); fechando é o
 * inverso, que é a sequência de quem monta a caixa.
 *
 * As faixas aqui NÃO são as do arquivo. Lá as externas gastam os primeiros 21%
 * da janela e depois nada acontece por mais da metade dela — bom para uma
 * animação que roda sozinha, ruim para um slider, onde metade do curso ficaria
 * morta. Os dois trechos abaixo repartem o curso inteiro e se cruzam de leve no
 * meio, para o movimento não parar seco na passagem de um par para o outro.
 */
const CURSO_EXTERNA = [0, 0.6] as const;
const CURSO_INTERNA = [0.4, 1] as const;

/** Onde `valor` está dentro do trecho, de 0 a 1. Fora dele, grudado na ponta. */
function trecho(valor: number, [inicio, fim]: readonly [number, number]): number {
  return Math.min(Math.max((valor - inicio) / (fim - inicio), 0), 1);
}

/**
 * Caixa de envio — a americana (RSC, FEFCO 0201).
 *
 * ══════════════════════════════════════════════════════════════════════════
 * Por que DESENHADA e não carregada do Blender
 * ══════════════════════════════════════════════════════════════════════════
 *
 * O modelo assado chegou a entrar aqui e teve de sair: a caixa se deformava
 * durante a dobra.
 *
 * A causa é a escala por eixo. O arquivo tem UMA medida (2000 × 1800 × 2000) e
 * a tela o estica até a que o usuário digitou — numa caixa 300 × 80 × 250 isso
 * é [0,15 · 0,044 · 0,125]. Enquanto cada painel está alinhado aos eixos,
 * esticar funciona. Painel GIRADO, não: escalar mais um eixo que o outro o
 * cisalha, e o retângulo vira um paralelogramo. Aqui giram as oito abas ao
 * mesmo tempo, e na pose aberta as quatro de cima ficariam permanentemente
 * tortas.
 *
 * Um RSC, porém, são doze retângulos. Desenhá-lo custa esta função e resolve o
 * problema pela raiz: cada painel nasce com a medida certa, a espessura é a
 * mesma nos quatro lados, e nada cisalha em ângulo nenhum.
 *
 * O .blend continua sendo a fonte: dele vieram a construção (quatro paredes,
 * quatro abas em cima, quatro embaixo), a ordem das dobras e os dois ângulos
 * acima. O que não veio foi o arquivo.
 *
 * ══════════════════════════════════════════════════════════════════════════
 *
 * O comprimento da aba é METADE DA PROFUNDIDADE nas oito, e não metade da
 * parede de cada uma. É o que o motor de preço cobra — o blank tem altura
 * `heightMm + depthMm`, ou seja, parede mais duas abas de D/2 (ver
 * BlankCalculator::Rsc). Desenhar diferente do que se cobra seria a tela
 * mentindo sobre a peça que vai ser cortada.
 *
 * Consequência visível e correta: só as abas das paredes LONGAS se encontram no
 * meio. As das paredes curtas ficam com um vão entre si — é por ele que passa a
 * fita, e é assim numa caixa de verdade.
 */
function CaixaEnvioMesh({
  widthMm,
  heightMm,
  depthMm,
  espessuraMm,
  abertura,
  material,
  showEdges,
  berco,
}: {
  widthMm: number;
  heightMm: number;
  depthMm: number;
  espessuraMm: number;
  abertura: number;
  material: ReactNode;
  showEdges: boolean;
  berco: CradleScene | null;
}) {
  /*
   * Normaliza pela pose TOTALMENTE ABERTA, nunca pela atual — se o fator
   * acompanhasse o slider, a caixa mudaria de tamanho enquanto o usuário a
   * fecha, e pareceria que as medidas mudaram junto. A conta mora em
   * rscAberto() porque a câmera precisa do mesmo envelope.
   */
  const { abaMm, anguloAberto, ...planta } = rscAberto(widthMm, heightMm, depthMm);

  const fator = fatorDoEnvelope({ ...planta, h: heightMm });

  const w = widthMm * fator;
  const h = heightMm * fator;
  const d = depthMm * fator;
  const aba = abaMm * fator;

  // Mesma guarda de espessura da gaveta: papel de 0,4mm numa caixa de 300
  // sumiria, e uma espessura grande demais faria as paredes se atravessarem.
  const t = Math.min(Math.max(espessuraMm * fator, MIN_WALL_UNITS), w / 6, h / 6, d / 6);

  /*
   * A aba das paredes curtas é limitada à metade da largura.
   *
   * Numa caixa mais funda que larga, duas abas de D/2 se sobrepõem no meio — e
   * duas caixas coplanares no mesmo lugar brigam pelo z-buffer, produzindo o
   * cintilar que parece defeito de vídeo. O corte é só do DESENHO: o preço
   * continua cobrando a aba inteira, que é o que se corta de fato.
   */
  const abaLateral = Math.min(aba, w / 2);

  // As abas de frente/trás pousam sobre as laterais, como numa caixa montada.
  // Daí as duas camadas, embaixo e em cima.
  const camadaBaixa = t / 2;
  const camadaAlta = t + t / 2;

  const frente = useRef<THREE.Group>(null);
  const tras = useRef<THREE.Group>(null);
  const esquerda = useRef<THREE.Group>(null);
  const direita = useRef<THREE.Group>(null);

  const suave = useAberturaSuave(abertura);

  useFrame(() => {
    const curso = (faixa: readonly [number, number]) =>
      ABA_FECHADA + (anguloAberto - ABA_FECHADA) * trecho(suave.current, faixa);

    /*
     * Dois tempos, não um.
     *
     * As externas (frente e trás) percorrem o começo do curso; as internas
     * (esquerda e direita), o fim. Fechando — o slider indo para zero — as
     * internas chegam deitadas antes de as externas começarem a descer, que é
     * a ordem de quem monta a caixa.
     */
    const externa = curso(CURSO_EXTERNA);
    const interna = curso(CURSO_INTERNA);

    // Cada parede dobra para o SEU lado de fora: o sinal é o que diferencia a
    // frente da trás e a esquerda da direita.
    if (frente.current) frente.current.rotation.x = externa;
    if (tras.current) tras.current.rotation.x = -externa;
    if (esquerda.current) esquerda.current.rotation.z = interna;
    if (direita.current) direita.current.rotation.z = -interna;
  });

  const painel = (
    escala: [number, number, number],
    posicao: [number, number, number],
    key: string,
  ) => (
    <mesh key={key} scale={escala} position={posicao} castShadow receiveShadow>
      <boxGeometry args={[1, 1, 1]} />
      {material}
      {showEdges && <Vincos />}
    </mesh>
  );

  /** Uma aba articulada: nasce continuando a parede para cima e gira no vinco. */
  const abaMovel = (
    ref: React.RefObject<THREE.Group | null>,
    escala: [number, number, number],
    posicao: [number, number, number],
    key: string,
  ) => (
    <group key={key} ref={ref} position={posicao}>
      {painel(escala, [0, escala[1] / 2, 0], `${key}-painel`)}
    </group>
  );

  const larguraFrente = w - 2 * t;

  return (
    <group>
      {/* ── Fundo: as quatro abas de baixo, fechadas e em duas camadas ──── */}
      {painel([abaLateral, t, d], [-(w - abaLateral) / 2, camadaBaixa, 0], "fundo-esq")}
      {painel([abaLateral, t, d], [(w - abaLateral) / 2, camadaBaixa, 0], "fundo-dir")}
      {painel([w, t, aba], [0, camadaAlta, (d - aba) / 2], "fundo-frente")}
      {painel([w, t, aba], [0, camadaAlta, -(d - aba) / 2], "fundo-tras")}

      {/* ── As quatro paredes ─────────────────────────────────────────────── */}
      {painel([t, h, d], [-(w - t) / 2, h / 2, 0], "parede-esq")}
      {painel([t, h, d], [(w - t) / 2, h / 2, 0], "parede-dir")}
      {painel([larguraFrente, h, t], [0, h / 2, (d - t) / 2], "parede-frente")}
      {painel([larguraFrente, h, t], [0, h / 2, -(d - t) / 2], "parede-tras")}

      {berco && (
        <BercoMesh
          berco={berco}
          fator={fator}
          vaoW={w - 2 * t}
          vaoD={d - 2 * t}
          // As abas de cima, fechadas, descem meia espessura abaixo do vinco.
          alto={h - 2.6 * t}
          piso={2 * t}
          t={t}
          showEdges={showEdges}
        />
      )}

      {/*
        ── As quatro abas de cima ────────────────────────────────────────────
        As laterais dobram primeiro e ficam por baixo (vinco em h); as de
        frente e trás pousam sobre elas (vinco em h + t). É a ordem de quem
        monta a caixa, e é o que faz as duas camadas não se atravessarem
        quando fechadas.
      */}
      {abaMovel(esquerda, [t, abaLateral, d], [-(w - t) / 2, h, 0], "aba-esq")}
      {abaMovel(direita, [t, abaLateral, d], [(w - t) / 2, h, 0], "aba-dir")}
      {abaMovel(frente, [larguraFrente, aba, t], [0, h + t, (d - t) / 2], "aba-frente")}
      {abaMovel(tras, [larguraFrente, aba, t], [0, h + t, -(d - t) / 2], "aba-tras")}
    </group>
  );
}

/**
 * Perfil de um copo aberto em cima, para revolução.
 *
 * Os pontos traçam: fundo externo → parede externa → bordo → parede interna →
 * piso interno. Começar e terminar sobre o eixo (x = 0) fecha o sólido.
 *
 * Por que LatheGeometry e não um cilindro simples: um `cylinderGeometry` com
 * `openEnded` é uma casca sem espessura — o bordo some quando visto de cima e
 * a peça não comunica a espessura do material. A revolução de um perfil em
 * "U" produz um tubo com parede real, coerente com as caixas ocas.
 */
function perfilCopo(rInterno: number, rExterno: number, altura: number, fundo: number) {
  return {
    fora: [
      new THREE.Vector2(0, 0),
      new THREE.Vector2(rExterno, 0),
      new THREE.Vector2(rExterno, altura),
      new THREE.Vector2(rInterno, altura),
    ],
    dentro: [
      new THREE.Vector2(rInterno, altura),
      new THREE.Vector2(rInterno, fundo),
      new THREE.Vector2(0, fundo),
    ],
  };
}

/** Perfil da tampa: um copo invertido, aberto embaixo. O topo tem papel próprio. */
function perfilTampa(rInterno: number, rExterno: number, altura: number, topo: number) {
  return {
    topo: [new THREE.Vector2(0, altura), new THREE.Vector2(rExterno, altura)],
    saia: [
      new THREE.Vector2(rExterno, altura),
      new THREE.Vector2(rExterno, 0),
      new THREE.Vector2(rInterno, 0),
    ],
    dentro: [
      new THREE.Vector2(rInterno, 0),
      new THREE.Vector2(rInterno, altura - topo),
      new THREE.Vector2(0, altura - topo),
    ],
  };
}

/** Perfil do colarinho: uma parede em volta, sem fundo. */
function perfilAnel(rInterno: number, rExterno: number, altura: number) {
  return [
    new THREE.Vector2(rInterno, 0),
    new THREE.Vector2(rExterno, 0),
    new THREE.Vector2(rExterno, altura),
    new THREE.Vector2(rInterno, altura),
    new THREE.Vector2(rInterno, 0),
  ];
}

/**
 * Duplica cada quina do perfil, para a revolução sair com aresta VIVA.
 *
 * O LatheGeometry calcula a normal de cada ponto pela média dos dois trechos
 * que se encontram nele. Numa quina de 90° isso dá uma normal a 45° — e o
 * shader, interpolando de uma quina à outra, pintava a parede reta do tubo como
 * se fosse abaulada: clara em cima, onde a normal apontava para o céu, e quase
 * preta embaixo, onde apontava para o chão. O tubo parecia um barril sujo.
 *
 * Com o ponto repetido, o trecho entre os dois gêmeos tem comprimento zero e
 * não contribui para a média: cada face fica com a normal dela, e a parede sai
 * com uma luz só de cima a baixo, que é o que um cilindro de papelão tem.
 *
 * As pontas (sobre o eixo) não são quinas e ficam como estão.
 */
function comQuinasVivas(perfil: THREE.Vector2[]): THREE.Vector2[] {
  return perfil.flatMap((ponto, i) =>
    i === 0 || i === perfil.length - 1 ? [ponto] : [ponto, ponto.clone()],
  );
}

/** Uma superfície de revolução, de uma cor só. */
function Revolucao({
  perfil,
  cor,
  acetato = false,
  showEdges,
}: {
  perfil: THREE.Vector2[];
  cor: string;
  acetato?: boolean;
  showEdges: boolean;
}) {
  /*
   * DoubleSide, e não o FrontSide dos painéis.
   *
   * O LatheGeometry gera os triângulos com orientação oposta à das normais
   * que ele mesmo calcula. Com backface culling, a parede voltada para a
   * câmera é descartada e o que aparece é a superfície de trás — o tubo
   * parecia translúcido e com as cores invertidas.
   *
   * Desenhar as duas faces também é o correto para um recipiente ABERTO:
   * o interior da peça é superfície visível de verdade, não um artefato.
   * O shader inverte a normal nas faces de trás, então a iluminação sai
   * certa dos dois lados.
   */
  return (
    <CorDaPeca value={cor}>
      <mesh key={acetato ? "acetato" : "papel"} castShadow={!acetato} receiveShadow={!acetato}>
        <latheGeometry args={[comQuinasVivas(perfil), TUBO_SEGMENTOS]} />
        {acetato ? <Acetato hex={cor} /> : <Superficie hex={cor} side={THREE.DoubleSide} redonda />}
        {showEdges && <Vincos threshold={30} />}
      </mesh>
    </CorDaPeca>
  );
}

function Copo({
  rInterno,
  rExterno,
  altura,
  fundo,
  fora,
  dentro,
  showEdges,
}: {
  rInterno: number;
  rExterno: number;
  altura: number;
  fundo: number;
  fora: string;
  dentro: string;
  showEdges: boolean;
}) {
  const perfil = perfilCopo(rInterno, rExterno, altura, fundo);

  return (
    <>
      <Revolucao perfil={perfil.fora} cor={fora} showEdges={showEdges} />
      <Revolucao perfil={perfil.dentro} cor={dentro} showEdges={showEdges} />
    </>
  );
}

function TampaRedonda({
  rInterno,
  rExterno,
  altura,
  topo,
  cores,
  showEdges,
}: {
  rInterno: number;
  rExterno: number;
  altura: number;
  topo: number;
  cores: BoxColors;
  showEdges: boolean;
}) {
  const perfil = perfilTampa(rInterno, rExterno, altura, topo);

  return (
    <>
      <Revolucao perfil={perfil.topo} cor={cores.lidTop} showEdges={showEdges} />
      <Revolucao perfil={perfil.saia} cor={cores.lid} showEdges={showEdges} />
      <Revolucao perfil={perfil.dentro} cor={cores.lidInside} showEdges={showEdges} />
    </>
  );
}

/**
 * Embalagem cilíndrica: corpo + tampa, ambos por revolução.
 *
 * Não interpola as dimensões como a caixa: a geometria de revolução é
 * reconstruída a cada mudança de medida, e animar por escala engrossaria a
 * parede junto com o diâmetro — uma mentira visual sobre o material. Como o
 * perfil tem 6 pontos e 64 segmentos, reconstruir é barato.
 */
function TuboMesh({
  diametroMm,
  diametroMenorMm,
  alturaMm,
  espessuraMm,
  tampaMm,
  placa,
  berco,
  semTampa,
  abertura,
  cores,
  showEdges,
}: {
  diametroMm: number;
  /** Igual ao maior na redonda; menor na oval. */
  diametroMenorMm: number;
  alturaMm: number;
  espessuraMm: number;
  tampaMm: { widthMm: number; heightMm: number } | null;
  placa: PlacaNaCena | null;
  berco: CradleScene | null;
  semTampa: boolean;
  abertura: number;
  cores: BoxColors;
  showEdges: boolean;
}) {
  const alturaConjunto = tampaMm
    ? alturaMm * (1 + LID_GAP_RATIO) + tampaMm.heightMm
    : alturaMm;

  const fator = SCENE_MAX_UNITS / Math.max(diametroMm, diametroMenorMm, alturaConjunto, 1);

  // A oval é a redonda achatada em um eixo: a revolução não gera elipse.
  const achatamento = diametroMm > 0 ? diametroMenorMm / diametroMm : 1;

  // Espessura visível com o mesmo piso das caixas, e limitada a um terço do
  // raio para que tubos estreitos não virem um bastão maciço.
  const raio = (diametroMm / 2) * fator;
  const t = Math.min(Math.max(espessuraMm * fator, MIN_WALL_UNITS), raio / 3);

  const altura = alturaMm * fator;

  const alturaTampa = (tampaMm?.heightMm ?? 0) * fator;

  /*
   * Fechada, a saia da tampa CAPA o topo do corpo e o tampo pousa no bordo —
   * por isso a base dela desce uma altura de tampa. Apenas zerar o vão a
   * deixaria pousada em cima com a saia apontando para fora do corpo, que é o
   * oposto de uma tampa fechada.
   *
   * O piso em zero cobre a tampa mais alta que o próprio tubo: nesse caso ela
   * capa o corpo inteiro e a saia encosta no chão, em vez de afundar.
   */
  const tampaFechadaY = Math.max(altura - alturaTampa, 0);
  const tampaAbertaY = altura + altura * LID_GAP_RATIO;

  const tampa = tampaMm
    ? {
        // lid.widthMm é o diâmetro INTERNO da tampa: ela desliza por fora do
        // corpo, então o raio interno dela já embute a folga de encaixe.
        rInterno: (tampaMm.widthMm / 2) * fator,
        y: tampaFechadaY + (tampaAbertaY - tampaFechadaY) * abertura,
      }
    : null;

  const tampaRef = useRef<THREE.Group>(null);
  const suave = useAberturaSuave(abertura);

  useFrame(() => {
    if (tampaRef.current) {
      tampaRef.current.position.y =
        tampaFechadaY + (tampaAbertaY - tampaFechadaY) * suave.current;
    }
  });

  return (
    <group>
      <group scale={[1, 1, achatamento]}>
        <Copo
          rInterno={raio}
          rExterno={raio + t}
          altura={altura}
          fundo={t}
          fora={cores.base}
          dentro={cores.baseInside}
          showEdges={showEdges}
        />

        {tampa && (
          <group ref={tampaRef} visible={!semTampa} position={[0, tampa.y, 0]}>
            <TampaRedonda
              rInterno={tampa.rInterno}
              rExterno={tampa.rInterno + t}
              altura={alturaTampa}
              topo={t}
              cores={cores}
              showEdges={showEdges}
            />
          </group>
        )}
      </group>

      {/* Fora do grupo achatado: a placa já tem os dois diâmetros. */}
      <DentroDaCaixa
        placa={placa}
        berco={berco}
        alto={altura - 2.1 * t}
        fator={fator}
        vaoW={2 * raio}
        vaoD={2 * raio * achatamento}
        piso={t}
        t={t}
        redonda
        showEdges={showEdges}
      />
    </group>
  );
}

/** Onde a alça prende, em fração da altura da parede. */
const ALCA_PRESA = 0.78;

/**
 * As alças da cesta, em mm. O documento não dá medida: a forma é proporcional à
 * caixa, e só o desenho a usa. Duas ficam nas pontas do lado mais comprido; uma
 * só passa por cima.
 */
function medidasDasAlcas(largura: number, profundidade: number, quantas: number) {
  const vao = quantas >= 2 ? 0.45 * Math.min(largura, profundidade) : Math.max(largura, profundidade);

  return { vao, sobe: (quantas >= 2 ? 0.5 : 0.45) * vao };
}

function AlcasMesh({
  alcas,
  w,
  h,
  d,
  t,
}: {
  alcas: BasketHandles;
  w: number;
  h: number;
  d: number;
  t: number;
}) {
  const { vao, sobe } = medidasDasAlcas(w, d, alcas.count);
  const raio = Math.max(0.3 * t, 0.009);
  const duas = alcas.count >= 2;
  const maior = Math.max(w, d);
  // Por fora das paredes, para não atravessá-las.
  const meio = duas ? vao / 2 : maior / 2 + raio;

  const curva = useMemo(() => {
    const preso = h * ALCA_PRESA;
    // Sobe reta até a borda e fecha em arco.
    const arco = Array.from({ length: 13 }, (_, i) => {
      const a = Math.PI * (1 - i / 12);
      return new THREE.Vector3(meio * Math.cos(a), h + sobe * Math.sin(a), 0);
    });

    return new THREE.CatmullRomCurve3([
      new THREE.Vector3(-meio, preso, 0),
      ...arco,
      new THREE.Vector3(meio, preso, 0),
    ]);
  }, [meio, h, sobe]);

  // Desenhada ao longo de X; `giro` a põe na parede certa.
  const comprida = w >= d;
  const giro = duas === comprida ? Math.PI / 2 : 0;
  const lados = duas ? [-1, 1] : [0];

  return lados.map((lado, i) => {
    const fora = lado * (maior / 2 + raio);

    return (
      <group key={lado} position={comprida ? [fora, 0, 0] : [0, 0, fora]} rotation-y={giro}>
        <mesh castShadow>
          <tubeGeometry args={[curva, 48, raio, 10, false]} />
          <FlatMaterial colorHex={alcas.colorHex} />
        </mesh>
        {[-1, 1].slice(0, Math.max(0, alcas.rivets - 2 * i)).map((ponta) => (
          <mesh key={ponta} position={[ponta * meio, h * ALCA_PRESA, 0]} castShadow>
            <sphereGeometry args={[1.9 * raio, 16, 12]} />
            <meshStandardMaterial color="#8A8F98" roughness={0.35} metalness={0.85} />
          </mesh>
        ))}
      </group>
    );
  });
}

/**
 * A malha da embalagem — uma caixa OCA, montada painel a painel.
 *
 * Por que não um cubo maciço: um bloco sólido não comunica que aquilo é um
 * recipiente. Com as paredes separadas o usuário enxerga o volume interno,
 * percebe a espessura do material que escolheu e entende de imediato a
 * diferença entre uma bandeja aberta e um saco fechado.
 *
 * Responsabilidade única: desenhar a embalagem com as proporções recebidas.
 * Não conhece Canvas, câmera, luzes nem estado da aplicação — o que permite
 * reusá-la em thumbnails, no PDF do orçamento ou em testes.
 */
export function BoxMesh(props: BoxMeshProps) {
  const { textureUrl, colorHex = COR_PADRAO, colors, reliefs = SEM_RELEVO } = props;
  const hex = colors?.base ?? colorHex;
  const textura = useMemo(() => (textureUrl ? { url: textureUrl, hex } : null), [textureUrl, hex]);

  return (
    <CorDaPeca value={colorHex}>
      <Textura value={textura}>
        <Relevos value={reliefs}>
          <Embalagem {...props} />
        </Relevos>
      </Textura>
    </CorDaPeca>
  );
}

/**
 * O desenho em si. Separado de <BoxMesh /> só para que a cor chegue aos vincos
 * por contexto: um componente não lê o contexto que ele mesmo fornece.
 */
function Embalagem({
  widthMm,
  heightMm,
  depthMm,
  boxModel = "rsc",
  thicknessMm,
  colorHex = COR_PADRAO,
  colors = null,
  handles = null,
  showEdges = true,
  aperture = 1,
  lidWidthMm = null,
  lidDepthMm = null,
  lidHeightMm = null,
  plateColorHex = null,
  cradle = null,
  openView = false,
  collarHeightMm = null,
  neckHeightMm = null,
  sheetParams = null,
}: BoxMeshProps) {
  // Blindagem contra valor fora da faixa: o slider entrega 0–1, mas o
  // componente é público e uma abertura negativa inverteria a dobradiça.
  const abertura = Math.min(Math.max(aperture, 0), 1);
  const cores: BoxColors = colors ?? {
    base: colorHex,
    baseInside: colorHex,
    lid: colorHex,
    lidTop: colorHex,
    lidInside: colorHex,
    collar: colorHex,
    collarInside: colorHex,
  };
  const aberturaSuave = useAberturaSuave(abertura);
  const grupo = useRef<THREE.Group>(null);

  const fundo = useRef<THREE.Mesh>(null);
  const tampa = useRef<THREE.Mesh>(null);
  const esquerda = useRef<THREE.Mesh>(null);
  const direita = useRef<THREE.Mesh>(null);
  const frente = useRef<THREE.Mesh>(null);
  const tras = useRef<THREE.Mesh>(null);

  // Tampa telescópica (só o modelo "bandeja"): topo + 4 saias descendo.
  const tampaTopo = useRef<THREE.Mesh>(null);
  const tampaEsq = useRef<THREE.Mesh>(null);
  const tampaDir = useRef<THREE.Mesh>(null);
  const tampaFrente = useRef<THREE.Mesh>(null);
  const tampaTras = useRef<THREE.Mesh>(null);

  const placaRef = useRef<THREE.Mesh>(null);
  const bercoRef = useRef<THREE.Group>(null);
  const alcasRef = useRef<THREE.Group>(null);

  /**
   * Alvo da animação: valor comum de render, capturado por closure no useFrame.
   *
   * Não é um ref de propósito — mutar ref durante o render é efeito colateral
   * (o React Compiler acusa). Como o callback do useFrame é recriado a cada
   * render, ele sempre enxerga o alvo mais recente.
   */
  const { size: alvo, mmPorUnidade } = toSceneScale(
    { widthMm, heightMm, depthMm },
    assemblyHeightMm({
      widthMm,
      heightMm,
      depthMm,
      boxModel,
      thicknessMm,
      lidWidthMm,
      lidDepthMm,
      lidHeightMm,
      sheetParams,
      handles,
    }),
  );

  const aberturas = APERTURAS[boxModel] ?? APERTURAS.rsc;

  /**
   * Medidas da tampa vindas do motor de precificação compartilhado.
   *
   * Não recalculamos folga e altura aqui: são regra de negócio, definidas em
   * lidDimensions() e espelhadas no PHP. Duplicá-las no componente faria o
   * desenho divergir das medidas exibidas ao usuário.
   */
  const oval = isOval(boxModel, sheetParams);
  const profundidadeEfetiva = isCylindrical(boxModel) && !oval ? widthMm : depthMm;

  const tampaMm = resolveLidDimensions(
    boxModel,
    widthMm,
    heightMm,
    profundidadeEfetiva,
    thicknessMm ?? 0,
    {
      lid_width_mm: lidWidthMm,
      lid_depth_mm: lidDepthMm,
      lid_height_mm: lidHeightMm,
      sheet_params: sheetParams,
    },
  );
  const temTampa = tampaMm !== null;

  // As medidas da placa são as que o preço usou. Uma redução que o motor recusa
  // não pode derrubar a cena: a placa só não aparece.
  const medidasDaPlaca = usesSheetPieces(boxModel)
    ? plateMeasures(widthMm, profundidadeEfetiva, sheetParams)
    : null;
  const placa: PlacaNaCena | null =
    medidasDaPlaca && medidasDaPlaca.length > 0 && medidasDaPlaca.width > 0
      ? {
          larguraMm: medidasDaPlaca.length,
          profundidadeMm: medidasDaPlaca.width,
          corHex: plateColorHex ?? cores.base,
        }
      : null;

  // Espessura real do material convertida para a escala da cena, com piso
  // visual para que materiais finos ainda apareçam como parede.
  const espessura = Math.max((thicknessMm ?? 0) * mmPorUnidade, MIN_WALL_UNITS);

  /**
   * Por que interpolar em vez de aplicar as dimensões direto:
   * o usuário digita "300" em três teclas, o que produziria os estados
   * 3 → 30 → 300 e uma caixa que salta na tela. O lerp transforma isso em um
   * crescimento contínuo e legível.
   */
  const atual = useRef(new THREE.Vector3(0.001, 0.001, 0.001));
  const redimensionando = useRef(false);

  // Mesmo motivo de useAberturaSuave: medida nova não muda prop three nenhuma,
  // então o primeiro quadro do redimensionamento precisa ser pedido aqui.
  const invalidate = useThree((s) => s.invalidate);
  useEffect(() => {
    invalidate();
  }, [alvo.x, alvo.y, alvo.z, placa?.larguraMm, placa?.profundidadeMm, invalidate]);

  useFrame((state, delta) => {
    if (!grupo.current) return;

    // Fator dependente do delta => a suavidade não muda com o FPS da máquina.
    const alpha =
      1 - Math.exp(-LERP_SPEED * deltaDeQuadro(delta, redimensionando.current));
    atual.current.lerp(alvo, alpha);

    // Mesma lógica de useAberturaSuave: sem isto o redimensionamento para no
    // primeiro quadro em frameloop="demand".
    redimensionando.current = atual.current.distanceTo(alvo) > 0.0005;
    if (redimensionando.current) state.invalidate();

    const w = atual.current.x;
    const h = atual.current.y;
    const d = atual.current.z;

    // A parede nunca pode ser mais grossa que metade da caixa, senão as faces
    // opostas se atravessam e a peça vira um bloco sólido invertido.
    const t = Math.min(espessura, w / 2.5, h / 2.5, d / 2.5);

    // Largura interna das paredes frente/trás: descontam as laterais para que
    // os painéis encostem sem sobrepor (sobreposição causa z-fighting).
    const larguraInterna = Math.max(w - 2 * t, 0.001);

    const set = (
      ref: React.RefObject<THREE.Mesh | null>,
      sx: number,
      sy: number,
      sz: number,
      px: number,
      py: number,
      pz: number,
    ) => {
      if (!ref.current) return;
      ref.current.scale.set(sx, sy, sz);
      ref.current.position.set(px, py, pz);
    };

    // Fundo e tampa: chapas horizontais nas extremidades da altura.
    set(fundo, w, t, d, 0, t / 2, 0);
    set(tampa, w, t, d, 0, h - t / 2, 0);

    // Laterais: altura cheia, recuadas meia espessura para dentro.
    set(esquerda, t, h, d, -(w - t) / 2, h / 2, 0);
    set(direita, t, h, d, (w - t) / 2, h / 2, 0);

    // Frente e trás: encaixam ENTRE as laterais.
    set(frente, larguraInterna, h, t, 0, h / 2, (d - t) / 2);
    set(tras, larguraInterna, h, t, 0, h / 2, -(d - t) / 2);

    // O berço é montado no tamanho final e acompanha a caixa enquanto ela cresce.
    bercoRef.current?.scale.set(w / alvo.x, h / alvo.y, d / alvo.z);
    alcasRef.current?.scale.set(w / alvo.x, h / alvo.y, d / alvo.z);

    // Placa de elevação: deitada no fundo (ver PlacaMesh, a das outras famílias).
    if (placa) {
      const fatorDaPlaca = alvo.x / Math.max(widthMm, 1);

      set(
        placaRef,
        ladoDaPlaca(placa.larguraMm, fatorDaPlaca, w - 2 * t, t),
        t,
        ladoDaPlaca(placa.profundidadeMm, fatorDaPlaca, d - 2 * t, t),
        0,
        1.5 * t,
        0,
      );
    }

    // ── Tampa telescópica ────────────────────────────────────────────────
    if (!temTampa || !tampaMm) return;

    // Converte as medidas em mm para a escala da cena usando o MESMO fator da
    // base — assim a folga de encaixe aparece na proporção correta.
    const fator = alvo.x / Math.max(widthMm, 1);
    const tw = tampaMm.widthMm * fator;
    const td = tampaMm.depthMm * fator;
    const th = tampaMm.heightMm * fator;

    /*
     * Posição vertical da tampa, entre fechada e aberta.
     *
     * Fechada, a saia telescópica CAPA a parte de cima da base e o tampo pousa
     * no bordo — daí descer uma altura de tampa. Zerar só o vão a deixaria
     * flutuando acima da caixa com a saia para fora, que não é uma tampa
     * fechada. O piso em zero cobre a tampa mais alta que a própria base.
     */
    const baseFechada = Math.max(h - th, 0);
    const baseAberta = h + h * LID_GAP_RATIO;
    const base = baseFechada + (baseAberta - baseFechada) * aberturaSuave.current;

    const twInterna = Math.max(tw - 2 * t, 0.001);

    // Topo da tampa.
    set(tampaTopo, tw, t, td, 0, base + th - t / 2, 0);

    // Saias descendo por baixo do topo: na mesma altura as duas faces piscariam.
    const saia = Math.max(th - t, 0.001);
    set(tampaEsq, t, saia, td, -(tw - t) / 2, base + saia / 2, 0);
    set(tampaDir, t, saia, td, (tw - t) / 2, base + saia / 2, 0);
    set(tampaFrente, twInterna, saia, t, 0, base + saia / 2, (td - t) / 2);
    set(tampaTras, twInterna, saia, t, 0, base + saia / 2, -(td - t) / 2);
  });

  // Caixa de envio: uma chapa só, de uma cor só.
  const material = <Superficie hex={cores.base} />;
  const tipoDeColarinho = sheetParams?.collar_type ?? "board";

  /*
   * Modelos cilíndricos são desenhados por revolução, não por painéis planos.
   * O desvio fica aqui e não em outro componente da árvore para que o
   * chamador (BoxViewer) não precise saber que existem duas famílias de
   * geometria — ele só pede "desenhe a embalagem".
   */
  if (isCollar(boxModel) && isCylindrical(boxModel)) {
    return (
      <ColarinhoRedondoMesh
        geometria={geometriaDoColarinho({
          widthMm,
          heightMm,
          depthMm,
          boxModel,
          thicknessMm,
          lidWidthMm,
          lidDepthMm,
          lidHeightMm,
          collarHeightMm,
          neckHeightMm,
        })}
        diametroMenorMm={oval ? depthMm : null}
        placa={placa}
        berco={cradle}
        semTampa={openView}
        heightMm={heightMm}
        abertura={abertura}
        cores={cores}
        acetato={tipoDeColarinho === "acetate"}
        showEdges={showEdges}
      />
    );
  }

  if (isCollar(boxModel)) {
    return (
      <ColarinhoMesh
        geometria={geometriaDoColarinho({
          widthMm,
          heightMm,
          depthMm,
          boxModel,
          thicknessMm,
          lidWidthMm,
          lidDepthMm,
          lidHeightMm,
          collarHeightMm,
          neckHeightMm,
        })}
        placa={placa}
        berco={cradle}
        semTampa={openView}
        heightMm={heightMm}
        abertura={abertura}
        cores={cores}
        tipo={tipoDeColarinho}
        showEdges={showEdges}
      />
    );
  }

  if (temGaveta(boxModel)) {
    return (
      <GavetaMesh
        widthMm={widthMm}
        heightMm={heightMm}
        depthMm={depthMm}
        espessuraMm={thicknessMm ?? 0}
        abertura={abertura}
        cores={cores}
        showEdges={showEdges}
        fundoFechado={boxModel !== "sleeve"}
        placa={placa}
        berco={cradle}
        semTampa={openView}
      />
    );
  }

  if (isBook(boxModel)) {
    return (
      <LivroMesh
        boxModel={boxModel}
        sheetParams={sheetParams}
        placa={placa}
        berco={cradle}
        widthMm={widthMm}
        heightMm={heightMm}
        depthMm={depthMm}
        espessuraMm={thicknessMm ?? 0}
        abertura={abertura}
        cores={cores}
        showEdges={showEdges}
      />
    );
  }

  /*
   * A caixa de envio tem componente próprio: era desenhada como painéis
   * planos, uma caixa aberta em cima SEM aba nenhuma, o que a deixava
   * indistinguível da bandeja logo acima dela no seletor.
   */
  if (boxModel === "rsc") {
    return (
      <CaixaEnvioMesh
        widthMm={widthMm}
        heightMm={heightMm}
        depthMm={depthMm}
        espessuraMm={thicknessMm ?? 0}
        abertura={abertura}
        material={material}
        showEdges={showEdges}
        berco={cradle}
      />
    );
  }

  if (isCylindrical(boxModel)) {
    return (
      <TuboMesh
        diametroMm={widthMm}
        diametroMenorMm={profundidadeEfetiva}
        alturaMm={heightMm}
        espessuraMm={thicknessMm ?? 0}
        tampaMm={tampaMm}
        placa={placa}
        berco={cradle}
        semTampa={openView}
        abertura={abertura}
        cores={cores}
        showEdges={showEdges}
      />
    );
  }

  // A mesma parede do useFrame, no tamanho final.
  const parede = Math.min(espessura, alvo.x / 2.5, alvo.y / 2.5, alvo.z / 2.5);
  const daPlaca = placa ? parede : 0;

  return (
    <group ref={grupo}>
      {/* Fundo: presente em tudo, menos na luva (tubo aberto nas duas pontas). */}
      {!aberturas.fundo && <Painel refObj={fundo} fora={cores.base} dentro={cores.baseInside} face="cima" showEdges={showEdges} />}

      {/* Tampa: ausente na bandeja e no RSC — é a "caixa sem tampa". */}
      {!aberturas.topo && !openView && <Painel refObj={tampa} fora={cores.base} dentro={cores.baseInside} face="baixo" showEdges={showEdges} />}

      <Painel refObj={esquerda} fora={cores.base} dentro={cores.baseInside} face="direita" showEdges={showEdges} />
      <Painel refObj={direita} fora={cores.base} dentro={cores.baseInside} face="esquerda" showEdges={showEdges} />
      <Painel refObj={frente} fora={cores.base} dentro={cores.baseInside} face="tras" showEdges={showEdges} />
      <Painel refObj={tras} fora={cores.base} dentro={cores.baseInside} face="frente" showEdges={showEdges} />

      {placa && (
        <Painel
          refObj={placaRef}
          fora={placa.corHex}
          dentro={placa.corHex}
          face="cima"
          showEdges={showEdges}
        />
      )}

      {cradle && (
        <group ref={bercoRef}>
          <BercoMesh
            berco={cradle}
            fator={mmPorUnidade}
            vaoW={alvo.x - 2 * parede}
            vaoD={alvo.z - 2 * parede}
            alto={alvo.y - 2.1 * parede - daPlaca}
            piso={parede + daPlaca}
            t={parede}
            showEdges={showEdges}
          />
        </group>
      )}

      {handles && (
        <group ref={alcasRef}>
          <AlcasMesh alcas={handles} w={alvo.x} h={alvo.y} d={alvo.z} t={parede} />
        </group>
      )}

      {/* Tampa telescópica, flutuando acima da base (vista explodida). */}
      {temTampa && !openView && (
        <>
          <Painel refObj={tampaTopo} fora={cores.lid} topo={cores.lidTop} dentro={cores.lidInside} face="baixo" showEdges={showEdges} />
          <Painel refObj={tampaEsq} fora={cores.lid} dentro={cores.lidInside} face="direita" showEdges={showEdges} />
          <Painel refObj={tampaDir} fora={cores.lid} dentro={cores.lidInside} face="esquerda" showEdges={showEdges} />
          <Painel refObj={tampaFrente} fora={cores.lid} dentro={cores.lidInside} face="tras" showEdges={showEdges} />
          <Painel refObj={tampaTras} fora={cores.lid} dentro={cores.lidInside} face="frente" showEdges={showEdges} />
        </>
      )}
    </group>
  );
}
