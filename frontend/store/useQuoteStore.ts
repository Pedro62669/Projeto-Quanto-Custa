import { create } from "zustand";
import { subscribeWithSelector } from "zustand/middleware";
import { api, ApiError } from "@/lib/api";
import {
  calculatePricing,
  ENGINE_VERSION,
  isFree,
  acceptsHardware,
  isRigid,
  isCollar,
  isCylindrical,
  usesSheetPieces,
} from "@/lib/pricing/engine";
import { pieceMaterialId } from "@/lib/box-scene";
import { SHEET_PIECE_KEYS } from "@/lib/pricing/lift-off-lid";
import { arrangeNiches, cradleBase } from "@/lib/cradle-layout";
import { cradleMaterialSlots, hasCradlePieces } from "@/lib/pricing/cradle-pieces";
import { isOval } from "@/lib/pricing/round-box";
import { switchDefaults, type SheetDefaults } from "@/lib/pricing/sheet-defaults";
import type {
  BoxModel,
  ComponentInput,
  ComponentRole,
  CostSettings,
  CradleLayout,
  CustomPartInput,
  ExtraCost,
  Material,
  PieceCost,
  PricingBreakdown,
  QuoteSpecification,
  SheetParams,
} from "@/lib/pricing/types";

/**
 * Estado da calculadora.
 *
 * Por que Zustand e não useState: três consumidores distintos precisam do mesmo
 * estado (formulário, painel financeiro e Canvas 3D). Com useState o estado
 * subiria para a página e cada tecla digitada re-renderizaria a árvore inteira
 * — incluindo o Canvas. Com Zustand, cada componente assina só a fatia que usa,
 * e o BoxViewer só re-renderiza quando uma DIMENSÃO muda, não quando o nome do
 * cliente muda.
 */

const DEFAULT_SPEC: QuoteSpecification = {
  material_id: null,
  box_model: "rsc",
  // Proporção rasa e quase quadrada: é a medida de e-commerce mais comum e a
  // que faz a caixa aparecer inteira no preview em qualquer modelo. Uma
  // caixa alta e estreita como primeira impressão do 3D dava a peça de perfil.
  width_mm: 300,
  height_mm: 80,
  depth_mm: 250,
  quantity: 100,
  waste_percent: 10,
  production_minutes_per_unit: 2.5,
  profit_margin_percent: 30,
  pricing_mode: "markup",

  // Tampa em modo automático: acompanha as dimensões da base.
  lid_width_mm: null,
  lid_depth_mm: null,
  lid_height_mm: null,
  collar_height_mm: null,
  neck_height_mm: null,
  sheet_params: null,
};

/* ── Peças do modelo livre ────────────────────────────────────────────────── */

/** Medida inicial de uma peça nova, em mm. Um quadrado que cabe em qualquer folha. */
const MEDIDA_INICIAL_MM = 200;

/** Teto do backend (SimulateQuoteRequest). Repetido aqui para avisar ANTES do 422. */
export const MAX_PECAS = 60;
const MAX_MEDIDA_MM = 3000;
const MAX_QUANTIDADE = 500;

/**
 * Materiais que podem virar uma peça medida em milímetros.
 *
 * Ferragem e bloco ficam de fora porque não têm custo por m² — o backend
 * RECUSA convertê-los, e oferecê-los aqui seria montar um formulário cujo envio
 * falha. Dentro dos que sobram, a estrutura puxa papelão e o revestimento puxa
 * o resto (papel, tecido).
 *
 * O recuo para a lista inteira é deliberado: uma empresa que forra com papelão
 * fino, ou que ainda não cadastrou papel, continua conseguindo trabalhar. A
 * separação por tipo é uma sugestão de qual material costuma fazer aquele papel,
 * não uma regra sobre o que é possível.
 */
/**
 * Os materiais que podem cumprir cada papel da LISTA.
 *
 * Diferente de `materiaisParaPeca`, que serve ao modelo livre e só aceita
 * material medido em área: aqui ferragem é contada por peça e berço de espuma é
 * comprado em bloco. Oferecer um papelão como ímã produziria uma exceção do
 * próprio Material no servidor — melhor não oferecer.
 *
 * O berço aceita as duas grandezas porque as duas construções existem: espuma é
 * volume, nicho de cartonagem é área. Quem decide é `cradle_type`.
 */
export function materiaisParaPapel(
  materials: Material[],
  role: ComponentInput["role"],
): Material[] {
  if (role === "hardware") {
    return materials.filter((m) => m.cost_per_piece !== null);
  }

  if (role === "cradle") {
    return materials.filter((m) => m.cost_per_m3 !== null || m.cost_per_m2 !== null);
  }

  return materiaisParaPeca(materials, "wrap");
}

export function materiaisParaPeca(
  materials: Material[],
  role: ComponentRole,
): Material[] {
  const comArea = materials.filter((m) => m.is_area_based && m.cost_per_m2 !== null);

  const doPapel = comArea.filter((m) =>
    role === "wrap" ? m.type !== "cardboard" : m.type === "cardboard",
  );

  return doPapel.length > 0 ? doPapel : comArea;
}

