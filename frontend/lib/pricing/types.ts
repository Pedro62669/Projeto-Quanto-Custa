/**
 * Contrato compartilhado entre o motor local (preview) e a API.
 *
 * Os nomes em snake_case são intencionais: são exatamente os campos que o
 * Laravel devolve. Manter o mesmo vocabulário nas duas pontas elimina uma
 * camada de tradução — e a classe de bug que vem junto com ela.
 */

export type BoxModel =
  | "rsc"
  | "tray"
  | "sleeve"
  | "pouch"
  | "tube"
  | "drawer"
  | "rigid_telescopic"
  | "rigid_collar"
  | "rigid_neck"
  | "rigid_round_collar"
  | "rigid_round_neck"
  | "rigid_book"
  | "rigid_book_flap"
  | "rigid_magnet"
  | "rigid_magnet_side"
  | "rigid_magnet_wrap"
  | "rigid_foldable"
  | "rigid_basket"
  /**
   * Modelo livre: sem geometria. O usuário mede as peças e o motor soma.
   *
   * É o único valor da união que não tem planificação — a UI mostra o editor de
   * peças no lugar da cena 3D. Ver `custom_parts` em QuoteSpecification.
   */
  | "free";
export type PricingMode = "markup" | "margin";

/** "un" = peça: ferragem contada, não medida (ímã, fecho, rebite). */
export type MaterialUnit = "m2" | "kg" | "un";

/** O papel de um material dentro da peça. ⚠️ Espelha o enum ComponentRole. */
export type ComponentRole = "structure" | "wrap" | "collar_wrap" | "hardware" | "cradle";

/** Um recorte do berço: o produto, a folga e onde ele fica. */
export interface CradleNiche {
  id: string;
  name: string;
  shape: "rect" | "circle";
  /** Medidas do PRODUTO. No círculo as duas são o diâmetro. */
  width_mm: number;
  depth_mm: number;
  /** Folga total somada a cada medida: o recorte é o produto mais ela. */
  clearance_mm: number;
  /** Centro do recorte, contado do centro da base. Y cresce para a frente da caixa. */
  x_mm: number;
  y_mm: number;
  /** Material próprio da caixinha e do forro. Ausente = o padrão; null = sem a peça. */
  board_material_id?: number | null;
  lining_material_id?: number | null;
}

/** O desenho do berço. */
export interface CradleLayout {
  /** Medidas da base; null = o vão da caixa. */
  width_mm: number | null;
  depth_mm: number | null;
  /** Mínimos até a borda e entre dois recortes. */
  margin_mm: number;
  spacing_mm: number;
  /** Espaçamento do corte e vinco (a aba, no de papel) e virada do forro; ausentes = 15. */
  cut_margin_mm?: number | null;
  lining_margin_mm?: number | null;
  /** Como nos nichos, para a base. */
  base_board_material_id?: number | null;
  base_lining_material_id?: number | null;
  /** Os recortes se arrumam sozinhos; arrastar um desliga. */
  auto: boolean;
  niches: CradleNiche[];
}

/** Construções de berço interno. ⚠️ Espelha o enum CradleType. */
export type CradleType =
  | "foam"
  | "board_niche"
  | "paper_niche"
  | "paper_fold"
  | "divider_grid";

/**
 * O berço escolhido para a peça.
 *
 * `cost_per_unit` é R$/m² ou R$/m³ conforme o tipo — já normalizado pela API,
 * como todo valor que chega ao motor local. A grade só é lida em
 * `divider_grid`; nos outros tipos ela existe com 1×1 e não consome nada.
 */
export interface CradleSpec {
  type: CradleType;
  cost_per_unit: number;
  rows: number;
  columns: number;
  /** Altura do berço em fração da altura interna. 1 = até a boca da caixa. */
  height_ratio: number;
  strip_thickness_mm: number;
  /** O desenho e o material de cada peça, por `material_key`. */
  layout?: CradleLayout | null;
  piece_costs?: Record<string, PieceCost | null>;
}

