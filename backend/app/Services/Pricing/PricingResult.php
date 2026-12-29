<?php

declare(strict_types=1);

namespace App\Services\Pricing;

/**
 * Saída imutável do motor de precificação.
 *
 * Os nomes dos campos são exatamente os do JSON da API e os das colunas de
 * `quotes` — assim o Controller persiste com toArray() e o frontend consome
 * sem tradução, eliminando a classe de bug "o campo mudou de nome em um lado".
 */
final readonly class PricingResult
{
    public function __construct(
        // Geometria
        public float $areaM2PerUnit,
        public float $areaM2Total,
        public float $blankWidthMm,
        public float $blankHeightMm,

        /** Área do revestimento por peça (m²); 0 fora da cartonagem rígida. */
        public float $wrapAreaM2PerUnit,

        /**
         * Área do revestimento do colarinho por peça (m²); 0 fora da caixa com
         * colarinho. Separada porque pode ser outro material — é o que a lista
         * de compras precisa saber. O CUSTO dela já está em `wrapCost`.
         */
        public float $collarWrapAreaM2PerUnit,

        /** Área do berço por peça (m²); 0 em espuma, que é volumétrica. */
        public float $cradleAreaM2PerUnit,

        /** Volume do berço por peça (m³); só espuma/EVA. */
        public float $cradleVolumeM3PerUnit,

        // Tampa: null nos modelos que não têm peça separada.
        public ?float $lidWidthMm,
        public ?float $lidDepthMm,
        public ?float $lidHeightMm,

        // Custos unitários (R$)
        /** Estrutura: papelão cinza na rígida, a chapa única nas dobradas. */
        public float $materialCost,

        /** Papel de revestimento; 0 fora da cartonagem rígida. */
        public float $wrapCost,

        /** Ímãs, fechos, fitas — cobrados por peça; 0 quando não há. */
        public float $hardwareCost,

        /** Material do berço de acomodação; 0 quando não há. */
        public float $cradleCost,

        /** Minutos que o berço acrescenta à montagem — já somados na mão de obra. */
        public float $cradleMinutes,

        public float $laborCost,
        public float $machineCost,
        public float $energyCost,
        public float $overheadCost,
        public float $unitCost,

        // Preço
        public float $unitPrice,
        public float $totalCost,
        public float $totalPrice,
        public float $profitAmount,
        public float $taxAmount,

        /** Margem líquida efetiva sobre o preço de venda (%) — o número que importa. */
        public float $effectiveMarginPercent,

        /**
         * Quanto do PREÇO é insumo (%): material, revestimento, ferragem e berço.
         *
         * Existe porque "custo de material" em reais não responde a pergunta que
         * o dono da cartonagem faz — ele quer saber se está vendendo papelão ou
         * vendendo trabalho. Uma peça com 70% de insumo e outra com 25% pedem
         * decisões comerciais opostas, e as duas podem ter o mesmo custo
         * absoluto.
         */
        public float $materialSharePercent,

        /** Quanto do preço é mão de obra (%) — a outra metade da mesma pergunta. */
        public float $laborSharePercent,

        /**
         * A ficha de materiais peça a peça, nos modelos cobrados por folha.
         * Vazia nos demais. Os custos já estão em `materialCost` e `wrapCost`.
         *
         * @var list<array<string, mixed>>
         */
        public array $sheetLines = [],

        /**
         * O berço peça a peça, quando os recortes foram desenhados. À parte de
         * `sheetLines` porque existe em qualquer modelo de caixa, e o custo dele
         * está em `cradleCost`.
         *
         * @var list<array<string, mixed>>
         */
        public array $cradleLines = [],

        /** Linhas digitadas: mensagem, embalagens e outros campos; 0 quando não há. */
        public float $extraCost = 0.0,

        /**
         * Cada linha digitada, com o que rendeu e o que falta. Ver ExtraLines.
         *
         * @var list<array<string, mixed>>
         */
        public array $extraLines = [],
    ) {}

    /** @return array<string, mixed> */
    public function toArray(): array
    {
        return [
            'area_m2_per_unit' => $this->areaM2PerUnit,
            'area_m2_total' => $this->areaM2Total,
            'blank_width_mm' => $this->blankWidthMm,
            'blank_height_mm' => $this->blankHeightMm,
            'wrap_area_m2_per_unit' => $this->wrapAreaM2PerUnit,
            'collar_wrap_area_m2_per_unit' => $this->collarWrapAreaM2PerUnit,
            'cradle_area_m2_per_unit' => $this->cradleAreaM2PerUnit,
            'cradle_volume_m3_per_unit' => $this->cradleVolumeM3PerUnit,
            'lid_width_mm' => $this->lidWidthMm,
            'lid_depth_mm' => $this->lidDepthMm,
            'lid_height_mm' => $this->lidHeightMm,
            'material_cost' => $this->materialCost,
            'wrap_cost' => $this->wrapCost,
            'hardware_cost' => $this->hardwareCost,
            'cradle_cost' => $this->cradleCost,
            'cradle_minutes' => $this->cradleMinutes,
            'labor_cost' => $this->laborCost,
            'machine_cost' => $this->machineCost,
            'energy_cost' => $this->energyCost,
            'overhead_cost' => $this->overheadCost,
            'unit_cost' => $this->unitCost,
            'unit_price' => $this->unitPrice,
            'total_cost' => $this->totalCost,
            'total_price' => $this->totalPrice,
            'profit_amount' => $this->profitAmount,
            'tax_amount' => $this->taxAmount,
            'effective_margin_percent' => $this->effectiveMarginPercent,
            'material_share_percent' => $this->materialSharePercent,
            'labor_share_percent' => $this->laborSharePercent,
            'sheet_lines' => $this->sheetLines,
            'cradle_lines' => $this->cradleLines,
            'extra_cost' => $this->extraCost,
            'extra_lines' => $this->extraLines,
        ];
    }
}
