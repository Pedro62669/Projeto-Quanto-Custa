<?php

declare(strict_types=1);

namespace App\Services\Pricing;

use App\Enums\BoxModel;
use App\Models\CostSetting;
use App\Models\Material;

/**
 * Entrada imutável do motor de precificação.
 *
 * Existe para que PricingEngine::calculate() receba UM argumento tipado em vez
 * de doze escalares posicionais — e para que qualquer campo novo (ex.: frete)
 * seja adicionado num único lugar, sem quebrar assinatura.
 */
final readonly class PricingInput
{
    public function __construct(
        public Material $material,
        public CostSetting $settings,
        public BoxModel $boxModel,
        public float $widthMm,
        public float $heightMm,
        public float $depthMm,
        public int $quantity,
        public float $wastePercent,
        public float $productionMinutesPerUnit,
        public float $profitMarginPercent,
        /** 'markup' => custo × (1+m) | 'margin' => custo ÷ (1−m) */
        public string $pricingMode = 'markup',

        /*
         * Medidas da tampa informadas pelo usuário, em mm.
         *
         * Null significa "usar a sugestão" — e cada eixo é independente, para
         * que dê para fixar só a altura da tampa e deixar largura e
         * profundidade acompanhando a base.
         */
        public ?float $lidWidthMm = null,
        public ?float $lidDepthMm = null,
        public ?float $lidHeightMm = null,

        /**
         * Custo do minuto da empresa, quando o modo hora-empresa está ligado.
         *
         * Chega pronto de fora porque o motor é PURO: calculá-lo aqui exigiria
         * ler `fixed_costs` e `equipment` do banco, e um motor que consulta
         * banco não pode ser testado em unidade nem espelhado em TypeScript.
         * Quem resolve é o controller — ver QuoteController::companyMinuteCost().
         *
         * Null = modo desligado; o motor usa `labor_hour_rate` e
         * `overhead_percent`, exatamente como sempre fez.
         */
        public ?float $companyMinuteCost = null,

        /**
         * Custo por m² do papel de revestimento — cartonagem rígida.
         *
         * Chega como NÚMERO e não como Material porque o motor tem gêmeo em
         * TypeScript, que recebe da API valores já normalizados. Passar o model
         * obrigaria o lado TS a reimplementar costPerSquareMeter() e a
         * conversão por gramatura — duas implementações da mesma regra, que é
         * exatamente o que a suíte de paridade existe para impedir.
         *
         * Null nos modelos dobrados, onde o material é um só.
         */
        public ?float $wrapCostPerM2 = null,

        /**
         * Custo por m² do revestimento do COLARINHO — só na caixa com colarinho.
         *
         * Null não é "de graça": é o colarinho revestido com o mesmo papel da
         * caixa, e o motor cai para `wrapCostPerM2`. É o caso comum — o
         * material próprio é para quando o forro é outro (veludo, camurça).
         */
        public ?float $collarWrapCostPerM2 = null,

        /** Altura total do colarinho (mm); null = até o teto da tampa. Só na caixa com colarinho. */
        public ?float $collarHeightMm = null,

        /** Altura do pescoço à mostra (mm); null = sugerida. Só na caixa com pescoço. */
        public ?float $neckHeightMm = null,

        /**
         * Ferragem da peça: ímãs, fechos, fitas. Cobrada por unidade.
         *
         * Lista e não campo único porque uma caixa ímã leva 4 ímãs E fita de
         * cetim, e o orçamento precisa mostrar as duas linhas separadas na
         * ficha técnica.
         *
         * @var list<array{cost_per_piece: float, quantity: float}>
         */
        public array $hardware = [],

        /**
         * Berço de acomodação, quando houver.
         *
         * Estrutura e não campos soltos porque o berço é uma escolha
         * COMPOSTA: o tipo decide a grandeza (área ou volume), e a grade só
         * existe num dos tipos. Cinco parâmetros soltos na assinatura fariam
         * quatro deles serem null na maior parte das chamadas.
         *
         * `cost_per_unit` é R$/m² ou R$/m³ conforme o tipo — já normalizado
         * pelo controller, como todo valor que chega ao motor.
         *
         * @var array{
         *     type: string,
         *     cost_per_unit: float,
         *     rows: int,
         *     columns: int,
         *     height_ratio: float,
         *     strip_thickness_mm: float,
         *     layout?: array<string, mixed>|null,
         *     piece_costs?: array<string, array<string, mixed>|null>
         * }|null
         */
        public ?array $cradle = null,

        /**
         * Peças medidas à mão — só no modelo livre.
         *
         * Chegam NORMALIZADAS, com `cost_per_m2` e `waste_percent` já
         * resolvidos pelo controller a partir do material de cada peça. É o
         * mesmo desenho de `wrapCostPerM2` e de `cradle.cost_per_unit`, e pela
         * mesma razão: o motor tem gêmeo em TypeScript, que recebe números da
         * API. Passar o model obrigaria o lado TS a reimplementar
         * costPerSquareMeter() e a conversão por gramatura.
         *
         * Cada peça carrega a PRÓPRIA perda, e não a do orçamento: papelão
         * cinza desperdiça 12% e tecido 15%, e um percentual único trataria os
         * dois igual. A perda é propriedade do insumo — quem a define é o
         * cadastro do material, como em todo o resto do sistema.
         *
         * `quantity` é POR CAIXA. Ver a migration.
         *
         * @var list<array{
         *     role: string,
         *     cost_per_m2: float,
         *     waste_percent: float,
         *     width_mm: float,
         *     length_mm: float,
         *     quantity: int
         * }>
         */
        public array $customParts = [],

        /**
         * Corte, revestimento e margens da ficha por peças. Ver
         * LiftOffLidPieces::DEFAULTS. Só nos modelos cobrados por folha.
         *
         * @var array<string, mixed>
         */
        public array $sheetParams = [],

        /**
         * O material de cada peça, por chave, já em números.
         *
         * Chave AUSENTE = o padrão (papelão da caixa ou o revestimento dela).
         * Chave com null = a pessoa tirou a peça, e ela não é cobrada.
         *
         * @var array<string, array{
         *     cost_per_m2: float, sheet_cost: float|null,
         *     sheet_width_mm: float|null, sheet_length_mm: float|null,
         *     allow_rotation: bool
         * }|null>
         */
        public array $pieceCosts = [],

        /**
         * As linhas digitadas da ficha, em qualquer modelo. Ver ExtraLines.
         *
         * @var list<array<string, mixed>>
         */
        public array $extraLines = [],

        /**
         * O material de cada linha digitada, pelo id dela, já em números. Null
         * ou ausente = sem material, e a linha não é cobrada.
         *
         * @var array<string, array{
         *     cost_per_m2: float|null, cost_per_piece: float|null, sheet_cost: float|null,
         *     sheet_width_mm: float|null, sheet_length_mm: float|null, allow_rotation: bool
         * }|null>
         */
        public array $extraCosts = [],
    ) {}

    /**
     * Constrói a entrada a partir do payload já validado da Request,
     * aplicando os defaults do material e das configurações vigentes.
     *
     * @param  array<string, mixed>  $data
     * @param  ?float  $companyMinuteCost  Custo do minuto da empresa, já
     *                                     calculado, ou null com o modo desligado.
     */
    public static function fromValidated(
        array $data,
        Material $material,
        CostSetting $settings,
        ?float $companyMinuteCost = null,
        ?float $wrapCostPerM2 = null,
        array $hardware = [],
        ?array $cradle = null,
        array $customParts = [],
        ?float $collarWrapCostPerM2 = null,
        array $pieceCosts = [],
        array $extraCosts = [],
    ): self {
        $boxModel = BoxModel::from($data['box_model'] ?? BoxModel::Rsc->value);

        return new self(
            material: $material,
            settings: $settings,
            boxModel: $boxModel,
            widthMm: (float) $data['width_mm'],
            heightMm: (float) $data['height_mm'],
            depthMm: (float) $data['depth_mm'],
            quantity: (int) ($data['quantity'] ?? 1),

            // Cada parâmetro opcional cai para o default da sua própria fonte:
            // desperdício vem do material, margem vem da configuração global.
            wastePercent: (float) ($data['waste_percent'] ?? $material->default_waste_percent),
            productionMinutesPerUnit: (float) (
                $data['production_minutes_per_unit'] ?? $boxModel->defaultProductionMinutes()
            ),
            profitMarginPercent: (float) (
                $data['profit_margin_percent'] ?? $settings->default_profit_margin_percent
            ),
            pricingMode: $data['pricing_mode'] ?? 'markup',

            // Ausente ou null => tampa automática.
            lidWidthMm: isset($data['lid_width_mm']) ? (float) $data['lid_width_mm'] : null,
            lidDepthMm: isset($data['lid_depth_mm']) ? (float) $data['lid_depth_mm'] : null,
            lidHeightMm: isset($data['lid_height_mm']) ? (float) $data['lid_height_mm'] : null,

            // Só vale com o modo ligado: assim ninguém liga a hora-empresa sem
            // querer por ter passado o número junto.
            companyMinuteCost: $settings->use_company_hour ? $companyMinuteCost : null,

            /*
             * O revestimento só vale onde a construção o comporta. Um RSC com
             * papel de revestimento selecionado cobraria uma operação que
             * ninguém vai executar — e o custo apareceria sem explicação na
             * ficha. A ferragem, ao contrário, passa em qualquer modelo: existe
             * caixa dobrada com fecho.
             */
            wrapCostPerM2: $boxModel->isRigid() ? $wrapCostPerM2 : null,

            // Mesma regra, mais estreita: só existe colarinho num modelo.
            collarWrapCostPerM2: $boxModel->isCollar() ? $collarWrapCostPerM2 : null,

            /*
             * Cada medida só vale no modelo que a usa. Uma altura de colarinho
             * esquecida no formulário não pode mudar a caixa com pescoço, em
             * que o colarinho sempre vai até o teto — nem nada fora da família.
             */
            collarHeightMm: $boxModel->isCollar() && ! $boxModel->isNeck() && isset($data['collar_height_mm'])
                ? (float) $data['collar_height_mm']
                : null,
            neckHeightMm: $boxModel->isNeck() && isset($data['neck_height_mm'])
                ? (float) $data['neck_height_mm']
                : null,
            hardware: $hardware,

            // O berço vale em qualquer modelo: caixa dobrada também acomoda.
            cradle: $cradle,

            /*
             * As peças só existem no modelo livre. Descartá-las nos demais é
             * deliberado: um RSC que chegasse com peças somaria a planificação
             * calculada MAIS os retângulos digitados, cobrando o material duas
             * vezes — e o número sairia plausível, que é o pior tipo de erro.
             */
            customParts: $boxModel->isFree() ? $customParts : [],

            sheetParams: $boxModel->usesSheetPieces() ? ($data['sheet_params'] ?? []) : [],
            pieceCosts: $boxModel->usesSheetPieces() ? $pieceCosts : [],
            extraLines: $data['extra_lines'] ?? [],
            extraCosts: $extraCosts,
        );
    }
}