/**
 * Uma linha de ferragem na lista de materiais.
 *
 * Chega com o custo JÁ resolvido pela API — o motor local não consulta preço
 * de material, ele consome o número que o backend normalizou. Duas
 * implementações da mesma normalização seriam a divergência que a suíte de
 * paridade existe para impedir.
 */
export interface HardwareLine {
  cost_per_piece: number;
  quantity: number;
}

/**
 * Uma linha da lista de materiais, do jeito que a API a recebe.
 *
 * `quantity` só faz sentido em ferragem — revestimento é área, e "quantos
 * revestimentos" é uma pergunta sem resposta; berço é um só, com a grade
 * descrita pelos `cradle_*`. Null nos dois casos, como a coluna do banco.
 *
 * Estrutura não entra: ela já é o `material_id` do orçamento.
 */
export interface ComponentInput {
  /** Identidade só do cliente, para o React. Descartada pela API. */
  id: string;
  material_id: number;
  role: Exclude<ComponentRole, "structure">;
  quantity: number | null;
}

export interface Material {
  id: number;
  name: string;
  type: string;
  type_label: string;

  /**
   * Custo já normalizado para R$/m² pelo backend.
   *
   * Null quando o material NÃO se mede por área: ímã é contado, espuma é
   * comprada em bloco. Zero seria pior que null — zero é um custo, e um custo
   * de zero precifica a caixa como se o material fosse de graça.
   */
  cost_per_m2: number | null;

  /**
   * As outras duas grandezas, normalizadas pelo backend como o m² acima.
   *
   * Ímã custa por peça; espuma, por metro cúbico. Cada um é null fora da sua
   * unidade — null quer dizer "esta grandeza não se aplica", enquanto zero
   * diria "é de graça".
   */
  cost_per_piece: number | null;
  cost_per_m3: number | null;

  /** Valor da folha inteira; null sem a medida dela no cadastro. */
  cost_per_sheet?: number | null;
  sheet_width_mm?: number | null;
  sheet_length_mm?: number | null;
  /** Sentido da fibra: decide se a peça pode girar na folha. */
  grain_direction?: string | null;

  /** Falso em ferragem e em bloco. Filtra quem pode virar peça medida em mm. */
  is_area_based: boolean;

  default_waste_percent: number;
  thickness_mm: number | null;
  color_hex: string;
  texture_url: string | null;
  is_active: boolean;
}

/** Custos fixos vigentes — vêm de GET /api/pricing/parameters. */
export interface CostSettings {
  energy_tariff_per_kwh: number;
  machine_hour_rate: number;
  machine_power_kw: number;
  labor_hour_rate: number;
  overhead_percent: number;
  tax_percent: number;
  default_profit_margin_percent: number;
  currency: string;

  /**
   * Modo hora-empresa: o minuto calculado a partir das despesas fixas reais
   * substitui `labor_hour_rate` e zera `overhead_percent`.
   *
   * `company_minute_cost` vem PRONTO do backend porque depende de somar
   * `fixed_costs` e `equipment` — dados que o motor local não tem e nem
   * deveria ter. O preview usa o mesmo número que a API usou.
   *
   * Opcionais para não quebrar consumidor que ainda não os envia; ausentes,
   * o motor segue no regime de estimativa.
   */
  use_company_hour?: boolean;
  company_minute_cost?: number | null;
}

/* ────────────────────────────────────────────────────────────────────────────
 * Hora-empresa — Fase 2
 * ──────────────────────────────────────────────────────────────────────────── */

/** Os três cenários fixos. ⚠️ Espelha o enum EfficiencyScenario do PHP. */
export type EfficiencyPercent = 100 | 85 | 75;

/** Uma despesa fixa mensal, como o CRUD a devolve. */
export interface FixedCostItem {
  id: number;
  name: string;
  monthly_amount: number;
  is_active: boolean;
}

/** Uma máquina do parque, como o CRUD a devolve. */
export interface EquipmentItem {
  id: number;
  name: string;
  purchase_value: number;
  useful_life_months: number;
  monthly_depreciation: number;
  annual_depreciation: number;
}