/**
 * Identidade da peça no React.
 *
 * `crypto.randomUUID` só existe em contexto seguro; num servidor de
 * desenvolvimento aberto na rede local (http://192.168.x.x) ele é `undefined` e
 * derrubaria a tela ao adicionar a primeira peça.
 */
export function novoId(): string {
  return typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
    ? crypto.randomUUID()
    : `peca-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

/**
 * Inteiro dentro da faixa que a API aceita.
 *
 * Zero passa de propósito — é o campo vazio no meio da digitação, e é
 * `specEstaCompleta()` que segura a requisição até ele virar número.
 */
function limita(valor: number, maximo: number): number {
  if (!Number.isFinite(valor)) return 0;

  return Math.min(Math.max(Math.round(valor), 0), maximo);
}

/** Monta uma peça já resolvida contra o material. Null se não há material elegível. */
function novaPeca(
  materials: Material[],
  role: ComponentRole,
  ordem: number,
): CustomPartInput | null {
  const material = materiaisParaPeca(materials, role)[0];

  if (!material || material.cost_per_m2 === null) return null;

  return {
    id: novoId(),
    name: role === "wrap" ? `Revestimento ${ordem}` : `Peça ${ordem}`,
    material_id: material.id,
    role,

    // Custo e perda descem do MATERIAL, como no servidor. O usuário mede a
    // peça; quanto custa o metro quadrado dela não é decisão do formulário.
    cost_per_m2: material.cost_per_m2,
    waste_percent: material.default_waste_percent,

    width_mm: MEDIDA_INICIAL_MM,
    length_mm: MEDIDA_INICIAL_MM,
    quantity: 1,
  };
}

/**
 * A especificação está completa o bastante para valer uma ida ao servidor?
 *
 * O campo vazio é um estado legítimo enquanto se digita — apagar "200" para
 * escrever "250" passa por zero. Mandar esse zero à API renderia um 422 e um
 * alerta vermelho no meio da digitação, sobre um erro que o usuário está a uma
 * tecla de consertar.
 */
function specEstaCompleta(spec: QuoteSpecification): boolean {
  if ((spec.extra_lines ?? []).some((l) => l.quantity < 0.01)) return false;
  if (!isFree(spec.box_model)) return true;

  const parts = spec.custom_parts ?? [];

  return (
    parts.length > 0 &&
    parts.every(
      (p) =>
        p.width_mm >= 1 && p.length_mm >= 1 && p.quantity >= 1 && p.name.trim() !== "",
    )
  );
}

/**
 * Preview local, ou null quando o motor recusa a especificação.
 *
 * O motor LANÇA no modelo livre sem peça e no material sem área — e lançar é o
 * comportamento certo, o mesmo do PHP. Aqui a exceção vira ausência de preview:
 * a tela fica sem número em vez de mostrar um que não descreve nada.
 */
/**
 * Traduz a lista de materiais para o que o MOTOR consome.
 *
 * As duas formas existem porque servem a públicos diferentes. `components` é o
 * que a API aceita e o que o orçamento grava: identidade (`material_id`) e
 * papel. O motor não sabe o que é um material — ele quer números já resolvidos:
 * R$/m² do revestimento, R$/peça de cada ferragem, R$/m³ do berço.
 *
 * A tradução acontece AQUI e numa direção só, de identidade para custo, que é a
 * mesma direção do servidor (`QuoteController::resolveComponents`). Guardar as
 * duas formas no estado criaria duas verdades: mexer numa e esquecer a outra
 * daria um preview que não bate com o preço gravado.
 *
 * Componente cujo material sumiu do cadastro é IGNORADO, não zerado — zero é um
 * custo, e um custo de zero precifica o ímã como se fosse de graça.
 */
function paraOMotor(
  components: ComponentInput[],
  materiais: Material[],
  spec: QuoteSpecification,
): Pick<
  QuoteSpecification,
  "wrap_cost_per_m2" | "collar_wrap_cost_per_m2" | "hardware" | "cradle" | "piece_costs" | "extra_costs"
> {
  const acha = (id: number) => materiais.find((m) => m.id === id);

  const wrap = components.find((c) => c.role === "wrap");
  const collarWrap = components.find((c) => c.role === "collar_wrap");
  const cradle = components.find((c) => c.role === "cradle");
  const cradleMaterial = cradle ? acha(cradle.material_id) : undefined;

  return {
    extra_costs: custoDasDigitadas(spec, acha),

    piece_costs: custoDasPecas(spec, acha),

    wrap_cost_per_m2: wrap ? (acha(wrap.material_id)?.cost_per_m2 ?? null) : null,

    // Sem material próprio, null: o motor reveste o colarinho com o papel da
    // caixa, como o servidor.
    collar_wrap_cost_per_m2: collarWrap
      ? (acha(collarWrap.material_id)?.cost_per_m2 ?? null)
      : null,

    hardware: components.flatMap((c) => {
      if (c.role !== "hardware") return [];

      const custo = acha(c.material_id)?.cost_per_piece;
      if (custo == null) return [];

      return [{ cost_per_piece: custo, quantity: c.quantity ?? 1 }];
    }),

    /*
     * O berço só existe com TIPO. Sem ele o servidor também devolve null (ver
     * `resolveCradle`), e inventar um padrão aqui faria o preview cobrar um
     * berço que a gravação não cobraria.
     */
    cradle:
      cradle && cradleMaterial && spec.cradle_type
        ? {
            type: spec.cradle_type,

            // Volume ou área conforme o tipo, como no servidor: espuma é bloco,
            // cartonagem é chapa.
            cost_per_unit:
              (spec.cradle_type === "foam"
                ? cradleMaterial.cost_per_m3
                : cradleMaterial.cost_per_m2) ?? 0,

            rows: spec.cradle_rows ?? 1,
            columns: spec.cradle_columns ?? 1,
            height_ratio: spec.cradle_height_ratio ?? 1,

            // A espessura da tira sai do MATERIAL, não do formulário: quem
            // define a largura da ranhura é o papelão escolhido.
            strip_thickness_mm: cradleMaterial.thickness_mm ?? 0,

            layout: spec.cradle_layout ?? null,
            piece_costs: hasCradlePieces(spec.cradle_type, spec.cradle_layout)
              ? custoDoBerco(
                  spec.cradle_layout,
                  cradleMaterial,
                  // Caixa dobrada não tem revestimento, ainda que sobre um na lista.
                  wrap && isRigid(spec.box_model) ? acha(wrap.material_id) : undefined,
                  acha,
                )
              : {},
          }
        : null,
  };
}

/**
 * O material de cada linha digitada.
 *
 * ⚠️ Espelha QuoteController::resolveExtraMaterials(): o item comprado por peça
 * que tem medida no cadastro é a própria folha.
 */
function custoDasDigitadas(
  spec: QuoteSpecification,
  acha: (id: number) => Material | undefined,
): Record<string, ExtraCost | null> {
  return Object.fromEntries(
    (spec.extra_lines ?? []).map((l) => {
      const m = l.material_id === null ? undefined : acha(l.material_id);
      const porPeca = m?.cost_per_piece ?? null;

      if (!m || (m.cost_per_m2 === null && porPeca === null)) return [l.id, null];

      const folha = custoDaFolha(m, m.cost_per_m2 ?? 0);

      return [
        l.id,
        {
          ...folha,
          cost_per_m2: m.cost_per_m2,
          cost_per_piece: porPeca,
          sheet_cost: porPeca !== null && m.sheet_width_mm && m.sheet_length_mm ? porPeca : folha.sheet_cost,
        },
      ];
    }),
  );
}

/** O que serve a uma linha digitada: tudo, menos o que se compra em bloco. */
export function materiaisParaDigitada(materials: Material[]): Material[] {
  return materials.filter((m) => m.cost_per_m2 !== null || m.cost_per_piece !== null);
}

function custoDaFolha(material: Material, porM2: number): PieceCost {
  return {
    cost_per_m2: porM2,
    sheet_cost: material.cost_per_sheet ?? null,
    sheet_width_mm: material.sheet_width_mm ?? null,
    sheet_length_mm: material.sheet_length_mm ?? null,
    allow_rotation: (material.grain_direction ?? "none") === "none",
  };
}

/**
 * O material de cada peça do berço desenhado.
 *
 * ⚠️ Espelha QuoteController::resolveCradleMaterials(): sem escolha própria, o
 * papelão usa o material do berço e o forro usa o revestimento da caixa.
 */
function custoDoBerco(
  layout: CradleLayout,
  berco: Material,
  forro: Material | undefined,
  acha: (id: number) => Material | undefined,
): Record<string, PieceCost | null> {
  return Object.fromEntries(
    Object.entries(cradleMaterialSlots(layout)).map(([chave, vaga]) => {
      const material =
        vaga.id === undefined ? (vaga.board ? berco : forro) : vaga.id === null ? undefined : acha(vaga.id);

      return [
        chave,
        material && material.cost_per_m2 !== null
          ? custoDaFolha(material, material.cost_per_m2)
          : null,
      ];
    }),
  );
}

/**
 * O material de cada peça, nos modelos cobrados por folha.
 *
 * ⚠️ Espelha QuoteController::resolveSheetMaterials(): sem escolha própria, o
 * papelão usa o da caixa, os revestimentos usam o papel dela, e os do colarinho
 * o forro dele, quando há. Null = sem material, e a peça não é cobrada.
 */
function custoDasPecas(
  spec: QuoteSpecification,
  acha: (id: number) => Material | undefined,
): QuoteSpecification["piece_costs"] {
  if (!usesSheetPieces(spec.box_model)) return undefined;

  const saida: NonNullable<QuoteSpecification["piece_costs"]> = {};

  for (const chave of SHEET_PIECE_KEYS) {
    const id = pieceMaterialId(spec, chave);
    const material = id === null ? undefined : acha(id);

    if (id === null) {
      saida[chave] = null;
    } else if (material && material.cost_per_m2 !== null) {
      saida[chave] = custoDaFolha(material, material.cost_per_m2);
    }
  }

  return saida;
}

function calculaPreview(
  spec: QuoteSpecification,
  material: Material | undefined,
  settings: CostSettings | null,
): PricingBreakdown | null {
  if (!material || !settings) return null;

  try {
    return calculatePricing({ spec, material, settings });
  } catch {
    return null;
  }
}

interface QuoteState {
  // ── Dados de referência (carregados uma vez) ────────────────────────────
  materials: Material[];
  settings: CostSettings | null;
  currency: string;

  /**
   * Os modelos de caixa, vindos do servidor.
   *
   * O formulário mantinha a própria lista escrita à mão, e ela tinha OITO dos
   * catorze do enum — a família rígida inteira (tampa solta, livro e as três
   * caixas ímã) simplesmente não aparecia no seletor. O motor as precificava, o
   * 3D as desenhava, a API as devolvia, e não havia como escolhê-las.
   *
   * Ler daqui resolve o buraco e a causa dele: o rótulo de cada modelo passa a
   * existir num lugar só, `BoxModel::label()`, em vez de numa cópia que
   * envelhece a cada modelo novo.
   */
  boxModels: Array<{ value: BoxModel; label: string }>;

  /** Os padrões de fabricação da empresa. Entram ao escolher o modelo. */
  sheetDefaults: SheetDefaults;

  isBootstrapping: boolean;

  /**
   * Modo demonstração: a empresa ainda não assinou.
   *
   * Congela a calculadora inteira. A especificação e o preço vêm de
   * `GET /quotes/demo` — uma caixa fixa, escolhida pelo servidor, precificada
   * pelo motor de verdade com os custos da própria empresa.
   *
   * Mora na store, e não só na tela, por causa do `syncWithServer`: ele dispara
   * em debounce a cada mudança de `spec` e chamaria `simulate`, que o servidor
   * recusa com 403 sem plano. O erro apareceria na tela como se a calculadora
   * estivesse quebrada, em vez de congelada.
   */
  demoMode: boolean;

  // ── Especificação editável ──────────────────────────────────────────────
  spec: QuoteSpecification;

  // ── Resultado ───────────────────────────────────────────────────────────
  /** Cálculo local: instantâneo, exibido enquanto o servidor não responde. */
  preview: PricingBreakdown | null;
  /** Cálculo do servidor: a autoridade. */
  confirmed: PricingBreakdown | null;
  isSyncing: boolean;
  error: string | null;
  /** True quando o motor local está desatualizado em relação ao da API. */
  isEngineStale: boolean;

  // ── Ações ───────────────────────────────────────────────────────────────
  bootstrap: () => Promise<void>;

  /**
   * Entra em modo demonstração e carrega a caixa de exemplo.
   *
   * Chamada pela página da calculadora quando a conta não tem plano. Idempotente
   * de propósito: a casca remonta a cada navegação e recarregar o exemplo a cada
   * volta seria uma requisição por clique sem nada de novo a dizer.
   */
  carregarDemonstracao: () => Promise<void>;

  updateSpec: (patch: Partial<QuoteSpecification>) => void;
  selectMaterial: (materialId: number) => void;
  syncWithServer: () => Promise<void>;
  reset: () => void;

  /** Reabre um orçamento gravado — duplicar e editar rascunho. */
  carregarDe: (gravado: Partial<QuoteSpecification>) => void;

  /**
   * Troca de modelo. Existe como ação própria porque mudar para o modelo livre
   * não é só gravar um valor: sem peça alguma o motor recusa a especificação, e
   * a tela abriria vazia e sem preço.
   */
  selectBoxModel: (model: BoxModel) => void;

  /** Depois de gravado no servidor. Sem `params`, o modelo fica sem padrão. */
  setSheetDefault: (model: BoxModel, params: SheetParams | undefined) => void;

  // ── Lista de materiais: revestimento, ferragem, berço ───────────────────
  addComponent: (
    role: ComponentInput["role"],
    /** O material e a quantidade já escolhidos: a alça e o rebite da cesta. */
    inicial?: { material_id: number; quantity: number },
  ) => void;
  removeComponent: (id: string) => void;
  updateComponent: (id: string, patch: Partial<ComponentInput>) => void;

  // ── Peças do modelo livre ───────────────────────────────────────────────
  /**
   * Acrescenta uma peça e devolve o ID dela.
   *
   * O retorno existe para a tela poder ABRIR o cartão recém-criado: os cartões
   * são recolhíveis, e uma peça nova que nascesse fechada obrigaria a pessoa a
   * clicar para preencher o que ela acabou de pedir. Null quando não há
   * material elegível e nenhuma peça foi criada.
   */
  addCustomPart: (role?: ComponentRole) => string | null;
  removeCustomPart: (id: string) => void;
  updateCustomPart: (id: string, patch: Partial<CustomPartInput>) => void;
}

/** Requisição em voo, para abortar quando uma nova a substitui. */
let inFlight: AbortController | null = null;

export const useQuoteStore = create<QuoteState>()(
  subscribeWithSelector((set, get) => ({
    materials: [],
    settings: null,
    currency: "BRL",
    boxModels: [],
    sheetDefaults: {},
    isBootstrapping: true,
    demoMode: false,

    spec: DEFAULT_SPEC,

    preview: null,
    confirmed: null,
    isSyncing: false,
    error: null,
    isEngineStale: false,

    /**
     * Carrega materiais e parâmetros em paralelo e já calcula um preview
     * inicial, para que a tela nunca apareça vazia.
     */
    async bootstrap() {
      // Uma nova tentativa não pode herdar o erro da anterior: com ele na tela,
      // o botão "tentar de novo" pareceria não ter feito nada.
      set({ isBootstrapping: true, error: null });

      try {
        const [materials, parameters] = await Promise.all([
          api.pricing.materials(),
          api.pricing.parameters(),
        ]);

        /*
         * O primeiro material que SERVE DE ESTRUTURA, não o primeiro da lista.
         *
         * A API ordena por nome, e a estrutura é cortada em milímetros: um ímã
         * chamado "Ima de neodímio" vinha antes de "Papelão" e virava a
         * matéria-prima padrão. O motor recusa converter peça em área, então a
         * calculadora abria com 422 e sem preço — bastava a empresa cadastrar
         * uma ferragem com nome no começo do alfabeto.
         */
        const firstMaterial = materiaisParaPeca(materials, "structure")[0] ?? null;

        // O backend não expõe os custos fixos ao usuário comum; o preview local
        // usa a fatia pública (impostos/margem) e zera o resto até a primeira
        // resposta do servidor preencher os números reais.
        const settings: CostSettings = {
          energy_tariff_per_kwh: 0,
          machine_hour_rate: 0,
          machine_power_kw: 0,
          labor_hour_rate: 0,
          overhead_percent: 0,
          tax_percent: parameters.tax_percent,
          default_profit_margin_percent: parameters.default_profit_margin_percent,
          currency: parameters.currency,
        };

        /*
         * Os padrões só se aplicam na PRIMEIRA carga.
         *
         * Com navegação no sistema, esta função roda a cada volta para a
         * calculadora — e sobrescrever a especificação aqui apagaria a escolha
         * do usuário toda vez que ele fosse conferir um material e voltasse.
         * O material continua sendo relido do servidor; o que se preserva é a
         * decisão de quem está trabalhando.
         */
        const primeiraCarga = get().spec.material_id === null;

        set({
          materials,
          settings,
          currency: parameters.currency,

          // A ordem vem do enum: dobradas primeiro, rígidas depois, e o modelo
          // livre por último — que é a ordem em que se procura um formato.
          boxModels: parameters.box_models.map((m) => ({
            value: m.value as BoxModel,
            label: m.label,
          })),

          sheetDefaults: parameters.sheet_defaults,

          isBootstrapping: false,
          spec: primeiraCarga
            ? {
                ...get().spec,
                material_id: firstMaterial?.id ?? null,
                waste_percent: firstMaterial?.default_waste_percent ?? 10,
                profit_margin_percent: parameters.default_profit_margin_percent,
              }
            : get().spec,
        });

        get().updateSpec({}); // dispara o primeiro preview
        void get().syncWithServer();
      } catch (error) {
        set({
          isBootstrapping: false,
          error: error instanceof Error ? error.message : "Falha ao carregar os parâmetros.",
        });
      }
    },

    /**
     * Aplica a mudança e recalcula o preview LOCAL na hora (sem rede).
     *
     * A sincronização com o servidor não é disparada aqui: quem a agenda, em
     * debounce, é o hook useServerSync na página. Separar as duas coisas
     * mantém esta ação síncrona e trivial de testar.
     */
    updateSpec(patch) {
      /*
       * Em demonstração a especificação é imutável — é o que "valores
       * congelados" quer dizer.
       *
       * A tela já desabilita os controles, e esta linha existe porque desabilitar
       * é decisão de APRESENTAÇÃO: um componente novo que esqueça o `disabled`
       * passaria a mexer no exemplo, e o preço mostrado deixaria de descrever a
       * caixa mostrada. Aqui a garantia é do dado.
       */
      if (get().demoMode) return;

      const bruto = { ...get().spec, ...patch };
      const { materials, settings } = get();

      /*
       * Os campos do motor são DERIVADOS a cada mudança, e não guardados.
       *
       * Fazer isso aqui, no único ponto por onde toda alteração passa, é o que
       * garante que trocar um ímã na lista e ver o preço mudar sejam a mesma
       * ação. Recalcular só no componente que edita a lista deixaria o preview
       * correto ali e velho em qualquer outro caminho — reabrir um orçamento,
       * por exemplo.
       */
      const material = materials.find((m) => m.id === bruto.material_id);

      // Em automático, os recortes do berço se rearrumam a cada mudança — da
      // lista deles ou do tamanho da caixa.
      const desenho = bruto.cradle_layout;

      const spec = {
        ...bruto,
        ...(desenho?.auto && {
          cradle_layout: {
            ...desenho,
            niches: arrangeNiches(desenho, cradleBase(bruto, material?.thickness_mm ?? 0)),
          },
        }),
        ...paraOMotor(bruto.components ?? [], materials, bruto),
      };

      set({ spec, preview: calculaPreview(spec, material, settings) });
    },

    /**
     * Trocar de material arrasta consigo o desperdício padrão daquele material
     * — a menos que o usuário já tenha ajustado o valor manualmente, caso em
     * que sobrescrever seria desfazer uma decisão dele.
     */
    selectMaterial(materialId) {
      const { materials, spec } = get();
      const next = materials.find((m) => m.id === materialId);
      const previous = materials.find((m) => m.id === spec.material_id);

      const wasUntouched = !previous || spec.waste_percent === previous.default_waste_percent;

      get().updateSpec({
        material_id: materialId,
        ...(wasUntouched && next ? { waste_percent: next.default_waste_percent } : {}),
      });
    },

    /**
     * Troca o modelo, semeando a primeira peça quando ele é o livre.
     *
     * A peça nasce junto porque o modelo livre sem peça não é um estado de
     * trabalho: é a única especificação que o motor recusa nas duas pontas. Uma
     * peça pronta para editar diz o que a tela espera do usuário melhor que
     * qualquer texto de ajuda.
     *
     * Ao voltar para um modelo com geometria, as peças PERMANECEM guardadas: a
     * API as ignora fora do modelo livre, e quem experimentou e voltou não perde
     * o que digitou.
     */
    selectBoxModel(model) {
      const { materials, spec, sheetDefaults } = get();

      const precisaSemear = isFree(model) && (spec.custom_parts ?? []).length === 0;
      const primeira = precisaSemear ? novaPeca(materials, "structure", 1) : null;

      /*
       * A lista de materiais é filtrada pelo modelo NOVO.
       *
       * Sem isto, montar uma caixa ímã com quatro ímãs e depois trocar para
       * caixa americana deixaria a ferragem no orçamento: o botão some da tela,
       * a linha continua sendo cobrada, e o usuário não tem por onde removê-la.
       * O custo fica preso num preço que parece certo.
       *
       * As mesmas regras dos botões, e do mesmo lugar — revestimento é de
       * cartonagem rígida, ferragem é da família ímã, da dobrável e da cesta. Berço fica: espuma serve
       * tanto para acomodar joia quanto para proteger peça frágil no envio.
       */
      const compativeis = (spec.components ?? []).filter((c) => {
        if (c.role === "wrap") return isRigid(model);
        if (c.role === "collar_wrap") return isCollar(model);
        if (c.role === "hardware") return acceptsHardware(model);

        return true;
      });

      get().updateSpec({
        box_model: model,
        components: compativeis,
        sheet_params: switchDefaults(
          spec.sheet_params,
          sheetDefaults[spec.box_model],
          sheetDefaults[model],
        ),
        // Um diâmetro só: a profundidade do modelo anterior sairia no PDF.
        ...(isCylindrical(model) && !isOval(model, spec.sheet_params)
          ? { depth_mm: spec.width_mm }
          : {}),
        ...(primeira ? { custom_parts: [primeira] } : {}),
      });
    },

    setSheetDefault(model, params) {
      // `undefined` é o modelo sem padrão, como a chave ausente.
      set({ sheetDefaults: { ...get().sheetDefaults, [model]: params } });
    },

    /**
     * Acrescenta um material à lista.
     *
     * Revestimento e berço são ÚNICOS: a peça tem uma pele e um berço, e o
     * servidor já trata o segundo revestimento como troca de seleção, não como
     * duas camadas. Substituir aqui é o que faz a tela concordar com isso —
     * duas linhas de revestimento mostrariam dois custos onde só um seria
     * cobrado.
     */
    addComponent(role, inicial) {
      const { materials, spec } = get();
      const atuais = spec.components ?? [];

      const material = materiaisParaPapel(materials, role)[0];

      // Sem material compatível não há linha possível. O formulário explica o
      // que falta; o botão não inventa uma linha inválida.
      if (!material) return;

      const nova: ComponentInput = {
        id: novoId(),
        material_id: material.id,
        role,
        quantity: role === "hardware" ? 1 : null,
        ...inicial,
      };

      const semOsUnicos =
        role === "hardware" ? atuais : atuais.filter((c) => c.role !== role);

      get().updateSpec({ components: [...semOsUnicos, nova] });
    },

    removeComponent(id) {
      const atuais = get().spec.components ?? [];

      get().updateSpec({ components: atuais.filter((c) => c.id !== id) });
    },

    updateComponent(id, patch) {
      const atuais = get().spec.components ?? [];

      get().updateSpec({
        components: atuais.map((c) => (c.id === id ? { ...c, ...patch } : c)),
      });
    },

    addCustomPart(role = "structure") {
      const { materials, spec } = get();
      const parts = spec.custom_parts ?? [];

      if (parts.length >= MAX_PECAS) return null;

      const peca = novaPeca(materials, role, parts.length + 1);

      // Sem material medido em área não há peça possível. O formulário mostra o
      // que fazer; o botão simplesmente não inventa uma linha inválida.
      if (!peca) return null;

      get().updateSpec({ custom_parts: [...parts, peca] });

      return peca.id;
    },

    /**
     * Remove a peça, exceto a última.
     *
     * A lista vazia derrubaria o preview e faria a API responder 422 — e o botão
     * que produz esse estado é um botão que só serve para quebrar a tela. Trocar
     * de modelo é o caminho para sair do modelo livre.
     */
    removeCustomPart(id) {
      const parts = get().spec.custom_parts ?? [];

      if (parts.length <= 1) return;

      get().updateSpec({ custom_parts: parts.filter((p) => p.id !== id) });
    },

    /**
     * Aplica a alteração e RE-RESOLVE o material quando ele muda.
     *
     * Custo e perda não são campos do formulário: eles descem do material, aqui
     * como no servidor. Deixá-los para trás faria a peça continuar sendo
     * precificada pelo material anterior — divergindo do que a API devolveria,
     * que é exatamente a classe de erro que o preview local existe para evitar.
     */
    updateCustomPart(id, patch) {
      const { materials, spec } = get();

      const parts = (spec.custom_parts ?? []).map((part) => {
        if (part.id !== id) return part;

        const proxima: CustomPartInput = {
          ...part,
          ...patch,

          // Limites do backend aplicados na origem: o número inválido nunca
          // chega a existir no estado, então não há como ele viajar.
          ...(patch.width_mm !== undefined
            ? { width_mm: limita(patch.width_mm, MAX_MEDIDA_MM) }
            : {}),
          ...(patch.length_mm !== undefined
            ? { length_mm: limita(patch.length_mm, MAX_MEDIDA_MM) }
            : {}),
          ...(patch.quantity !== undefined
            ? { quantity: limita(patch.quantity, MAX_QUANTIDADE) }
            : {}),
        };

        /*
         * Mudar o PAPEL pode invalidar o material: papelão não costuma forrar.
         * Quando o material atual não serve ao papel novo, a peça migra para o
         * primeiro que serve, em vez de ficar num par incoerente.
         */
        const elegiveis = materiaisParaPeca(materials, proxima.role);

        const material =
          materials.find((m) => m.id === proxima.material_id) ?? undefined;

        const destino =
          patch.role !== undefined && !elegiveis.some((m) => m.id === proxima.material_id)
            ? elegiveis[0]
            : patch.material_id !== undefined
              ? material
              : undefined;

        if (destino && destino.cost_per_m2 !== null) {
          proxima.material_id = destino.id;
          proxima.cost_per_m2 = destino.cost_per_m2;
          proxima.waste_percent = destino.default_waste_percent;
        }

        return proxima;
      });

      get().updateSpec({ custom_parts: parts });
    },

    /**
     * Carrega a caixa de exemplo e congela a calculadora.
     *
     * Roda DEPOIS do bootstrap: a prévia precisa dos materiais carregados para
     * pintar a caixa com a cor e a espessura certas.
     *
     * `set` direto na spec, e não `updateSpec`: a mescla derivaria campos do que
     * já estava na tela, e o exemplo tem que ser exatamente o que o servidor
     * mandou — é ele que corresponde ao preço.
     */
    async carregarDemonstracao() {
      if (get().demoMode && get().confirmed !== null) return;

      set({ demoMode: true, isSyncing: true, error: null });

      try {
        const { specification, resultado } = await api.pricing.demo();

        set({
          spec: { ...DEFAULT_SPEC, ...specification },
          confirmed: resultado,
          preview: null,
          currency: resultado.currency,
          isSyncing: false,
        });
      } catch (error) {
        set({
          isSyncing: false,
          error:
            error instanceof Error
              ? error.message
              : "Não foi possível carregar a demonstração.",
        });
      }
    },

    /**
     * Confirma o cálculo no servidor. É a fonte de verdade exibida como
     * resultado final; o preview local serve apenas de ponte visual.
     */
    async syncWithServer() {
      const { spec, demoMode } = get();

      /*
       * Em demonstração o preço já está na tela e é fixo. Sem esta saída, o
       * debounce chamaria `simulate` — que o servidor recusa com 403 sem plano —
       * e a calculadora congelada pareceria quebrada.
       */
      if (demoMode) return;

      if (!spec.material_id) return;

      /*
       * Especificação incompleta não vai à rede.
       *
       * `confirmed` é zerado junto: ele descreve uma especificação que não é
       * mais esta, e mantê-lo na tela mostraria como "confirmado" um preço de
       * medidas que o usuário já mudou.
       */
      if (!specEstaCompleta(spec)) {
        inFlight?.abort();
        set({ confirmed: null, isSyncing: false });

        return;
      }

      // Cancela a chamada anterior: sem isso, uma resposta lenta pode chegar
      // após uma mais nova e reescrever a tela com valores obsoletos.
      inFlight?.abort();
      inFlight = new AbortController();

      set({ isSyncing: true, error: null });

      try {
        const result = await api.pricing.simulate(spec, inFlight.signal);

        set({
          confirmed: result,
          currency: result.currency,
          isSyncing: false,
          // Deploy parcial (frontend antigo + backend novo) faria os dois
          // motores divergirem em silêncio. Melhor avisar.
          isEngineStale: result.engine_version !== ENGINE_VERSION,
        });
      } catch (error) {
        if (error instanceof DOMException && error.name === "AbortError") return;

        /*
         * 403 por falta de assinatura não é falha: é a resposta certa.
         *
         * A tela mostrava esse caso como erro vermelho ao lado da demonstração
         * funcionando — o produto se apresentando quebrado no primeiro acesso.
         * A página já evita a chamada quando sabe que não há plano, mas o
         * `bootstrap` também sincroniza, e ele roda ANTES de `/api/me`
         * responder. Aqui o servidor diz o que a tela ainda não sabia, e a
         * calculadora entra em demonstração em vez de acusar defeito.
         */
        if (error instanceof ApiError && error.code === "assinatura_necessaria") {
          void get().carregarDemonstracao();

          return;
        }

        set({
          isSyncing: false,
          error: error instanceof Error ? error.message : "Não foi possível validar o cálculo.",
        });
      }
    },

    reset() {
      inFlight?.abort();
      set({ spec: DEFAULT_SPEC, preview: null, confirmed: null, error: null });
      get().updateSpec({});
    },

    /**
     * Reabre um orçamento gravado na calculadora — duplicar e editar rascunho.
     *
     * Parte de DEFAULT_SPEC e não do que está na tela: reabrir um orçamento
     * deve dar a caixa daquele orçamento, e herdar campos da simulação anterior
     * produziria uma terceira caixa que não é nem uma nem outra.
     *
     * A lista de materiais volta junto — `updateSpec` no fim deriva os campos
     * do motor a partir dela, do mesmo jeito que faria se a pessoa tivesse
     * digitado. Não há caminho de reabertura separado do caminho de edição.
     */
    carregarDe(gravado) {
      inFlight?.abort();

      /*
       * `set` e não `updateSpec`, como em `reset()`.
       *
       * `updateSpec` MESCLA com o que está na tela, e a mescla não apaga chave
       * ausente: duplicar um RSC logo depois de mexer no modelo livre carregaria
       * as peças antigas junto, e o preço sairia com material que a caixa nova
       * não tem.
       */
      set({
        spec: { ...DEFAULT_SPEC, ...gravado },
        preview: null,
        confirmed: null,
        error: null,
      });

      // Recalcula o preview local para a tela não abrir sem preço.
      get().updateSpec({});
    },
  })),
);

/* ── Seletores ─────────────────────────────────────────────────────────────
   Exportados individualmente para que cada componente assine apenas a fatia
   que consome. É o que impede o Canvas 3D de re-renderizar quando um campo
   financeiro muda. */

/**
 * Fatia consumida pelo Canvas 3D.
 *
 * Inclui o modelo da caixa porque ele define quais faces são abertas na
 * renderização — trocar de "bandeja" para "saco" precisa repintar a malha.
 */
export const selectDimensions = (s: QuoteState) => ({
  widthMm: s.spec.width_mm,
  heightMm: s.spec.height_mm,
  depthMm: s.spec.depth_mm,
  boxModel: s.spec.box_model,

  // As medidas da tampa também redesenham a malha.
  lidWidthMm: s.spec.lid_width_mm,
  lidDepthMm: s.spec.lid_depth_mm,
  lidHeightMm: s.spec.lid_height_mm,

  // Idem para as alturas da família do colarinho.
  collarHeightMm: s.spec.collar_height_mm ?? null,
  neckHeightMm: s.spec.neck_height_mm ?? null,
  sheetParams: s.spec.sheet_params ?? null,
});

export const selectActiveMaterial = (s: QuoteState) =>
  s.materials.find((m) => m.id === s.spec.material_id) ?? null;

/** As peças do modelo livre. Sempre um array, para o consumidor não checar null. */
/**
 * O vazio, uma vez só.
 *
 * Um `?? []` dentro de seletor devolve um array NOVO a cada chamada, e o
 * `useShallow` compara por identidade: o componente nunca vê dois resultados
 * iguais e re-renderiza para sempre. É literalmente o erro que o React reporta
 * como "getSnapshot should be cached" seguido de "Maximum update depth
 * exceeded", e foi assim que a lista de materiais derrubou a calculadora na
 * primeira vez que subiu.
 *
 * `selectCustomParts` tinha a mesma armadilha e escapava por sorte: o modelo
 * livre semeia uma peça ao ser escolhido, então a chave nunca ficava ausente.
 */
const SEM_ITENS: never[] = [];

export const selectCustomParts = (s: QuoteState): CustomPartInput[] =>
  s.spec.custom_parts ?? SEM_ITENS;

export const selectComponents = (s: QuoteState): ComponentInput[] =>
  s.spec.components ?? SEM_ITENS;

export const selectIsFreeModel = (s: QuoteState) => isFree(s.spec.box_model);

/** A calculadora está congelada por falta de assinatura? */
export const selectDemoMode = (s: QuoteState) => s.demoMode;

/**
 * O carregamento inicial falhou.
 *
 * Distinguido do erro de sincronização pela ausência de `settings`: sem os
 * parâmetros não existe calculadora, e a tela precisa oferecer uma nova
 * tentativa em vez de um formulário vazio. Um erro de simulação, esse, deixa a
 * tela utilizável e aparece no painel financeiro.
 */
export const selectBootstrapFailed = (s: QuoteState) =>
  !s.isBootstrapping && s.settings === null && s.error !== null;

/** O servidor manda; o preview local cobre a janela até ele responder. */
export const selectResult = (s: QuoteState) => s.confirmed ?? s.preview;