/** Os parâmetros operacionais que o usuário controla na tela de custos. */
export interface CompanyHourParams {
  hours_per_day: number;
  days_per_month: number;
  efficiency_percent: EfficiencyPercent;
  include_depreciation: boolean;
  monthly_production_volume: number;
}

/** Um cenário de eficiência resolvido. */
export interface EfficiencyScenarioResult {
  efficiency_percent: EfficiencyPercent;
  label: string;
  description: string;
  productive_hours: number;
  hour_cost: number;
  minute_cost: number;
}

/** Saída do cálculo da hora-empresa — idêntica ao array do PHP. */
export interface CompanyHourBreakdown {
  parameters: CompanyHourParams;
  cost_base: {
    fixed_costs: number;
    depreciation: number;
    total: number;
  };
  monthly_hours: number;
  /** Quanto a depreciação do parque pesa em cada peça produzida. */
  depreciation_per_unit: number;
  active_scenario: EfficiencyScenarioResult;
  /** Sempre os três, do otimista ao conservador. */
  comparison: EfficiencyScenarioResult[];
}

/** Tudo que o usuário controla na tela da calculadora. */
export interface QuoteSpecification {
  material_id: number | null;
  box_model: BoxModel;
  width_mm: number;
  height_mm: number;
  depth_mm: number;
  quantity: number;
  waste_percent: number;
  production_minutes_per_unit: number;
  profit_margin_percent: number;
  pricing_mode: PricingMode;

  /**
   * Medidas da tampa informadas pelo usuário, em mm.
   *
   * null significa "automático": a medida acompanha a base. Cada eixo é
   * independente, então dá para fixar só a altura da tampa.
   */
  lid_width_mm: number | null;
  lid_depth_mm: number | null;
  lid_height_mm: number | null;

  /**
   * Altura total do colarinho (mm), na caixa com colarinho. Null = automático:
   * até o teto da tampa.
   */
  collar_height_mm?: number | null;

  /** Altura do pescoço à mostra (mm), na caixa com pescoço. Null = sugerida. */
  neck_height_mm?: number | null;

  /** Corte, revestimento, margens e material por peça. Só nos modelos por folha. */
  sheet_params?: SheetParams | null;

  /**
   * O material de cada peça em números, derivado de `sheet_params.materials`.
   * Ausente = o padrão; null = peça que a pessoa tirou.
   */
  piece_costs?: Partial<Record<SheetPieceKey, PieceCost | null>>;

  /**
   * Lista de materiais — cartonagem rígida.
   *
   * `wrap_cost_per_m2` é o papel de revestimento, já normalizado para R$/m²
   * pelo backend (materiais cotados em kg passam pela gramatura lá). Null nos
   * modelos dobrados, onde o material é um só.
   */
  wrap_cost_per_m2?: number | null;

  /**
   * Revestimento do colarinho, em R$/m² — só na caixa com colarinho. Null é o
   * colarinho revestido com o papel da caixa, e não "de graça".
   */
  collar_wrap_cost_per_m2?: number | null;

  /** Ímãs, fechos, fitas. Ausente ou vazio = sem ferragem. */
  hardware?: HardwareLine[];

  /** Berço de acomodação. Ausente ou null = caixa vazia. */
  cradle?: CradleSpec | null;

  /**
   * A lista de materiais como a API a aceita — identidade, não custo.
   *
   * Convive com os três campos acima porque eles têm públicos diferentes: o
   * motor quer números resolvidos (R$/m², R$/peça), a API quer `material_id` e
   * papel, e é ela que grava. A tradução é de mão única, de identidade para
   * custo, e mora em `paraOMotor()` na store — mesma direção do servidor.
   *
   * O motor IGNORA este campo. Mandá-lo junto é o que faz `api.quotes.create`
   * receber a lista sem um segundo objeto viajando ao lado.
   */
  components?: ComponentInput[];

  /*
   * Parâmetros de construção do berço, como o usuário os informa.
   *
   * Separados de `cradle` acima pelo mesmo motivo que no banco: descrevem a
   * CONSTRUÇÃO e não o material. A mesma espuma serve a berços de alturas
   * diferentes, e a grade 3×4 não é propriedade do papelão.
   */
  cradle_type?: CradleType | null;
  cradle_rows?: number | null;
  cradle_columns?: number | null;
  cradle_height_ratio?: number | null;
  cradle_layout?: CradleLayout | null;

  /**
   * Peças medidas à mão — só no modelo livre.
   *
   * Ignoradas nos demais modelos, e de propósito: um RSC que chegasse com peças
   * somaria a planificação calculada MAIS os retângulos digitados, cobrando o
   * material duas vezes. O erro sairia plausível, que é o pior tipo.
   */
  custom_parts?: CustomPartInput[];

  /** Mensagem, embalagens e outros campos, em qualquer modelo. */
  extra_lines?: ExtraLine[] | null;

  /** O material de cada linha digitada em números, derivado na store; null = sem material. */
  extra_costs?: Record<string, ExtraCost | null>;
}

/**
 * Uma peça retangular do modelo livre. ⚠️ Espelha PricingInput::$customParts.
 *
 * Chega normalizada do backend: `cost_per_m2` e `waste_percent` já resolvidos a
 * partir do material da peça. O front NÃO recalcula nenhum dos dois — fazê-lo
 * seria reimplementar a conversão por gramatura, que é exatamente o que a suíte
 * de paridade existe para impedir.
 */
export interface CustomPartLine {
  /** "structure" (papelão) ou "wrap" (revestimento). */
  role: ComponentRole;
  cost_per_m2: number;
  /** Vem do material da peça, não do orçamento: cada insumo perde o seu. */
  waste_percent: number;
  width_mm: number;
  length_mm: number;
  /** Peças iguais POR CAIXA, não pelo lote. */
  quantity: number;
}

/**
 * A mesma peça, do lado de cá: o que o formulário edita e o que viaja à API.
 *
 * Estende a linha do motor em vez de substituí-la porque as duas têm públicos
 * diferentes. O motor consome números — custo e perda — e não sabe o que é um
 * material; a API consome `material_id` e RESOLVE o custo de novo no servidor,
 * ignorando o que vier daqui. É por isso que enviar os dois campos calculados
 * não abre brecha: o preço gravado nunca sai do navegador.
 *
 * Os números resolvidos localmente saem de GET /materials, já normalizados pelo
 * backend. O front não reimplementa a conversão por gramatura nem o custo do
 * lote — ele lê o resultado.
 */
export interface CustomPartInput extends CustomPartLine {
  /**
   * Identidade só do cliente (crypto.randomUUID()), descartada pela API.
   *
   * Existe para o React: sem chave estável, remover a peça #2 de uma lista de
   * quatro faria o cursor pular para outra linha no meio da digitação.
   */
  id: string;
  name: string;
  material_id: number;
}

/** Saída do cálculo — idêntica ao PricingResult do PHP. */
export interface PricingBreakdown {
  area_m2_per_unit: number;
  area_m2_total: number;
  blank_width_mm: number;
  blank_height_mm: number;

  /** Área do revestimento por peça (m²); 0 fora da cartonagem rígida. */
  wrap_area_m2_per_unit: number;

  /**
   * Área do revestimento do colarinho por peça (m²); 0 fora da caixa com
   * colarinho. O custo dela já está em `wrap_cost`.
   */
  collar_wrap_area_m2_per_unit: number;

  /** Área do berço por peça (m²); 0 em espuma, que é volumétrica. */
  cradle_area_m2_per_unit: number;

  /** Volume do berço por peça (m³); só espuma/EVA. */
  cradle_volume_m3_per_unit: number;

  /** Medidas físicas da tampa; null nos modelos sem peça separada. */
  lid_width_mm: number | null;
  lid_depth_mm: number | null;
  lid_height_mm: number | null;

  /** Estrutura: papelão cinza na rígida, a chapa única nas dobradas. */
  material_cost: number;

  /** Papel de revestimento; 0 fora da cartonagem rígida. */
  wrap_cost: number;

  /** Ímãs, fechos, fitas — cobrados por peça; 0 quando não há. */
  hardware_cost: number;

  /** Material do berço de acomodação; 0 quando não há. */
  cradle_cost: number;

  /** Minutos que o berço acrescenta — já somados na mão de obra. */
  cradle_minutes: number;

  labor_cost: number;
  machine_cost: number;
  energy_cost: number;
  overhead_cost: number;
  unit_cost: number;

  unit_price: number;
  total_cost: number;
  total_price: number;
  profit_amount: number;
  tax_amount: number;
  effective_margin_percent: number;

  /**
   * Quanto do PREÇO é insumo (%): material, revestimento, ferragem e berço.
   *
   * Sobre o preço e não sobre o custo — sobre o custo as duas frações sempre
   * somariam 100% e não diriam nada. Assim elas respondem "estou vendendo
   * papelão ou vendendo trabalho?".
   */
  material_share_percent: number;

  /** Quanto do preço é mão de obra (%). */
  labor_share_percent: number;

  /** A ficha peça a peça; vazia fora dos modelos cobrados por folha. */
  sheet_lines?: SheetPieceLine[];

  /** O berço peça a peça, quando os recortes foram desenhados. */
  cradle_lines?: CradlePieceLine[];

  /** Mensagem, embalagens e outros campos; 0 quando não há. */
  extra_cost: number;

  /** Cada linha digitada, com o que rendeu e o que falta. */
  extra_lines?: ExtraLineResult[];
}

/* ── Peças cobradas por folha ─────────────────────────────────────────────── */

/** ⚠️ Espelha as KEYS de LiftOffLidPieces, CollarBoxPieces, MagnetBoxPieces e RoundBoxPieces. */
export type SheetPieceKey =
  | "base_board"
  | "base_lining"
  | "base_side"
  | "base_side_1"
  | "base_side_2"
  | "base_side_3"
  | "base_bottom"
  | "base_single"
  | "lid_board"
  | "lid_lining"
  | "lid_side"
  | "lid_side_1"
  | "lid_side_2"
  | "lid_side_3"
  | "lid_top"
  | "lid_single"
  | "collar_board"
  | "collar_long_board"
  | "collar_short_board"
  | "collar_lining"
  | "collar_side"
  | "collar_single"
  | "collar_strip"
  | "collar_acetate"
  | "cover_closure_board"
  | "cover_top_board"
  | "cover_spine_board"
  | "cover_bottom_board"
  | "cover_front_board"
  | "cover_wrap"
  | "cover_guard"
  | "fold_side_board"
  | "fold_flap_board"
  | "fold_side_wrap"
  | "fold_side_paper"
  | "fold_tape"
  | "base_disc_board"
  | "base_disc_lining"
  | "base_wall_board"
  | "base_wall_lining"
  | "base_wall_wrap"
  | "base_disc_wrap"
  | "lid_disc_board"
  | "lid_disc_lining"
  | "lid_wall_board"
  | "lid_wall_lining"
  | "lid_wall_wrap"
  | "lid_disc_wrap"
  | "plate_board"
  | "plate_wrap";

/** Uma parte da tira lateral: quantas vezes entra cada medida (0 a 2). */
export interface SidePart {
  /** K1, o comprimento do documento: a "Largura" do formulário. */
  length: number;
  /** K2, a largura do documento: a "Profundidade" do formulário. */
  width: number;
  /** K14, a virada. */
  margin: number;
}

/** ⚠️ Espelha os DEFAULTS de LiftOffLidPieces, CollarBoxPieces, MagnetBoxPieces e RoundBoxPieces. O que faltar usa o padrão. */
export interface SheetParams {
  /** 1 = cruz (padrão); 2 = laterais em tira. */
  base_cut?: 1 | 2 | 3;
  lid_cut?: 1 | 2 | 3;
  /** 1 = soma a espessura do papelão nos desenhos da ficha técnica (padrão). Não muda o preço. */
  thickness_compensation?: 0 | 1;
  /** "split" = lateral e fundo (padrão); "single" = revestimento único. */
  base_wrap?: "split" | "single";
  lid_wrap?: "split" | "single";
  base_lining_margin_mm?: number;
  lid_lining_margin_mm?: number;
  base_wrap_margin_mm?: number;
  lid_wrap_margin_mm?: number;
  die_cut_margin_mm?: number;
  /** Quanto a tampa automática passa da base: tampa solta e redonda. */
  lid_extra_mm?: number;
  /** Colarinho: bandeja com fundo (padrão), só laterais ou acetato. */
  collar_type?: "board" | "sides" | "acetate";
  collar_cut?: 1 | 2;
  /** "single" = único (padrão); "split" = interno e externo. */
  collar_wrap?: "single" | "split";
  /** Quanto o colarinho é menor que a caixa. */
  collar_reduction_mm?: number;
  /** Medidas do colarinho; null = a caixa menos a redução. */
  collar_length_mm?: number | null;
  collar_width_mm?: number | null;
  collar_wrap_margin_mm?: number;
  /** Capa da caixa ímã: 3, 4 (padrão) ou 5 partes. */
  cover_parts?: 3 | 4 | 5;
  /** Fechos superior e inferior; null = 30 mm, ou a altura da caixa se menor. */
  cover_closure_mm?: number | null;
  cover_front_mm?: number | null;
  /** Lombada; null = a altura da caixa, que é também o máximo. */
  cover_spine_mm?: number | null;
  /** Quanto a capa passa da base: comprimento, tampa superior e inferior. */
  cover_extra_length_mm?: number;
  cover_extra_top_mm?: number;
  cover_extra_bottom_mm?: number;
  cover_wrap_margin_mm?: number;
  /** Coifa: o vão entre dois painéis da capa. */
  cover_gap_mm?: number;
  /** Quanto a guarda é menor que a capa. */
  cover_guard_reduction_mm?: number;
  /** Caixa livro: capa com tampa inferior (3 partes, padrão) ou sem (2). */
  book_parts?: 2 | 3;
  /** Caixa livro: quanto a tampa passa da base na largura. */
  book_extra_width_mm?: number;
  /** Gaveteiro: corte da caixa de fora (padrão 3) e quanto ela passa da gaveta. */
  shell_cut?: 1 | 2 | 3;
  shell_extra_length_mm?: number;
  shell_extra_width_mm?: number;
  shell_extra_height_mm?: number;
  /** Caixa redonda (padrão) ou oval: nesta a profundidade é o diâmetro menor. */
  round_shape?: "round" | "oval";
  /** Virada da lateral externa; count 2 = em dobro. */
  round_lid_fold_mm?: number;
  round_lid_fold_count?: 1 | 2;
  round_base_fold_mm?: number;
  round_base_fold_count?: 1 | 2;
  round_lid_disc_margin_mm?: number;
  round_base_disc_margin_mm?: number;
  round_disc_cut_margin_mm?: number;
  round_board_overlap_mm?: number;
  round_wrap_overlap_mm?: number;
  /** Espessura do colarinho de papelão da redonda. */
  round_collar_thickness_mm?: number;
  /** Dobrável: abas das laterais de papelão (padrão) ou de papel. */
  fold_side?: "board" | "paper";
  /** Fechos e aba da lateral; null = automático. Fecho inferior zero = não tem. */
  fold_closure_mm?: number | null;
  fold_front_mm?: number | null;
  fold_flap_mm?: number | null;
  fold_extra_top_mm?: number;
  fold_extra_bottom_mm?: number;
  fold_wrap_margin_mm?: number;
  fold_gap_mm?: number;
  fold_guard_reduction_mm?: number;
  fold_side_extra_mm?: number;
  fold_flap_gap_mm?: number;
  fold_side_wrap_margin_mm?: number;
  /** Placa de elevação: as duas medidas, ou quanto ela é menor que a caixa. */
  plate_length_mm?: number | null;
  plate_width_mm?: number | null;
  plate_reduction_mm?: number | null;
  plate_wrap_margin_mm?: number | null;
  /** A tira lateral em até 3 partes. Ausente ou vazia = tira inteira. */
  base_side_parts?: SidePart[] | null;
  lid_side_parts?: SidePart[] | null;
  /** Material por peça. Ausente = padrão; null = sem esta peça. */
  materials?: Partial<Record<SheetPieceKey, number | null>>;
}

export interface PieceCost {
  cost_per_m2: number;
  /** Null sem a medida da folha: a peça é cobrada por área mais perda. */
  sheet_cost: number | null;
  sheet_width_mm: number | null;
  sheet_length_mm: number | null;
  allow_rotation: boolean;
}

export interface SheetPiece {
  key: SheetPieceKey;
  group: "base" | "lid" | "collar" | "plate";
  role: "structure" | "lining" | "wrap";
  name: string;
  length_mm: number;
  width_mm: number;
  quantity: number;
}

/** Uma peça do berço. `material_key` é de quem é o material: a base ou o nicho. */
export interface CradlePiece extends Omit<SheetPiece, "key" | "group"> {
  key: string;
  group: "cradle";
  material_key: string;
}

/** O que o motor descobre de cada peça. */
export interface PieceStatus {
  /** Falso = sem material, e por isso não cobrada. */
  priced: boolean;
  /** Cobrada por área porque o material não tem medida de folha. */
  by_area: boolean;
  per_sheet: number | null;
  rotated: boolean;
  /** Falso = maior que a folha. */
  fits: boolean;
  sheets: number | null;
  cost_per_box: number;
}

export type SheetPieceLine = SheetPiece & PieceStatus;
export type CradlePieceLine = CradlePiece & PieceStatus;

/* ── Linhas digitadas ─────────────────────────────────────────────────────── */

/** ⚠️ Os três tipos espelham as constantes de ExtraLines.php. */
export type ExtraLineGroup =
  | "base" | "lid" | "collar" | "plate" | "message" | "other" | "packaging" | "cradle";
export type ExtraLineKind = "paper" | "print" | "lamination" | "other";
export type ExtraModelType =
  | "paper_base" | "board_cut_1" | "board_cut_2" | "lining_cut_1" | "lining_cut_2" | "outer_wrap";

/** Um modelo pronto de "Outros campos": a medida sai da conta dele. */
export interface ExtraModel {
  type: ExtraModelType;
  length_mm: number | null;
  width_mm: number | null;
  height_mm: number | null;
  /** Aba, espaçamento, virada ou arremate lateral, conforme o modelo. */
  margin_mm?: number | null;
  /** Só no revestimento externo. */
  top_mm?: number | null;
  bottom_mm?: number | null;
  times_length?: number | null;
  times_width?: number | null;
}

export interface ExtraLine {
  id: string;
  group: ExtraLineGroup;
  kind: ExtraLineKind;
  /** Só vale em "other"; nos demais a descrição é fixa. */
  name: string | null;
  material_id: number | null;
  length_mm: number | null;
  width_mm: number | null;
  /** Por caixa, e pode ser fração. */
  quantity: number;
  model?: ExtraModel | null;
}

export interface ExtraCost {
  cost_per_m2: number | null;
  cost_per_piece: number | null;
  sheet_cost: number | null;
  sheet_width_mm: number | null;
  sheet_length_mm: number | null;
  allow_rotation: boolean;
}

export interface ExtraLineResult extends PieceStatus {
  id: string;
  group: ExtraLineGroup;
  kind: ExtraLineKind;
  name: string;
  length_mm: number | null;
  width_mm: number | null;
  quantity: number;
  /** O que falta para a linha ser cobrada. */
  missing: "material" | "size" | null;
}
