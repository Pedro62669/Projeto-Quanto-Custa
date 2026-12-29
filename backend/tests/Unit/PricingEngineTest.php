<?php

declare(strict_types=1);

namespace Tests\Unit;

use App\Enums\BoxModel;
use App\Enums\MaterialUnit;
use App\Models\CostSetting;
use App\Models\Material;
use App\Services\Pricing\BlankCalculator;
use App\Services\Pricing\PricingEngine;
use App\Services\Pricing\PricingInput;
use PHPUnit\Framework\Attributes\Test;
use PHPUnit\Framework\TestCase;

/**
 * Testes do motor de precificação.
 *
 * Estende PHPUnit\TestCase (e não o TestCase do Laravel): o motor é puro, e
 * os models são instanciados sem persistir. Sem banco, sem container, sem
 * bootstrap do framework — se estes testes ficarem lentos ou precisarem de
 * infra, é sinal de que a regra de negócio vazou para fora do serviço.
 *
 * Os valores esperados foram calculados à mão e estão documentados caso a caso.
 */
class PricingEngineTest extends TestCase
{
    private PricingEngine $engine;

    protected function setUp(): void
    {
        parent::setUp();
        $this->engine = new PricingEngine;
    }

    /** Material padrão: R$ 3,20/m², sem espessura (isola a geometria). */
    private function material(array $overrides = []): Material
    {
        return new Material([
            'name' => 'Papelão teste',
            'cost_unit' => MaterialUnit::SquareMeter,
            'cost_per_unit' => 3.20,
            'default_waste_percent' => 10.0,
            'thickness_mm' => 0.0,
            ...$overrides,
        ]);
    }

    /** Custos neutros: rateio e imposto zerados para isolar uma variável por vez. */
    private function settings(array $overrides = []): CostSetting
    {
        return new CostSetting([
            'energy_tariff_per_kwh' => 1.00,
            'machine_hour_rate' => 60.00,
            'machine_power_kw' => 10.00,
            'labor_hour_rate' => 30.00,
            'overhead_percent' => 0.0,
            'tax_percent' => 0.0,
            'default_profit_margin_percent' => 30.0,
            'currency' => 'BRL',
            ...$overrides,
        ]);
    }

    private function input(array $overrides = []): PricingInput
    {
        return new PricingInput(
            material: $overrides['material'] ?? $this->material(),
            settings: $overrides['settings'] ?? $this->settings(),
            boxModel: $overrides['boxModel'] ?? BoxModel::Rsc,
            widthMm: $overrides['widthMm'] ?? 300,
            heightMm: $overrides['heightMm'] ?? 200,
            depthMm: $overrides['depthMm'] ?? 150,
            quantity: $overrides['quantity'] ?? 100,
            wastePercent: $overrides['wastePercent'] ?? 10.0,
            productionMinutesPerUnit: $overrides['productionMinutesPerUnit'] ?? 2.5,
            profitMarginPercent: $overrides['profitMarginPercent'] ?? 30.0,
            pricingMode: $overrides['pricingMode'] ?? 'markup',
            lidWidthMm: $overrides['lidWidthMm'] ?? null,
            lidDepthMm: $overrides['lidDepthMm'] ?? null,
            lidHeightMm: $overrides['lidHeightMm'] ?? null,
            wrapCostPerM2: $overrides['wrapCostPerM2'] ?? null,
            collarWrapCostPerM2: $overrides['collarWrapCostPerM2'] ?? null,
            collarHeightMm: $overrides['collarHeightMm'] ?? null,
            neckHeightMm: $overrides['neckHeightMm'] ?? null,
        );
    }

    #[Test]
    public function calcula_a_area_do_plano_de_corte_de_um_rsc(): void
    {
        // RSC 300×200×150, espessura 0:
        //   largura = 2×(300+150) + 35 (aba) = 935 mm
        //   altura  = 200 + 150             = 350 mm
        //   área    = 935 × 350 = 327.250 mm² = 0,32725 m²
        $result = $this->engine->calculate($this->input());

        $this->assertSame(935.0, $result->blankWidthMm);
        $this->assertSame(350.0, $result->blankHeightMm);
        $this->assertSame(0.32725, $result->areaM2PerUnit);
    }

    #[Test]
    public function o_desperdicio_incide_sobre_a_area_e_nao_sobre_o_custo(): void
    {
        // Área bruta = 0,32725 × 1,10 = 0,359975 m²; × 100 un = 35,9975 m²
        $result = $this->engine->calculate($this->input(['wastePercent' => 10.0]));

        $this->assertSame(35.9975, $result->areaM2Total);

        // Custo material = 0,359975 × R$ 3,20 = R$ 1,15192 → 1,1519
        $this->assertSame(1.1519, $result->materialCost);
    }

    #[Test]
    public function decompoe_mao_de_obra_hora_maquina_e_energia_pelo_tempo(): void
    {
        // 2,5 min = 0,0416667 h
        //   mão de obra = 0,0416667 × R$ 30,00 = R$ 1,25
        //   hora-máquina= 0,0416667 × R$ 60,00 = R$ 2,50
        //   energia     = 0,0416667 × 10 kW × R$ 1,00 = R$ 0,4167
        $result = $this->engine->calculate($this->input());

        $this->assertSame(1.25, $result->laborCost);
        $this->assertSame(2.5, $result->machineCost);
        $this->assertSame(0.4167, $result->energyCost);
    }

    #[Test]
    public function markup_de_30_porcento_entrega_margem_real_de_23_porcento(): void
    {
        // Este é o teste que justifica existirem dois modos de precificação.
        // CMV = 1,15192 + 1,25 + 2,50 + 0,4166667 = R$ 5,3185867
        // Preço (markup 30%) = 5,3185867 × 1,30 = R$ 6,9142
        $result = $this->engine->calculate($this->input(['pricingMode' => 'markup']));

        $this->assertSame(5.3186, $result->unitCost);
        $this->assertSame(6.9142, $result->unitPrice);

        // A margem REAL sobre a venda é bem menor que os 30% pedidos.
        $this->assertSame(23.08, $result->effectiveMarginPercent);
    }

    #[Test]
    public function modo_margin_entrega_exatamente_a_margem_pedida(): void
    {
        // Preço = 5,3185867 ÷ (1 − 0,30) = R$ 7,598
        $result = $this->engine->calculate($this->input(['pricingMode' => 'margin']));

        $this->assertSame(7.598, $result->unitPrice);

        // Agora sim: 30% de margem líquida sobre o preço de venda.
        $this->assertSame(30.0, $result->effectiveMarginPercent);
    }

    #[Test]
    public function margem_de_100_porcento_no_modo_margin_e_rejeitada(): void
    {
        // custo ÷ (1 − 1) = divisão por zero.
        $this->expectException(\DomainException::class);

        $this->engine->calculate($this->input([
            'pricingMode' => 'margin',
            'profitMarginPercent' => 100.0,
        ]));
    }

    #[Test]
    public function o_modo_margin_entrega_a_margem_pedida_mesmo_com_imposto(): void
    {
        // Regressão do bug encontrado no teste de navegador: a UI promete
        // "margem líquida sobre o preço final", mas aplicar margem e imposto
        // em sequência entregava 27,6% em vez de 30%.
        //
        // Correto (markup divisor): preço = custo ÷ (1 − 0,30 − 0,08).
        $result = $this->engine->calculate($this->input([
            'pricingMode' => 'margin',
            'profitMarginPercent' => 30.0,
            'settings' => $this->settings(['tax_percent' => 8.0]),
        ]));

        $this->assertSame(30.0, $result->effectiveMarginPercent);
    }

    #[Test]
    public function margem_mais_imposto_acima_de_100_porcento_e_rejeitada(): void
    {
        // Não existe preço finito em que margem + imposto consumam 100% ou
        // mais da venda e ainda sobre algo para pagar o custo.
        $this->expectException(\DomainException::class);
        $this->expectExceptionMessageMatches('/menor que 100/');

        $this->engine->calculate($this->input([
            'pricingMode' => 'margin',
            'profitMarginPercent' => 95.0,
            'settings' => $this->settings(['tax_percent' => 8.0]),
        ]));
    }

    #[Test]
    public function converte_material_cotado_em_quilo_usando_a_gramatura(): void
    {
        // R$ 8,50/kg × 0,300 kg/m² = R$ 2,55/m²
        // Custo = 0,359975 m² × 2,55 = R$ 0,91794 → 0,9179
        $material = $this->material([
            'cost_unit' => MaterialUnit::Kilogram,
            'cost_per_unit' => 8.50,
            'grammage_kg_per_m2' => 0.300,
        ]);

        $result = $this->engine->calculate($this->input(['material' => $material]));

        $this->assertSame(0.9179, $result->materialCost);
    }

    #[Test]
    public function material_em_quilo_sem_gramatura_falha_de_forma_explicita(): void
    {
        // Falha alto e cedo em vez de calcular silenciosamente um preço errado.
        $this->expectException(\DomainException::class);
        $this->expectExceptionMessageMatches('/gramatura/');

        $this->engine->calculate($this->input([
            'material' => $this->material([
                'cost_unit' => MaterialUnit::Kilogram,
                'cost_per_unit' => 8.50,
                'grammage_kg_per_m2' => null,
            ]),
        ]));
    }

    #[Test]
    public function o_imposto_e_calculado_por_dentro(): void
    {
        // Imposto "por dentro": após recolher 10% do preço, deve sobrar o valor
        // pré-imposto. Preço = 6,91416271 ÷ 0,90 = R$ 7,6824 (e NÃO × 1,10).
        //
        // O divisor usa o preço pré-imposto NÃO arredondado — arredondar a cada
        // etapa acumularia erro ao longo da cadeia de cálculo.
        $result = $this->engine->calculate($this->input([
            'settings' => $this->settings(['tax_percent' => 10.0]),
        ]));

        $this->assertSame(7.6824, $result->unitPrice);

        // Prova de que a conta fecha: preço − imposto = preço pré-imposto.
        $this->assertEqualsWithDelta(
            6.9142,
            $result->unitPrice - ($result->unitPrice * 0.10),
            0.0001,
        );
    }

    #[Test]
    public function o_rateio_de_custos_indiretos_incide_sobre_o_custo_direto(): void
    {
        // Custo direto = R$ 5,3185867; rateio 12% = R$ 0,6382
        $result = $this->engine->calculate($this->input([
            'settings' => $this->settings(['overhead_percent' => 12.0]),
        ]));

        $this->assertSame(0.6382, $result->overheadCost);
        $this->assertSame(5.9568, $result->unitCost);
    }

    #[Test]
    public function o_lucro_desconta_custo_e_imposto(): void
    {
        $result = $this->engine->calculate($this->input([
            'settings' => $this->settings(['tax_percent' => 10.0]),
            'quantity' => 100,
        ]));

        // Lucro = preço total − custo total − imposto (e não preço − custo).
        $expected = round($result->totalPrice - $result->totalCost - $result->taxAmount, 2);

        $this->assertSame($expected, $result->profitAmount);
        $this->assertGreaterThan(0, $result->profitAmount);
    }

    #[Test]
    public function a_quantidade_multiplica_os_totais_mas_nao_os_unitarios(): void
    {
        $one = $this->engine->calculate($this->input(['quantity' => 1]));
        $thousand = $this->engine->calculate($this->input(['quantity' => 1000]));

        $this->assertSame($one->unitCost, $thousand->unitCost);
        $this->assertSame($one->unitPrice, $thousand->unitPrice);
        $this->assertSame(round($one->unitPrice * 1000, 2), $thousand->totalPrice);
    }

    #[Test]
    public function cada_modelo_de_caixa_tem_sua_propria_planificacao(): void
    {
        $areas = [];

        foreach (BoxModel::cases() as $model) {
            /*
             * O modelo livre fica de fora porque ele não TEM planificação: a
             * área vem das peças que o usuário mede, e sem peças o motor recusa
             * — comportamento que o teste do modelo livre cobre à parte.
             */
            if ($model->isFree()) {
                continue;
            }

            /*
             * Papelão de 2mm, e não de espessura zero. Há modelos que só se
             * separam PELA espessura: a caixa ímã e a caixa livro com aba têm a
             * mesma capa com uma aba na frente, e a do ímã desce uma espessura
             * a mais, até rente ao fundo. Com papelão sem espessura as duas
             * dariam a mesma área — e o teste acusaria uma fórmula repetida que
             * não existe.
             */
            $areas[$model->value] = $this->engine
                ->calculate($this->input([
                    'boxModel' => $model,
                    'material' => $this->material(['thickness_mm' => 2.0]),
                ]))
                ->areaM2PerUnit;
        }

        // Nenhum modelo pode compartilhar a área de outro: seriam a mesma fórmula.
        $this->assertCount(count($areas), array_unique($areas));

        // A caixa gaveta é a caixa luva mais o fundo da luva: nunca menos.
        $this->assertGreaterThan($areas['sleeve'], $areas['drawer']);
    }

    #[Test]
    public function a_bandeja_expoe_as_medidas_fisicas_da_tampa(): void
    {
        // Base 300×200×150 em material de 3mm:
        //   largura = 300 + 2×2 (folga) + 2×3 (espessura) = 310
        //   profund.= 150 + 2×2        + 2×3              = 160
        //   altura  = 200 × 0,35                          = 70
        $result = $this->engine->calculate($this->input([
            'boxModel' => BoxModel::Tray,
            'material' => $this->material(['thickness_mm' => 3.0]),
        ]));

        $this->assertSame(310.0, $result->lidWidthMm);
        $this->assertSame(160.0, $result->lidDepthMm);
        $this->assertSame(70.0, $result->lidHeightMm);
    }

    #[Test]
    public function a_tampa_encaixa_por_fora_da_base(): void
    {
        // Invariante física: sem isto a tampa não desliza sobre a base.
        $result = $this->engine->calculate($this->input([
            'boxModel' => BoxModel::Tray,
            'material' => $this->material(['thickness_mm' => 3.0]),
        ]));

        $this->assertGreaterThan(300.0, $result->lidWidthMm);
        $this->assertGreaterThan(150.0, $result->lidDepthMm);
    }

    #[Test]
    public function as_medidas_informadas_da_tampa_prevalecem_sobre_a_sugestao(): void
    {
        $result = $this->engine->calculate($this->input([
            'boxModel' => BoxModel::Tray,
            'lidWidthMm' => 340.0,
            'lidDepthMm' => 190.0,
            'lidHeightMm' => 120.0,
        ]));

        $this->assertSame(340.0, $result->lidWidthMm);
        $this->assertSame(190.0, $result->lidDepthMm);
        $this->assertSame(120.0, $result->lidHeightMm);
    }

    #[Test]
    public function cada_eixo_da_tampa_e_resolvido_de_forma_independente(): void
    {
        // Fixar só a altura precisa deixar largura e profundidade seguindo a
        // base — é o que permite "quero a tampa mais funda, o resto igual".
        $result = $this->engine->calculate($this->input([
            'boxModel' => BoxModel::Tray,
            'lidHeightMm' => 120.0,
        ]));

        $this->assertSame(120.0, $result->lidHeightMm);
        $this->assertSame(304.0, $result->lidWidthMm);  // 300 + 2×2 de folga
        $this->assertSame(154.0, $result->lidDepthMm);  // 150 + 2×2 de folga
    }

    #[Test]
    public function uma_tampa_maior_consome_mais_material_e_custa_mais(): void
    {
        // A garantia central desta funcionalidade: a tampa informada entra no
        // plano de corte. Se o blank usasse a tampa sugerida, uma tampa mais
        // alta sairia de graça e o orçamento sairia no prejuízo.
        $padrao = $this->engine->calculate($this->input(['boxModel' => BoxModel::Tray]));

        $alta = $this->engine->calculate($this->input([
            'boxModel' => BoxModel::Tray,
            'lidHeightMm' => 150.0, // sugerida seria 70
        ]));

        $this->assertGreaterThan($padrao->areaM2PerUnit, $alta->areaM2PerUnit);
        $this->assertGreaterThan($padrao->materialCost, $alta->materialCost);
        $this->assertGreaterThan($padrao->unitPrice, $alta->unitPrice);
    }

    #[Test]
    public function a_tampa_informada_e_ignorada_em_modelos_sem_tampa(): void
    {
        // Enviar medidas de tampa para um saco não pode alterar o consumo.
        $limpo = $this->engine->calculate($this->input(['boxModel' => BoxModel::Pouch]));

        $comLixo = $this->engine->calculate($this->input([
            'boxModel' => BoxModel::Pouch,
            'lidWidthMm' => 999.0,
            'lidHeightMm' => 999.0,
        ]));

        $this->assertSame($limpo->areaM2PerUnit, $comLixo->areaM2PerUnit);
        $this->assertNull($comLixo->lidWidthMm);
    }

    #[Test]
    public function modelos_sem_tampa_nao_reportam_medidas_de_tampa(): void
    {
        foreach ([BoxModel::Rsc, BoxModel::Sleeve, BoxModel::Pouch] as $model) {
            $result = $this->engine->calculate($this->input(['boxModel' => $model]));

            $this->assertNull($result->lidWidthMm, "modelo {$model->value}");
            $this->assertNull($result->lidDepthMm, "modelo {$model->value}");
            $this->assertNull($result->lidHeightMm, "modelo {$model->value}");
        }
    }

    /* ── Caixa luva e caixa gaveta ─────────────────────────────────────── */

    #[Test]
    public function a_caixa_luva_soma_as_duas_pecas(): void
    {
        // Caixa luva 300×200×150, espessura 0:
        //   gaveta = (300 + 2×200) × (150 + 2×200) = 700 × 550 = 385.000
        //   luva   = 2×((300+2) + (200+2)) + 35 = 1.043 de perímetro
        //            × 150 de profundidade                    = 156.450
        //   total  = 541.450 mm² = 0,54145 m²
        $result = $this->engine->calculate($this->input([
            'boxModel' => BoxModel::Sleeve,
        ]));

        $this->assertEqualsWithDelta(0.54145, $result->areaM2PerUnit, 0.000001);
    }

    #[Test]
    public function a_caixa_gaveta_e_a_luva_com_o_fundo_fechado(): void
    {
        // A conta por área, de antes da cobrança por folha: é a que ainda
        // desenha a ficha do que foi vendido assim.
        //
        // As mesmas duas peças da caixa luva (541.450 mm²) mais o fundo da
        // luva, do tamanho da boca por onde a gaveta passa:
        //   fundo  = (300+2) × (200+2) = 302 × 202            =  61.004
        //   total  = 602.454 mm² = 0,602454 m²
        //
        // É a ÚNICA diferença entre os dois modelos. Se a gaveta passar a
        // custar outra coisa além do fundo, uma das fórmulas se desviou.
        $area = function (BoxModel $modelo): float {
            $chapa = (new BlankCalculator(thicknessMm: 0.0))->blankDimensions($modelo, 300.0, 200.0, 150.0, null);

            return $chapa['width'] * $chapa['height'] / 1_000_000;
        };

        $this->assertEqualsWithDelta(0.602454, $area(BoxModel::Drawer), 0.000001);
        $this->assertEqualsWithDelta(0.061004, $area(BoxModel::Drawer) - $area(BoxModel::Sleeve), 0.000001);
    }

    #[Test]
    public function em_proporcoes_tipicas_a_gaveta_consome_mais_que_um_rsc(): void
    {
        // Sanidade para uma caixa de proporções comuns (300×200×150).
        //
        // NÃO é invariante geral, e o qualificador no nome é intencional: num
        // formato largo e raso as abas do RSC valem meia profundidade cada e
        // dominam o blank, a ponto de o RSC gastar MAIS que a gaveta. Afirmar
        // "duas peças sempre custam mais" seria falso.
        $gaveta = $this->engine->calculate($this->input(['boxModel' => BoxModel::Drawer]));
        $rsc = $this->engine->calculate($this->input(['boxModel' => BoxModel::Rsc]));

        $this->assertGreaterThan($rsc->areaM2PerUnit, $gaveta->areaM2PerUnit);
    }

    #[Test]
    public function numa_caixa_larga_e_rasa_o_rsc_pode_consumir_mais(): void
    {
        // O contra-exemplo, documentado como teste para que ninguém "conserte"
        // a fórmula da caixa luva achando que ela está barata demais.
        $dims = ['widthMm' => 800, 'heightMm' => 200, 'depthMm' => 800];

        $luva = $this->engine->calculate($this->input([...$dims, 'boxModel' => BoxModel::Sleeve]));
        $rsc = $this->engine->calculate($this->input([...$dims, 'boxModel' => BoxModel::Rsc]));

        $this->assertGreaterThan($luva->areaM2PerUnit, $rsc->areaM2PerUnit);
    }

    #[Test]
    public function a_luva_da_gaveta_cresce_com_a_espessura(): void
    {
        // A luva envolve a gaveta JÁ MONTADA: material mais grosso engorda a
        // gaveta e obriga a luva a ser maior. Ignorar isso produziria uma
        // gaveta que não entra na própria luva.
        $fina = $this->engine->calculate($this->input([
            'boxModel' => BoxModel::Sleeve,
            'material' => $this->material(['thickness_mm' => 0.0]),
        ]));

        $grossa = $this->engine->calculate($this->input([
            'boxModel' => BoxModel::Sleeve,
            'material' => $this->material(['thickness_mm' => 7.0]),
        ]));

        $this->assertGreaterThan($fina->areaM2PerUnit, $grossa->areaM2PerUnit);
    }

    #[Test]
    public function a_gaveta_nao_tem_tampa_separada(): void
    {
        // A luva É a peça externa; não existe tampa além dela.
        $result = $this->engine->calculate($this->input(['boxModel' => BoxModel::Drawer]));

        $this->assertNull($result->lidWidthMm);
        $this->assertNull($result->lidHeightMm);
    }

    /* ── Caixa tampa solta com colarinho ───────────────────────────────── */

    #[Test]
    public function sem_material_proprio_o_colarinho_usa_o_revestimento_da_caixa(): void
    {
        $result = $this->engine->calculate($this->input([
            'boxModel' => BoxModel::RigidRoundCollar,
            'wrapCostPerM2' => 20.0,
        ]));

        $this->assertGreaterThan(0, $result->collarWrapAreaM2PerUnit);
        $this->assertEqualsWithDelta(
            ($result->wrapAreaM2PerUnit + $result->collarWrapAreaM2PerUnit) * 1.1 * 20,
            $result->wrapCost, 0.0001,
        );
    }

    #[Test]
    public function o_colarinho_de_outro_material_e_cobrado_pelo_preco_dele(): void
    {
        $result = $this->engine->calculate($this->input([
            'boxModel' => BoxModel::RigidRoundCollar,
            'wrapCostPerM2' => 20.0,
            'collarWrapCostPerM2' => 50.0,
        ]));

        $this->assertEqualsWithDelta(
            $result->wrapAreaM2PerUnit * 1.1 * 20 + $result->collarWrapAreaM2PerUnit * 1.1 * 50,
            $result->wrapCost, 0.0001,
        );
    }

    #[Test]
    public function o_material_do_colarinho_nao_vale_em_outro_modelo(): void
    {
        // Um material de colarinho esquecido na lista não pode cobrar nada
        // numa tampa solta comum, que não tem colarinho.
        $sem = $this->engine->calculate($this->input([
            'boxModel' => BoxModel::RigidTelescopic,
            'wrapCostPerM2' => 20.0,
        ]));

        $com = $this->engine->calculate($this->input([
            'boxModel' => BoxModel::RigidTelescopic,
            'wrapCostPerM2' => 20.0,
            'collarWrapCostPerM2' => 50.0,
        ]));

        $this->assertSame($sem->wrapCost, $com->wrapCost);
        $this->assertSame(0.0, $com->collarWrapAreaM2PerUnit);
    }

    #[Test]
    public function a_geometria_antiga_recusa_a_tampa_que_nao_deixa_base(): void
    {
        // Só a ficha dos orçamentos antigos ainda mede o vão: nela, uma tampa da
        // altura da caixa fechada não deixa base para segurar o colarinho.
        $this->expectException(\DomainException::class);
        $this->expectExceptionMessage('não deixa base para segurar o colarinho');

        (new BlankCalculator)->collarLayout(
            BoxModel::RigidRoundNeck, 200, 200, 200, 0, ['width' => 204.0, 'depth' => 204.0, 'height' => 200.0],
        );
    }

    /* ── Caixa com pescoço ─────────────────────────────────────────────── */

    #[Test]
    public function o_pescoco_faz_o_colarinho_crescer_e_nao_mexe_na_base(): void
    {
        /*
         * Base 300 × 150 × 200, tampa de 85, espessura 0. O colarinho tem
         * 295 × 145, e a altura da base + tampa + faixa à mostra:
         *   pedida, 40   → 325: papelão 945 × 795
         *   sugerida, 15% de 285 = 42,75 → 327,75: papelão 950,5 × 800,5
         */
        $linhas = fn (array $o) => array_column($this->engine->calculate($this->input([
            'boxModel' => BoxModel::RigidNeck, 'lidHeightMm' => 85, ...$o,
        ]))->sheetLines, null, 'key');

        $pedida = $linhas(['neckHeightMm' => 40]);
        $sugerida = $linhas([]);

        $this->assertEquals([945, 795], [$pedida['collar_board']['length_mm'], $pedida['collar_board']['width_mm']]);
        $this->assertEquals([950.5, 800.5], [$sugerida['collar_board']['length_mm'], $sugerida['collar_board']['width_mm']]);

        foreach (['base_board', 'lid_board', 'lid_side'] as $peca) {
            $this->assertSame($pedida[$peca], $sugerida[$peca]);
        }
    }

    #[Test]
    public function no_pescoco_a_altura_do_colarinho_e_ignorada(): void
    {
        // O colarinho do pescoço sempre vai ao teto. Uma altura esquecida no
        // formulário não muda a caixa.
        $padrao = $this->engine->calculate($this->input(['boxModel' => BoxModel::RigidNeck]));
        $comAltura = $this->engine->calculate($this->input([
            'boxModel' => BoxModel::RigidNeck,
            'collarHeightMm' => 120,
        ]));

        $this->assertSame($padrao->areaM2PerUnit, $comAltura->areaM2PerUnit);
    }

    /* ── Redondas com colarinho e com pescoço ──────────────────────────── */

    #[Test]
    public function a_redonda_com_colarinho_mede_a_base(): void
    {
        /*
         * Ø120, base 90 e tampa sugerida 90, espessura 0; a profundidade 999 é
         * ignorada. Colarinho até o teto: 180, com Ø 118,8.
         *   discos     2 × 130²                 = 33.800,00
         *   laterais   2 × (π × 120 + 10) × 90  = 69.658,40
         *   colarinho  (π × 118,8 + 10) × 180   = 68.979,82
         *   total                                 172.438,22 mm²
         */
        $result = $this->engine->calculate($this->input([
            'boxModel' => BoxModel::RigidRoundCollar,
            'widthMm' => 120, 'heightMm' => 90, 'depthMm' => 999,
        ]));

        $this->assertEqualsWithDelta(0.172438, $result->areaM2PerUnit, 0.000001);
        $this->assertSame(120.0, $result->lidWidthMm);
        $this->assertSame(120.0, $result->lidDepthMm);
        $this->assertSame(90.0, $result->lidHeightMm);
    }

    #[Test]
    public function o_colarinho_redondo_precisa_passar_da_base_e_caber_na_tampa(): void
    {
        foreach ([[85.0, 'não passa da borda da base'], [125.0, 'não cabe na caixa fechada']] as [$altura, $motivo]) {
            try {
                $this->engine->calculate($this->input([
                    'boxModel' => BoxModel::RigidRoundCollar,
                    'widthMm' => 120, 'heightMm' => 90, 'depthMm' => 120, 'lidHeightMm' => 30, 'collarHeightMm' => $altura,
                ]));
                $this->fail("Aceitou o colarinho de {$altura} mm.");
            } catch (\DomainException $e) {
                $this->assertStringContainsString($motivo, $e->getMessage());
            }
        }
    }

    #[Test]
    public function na_redonda_com_pescoco_so_o_colarinho_cresce(): void
    {
        /*
         * Base 80 e tampa 30, espessura 0. O colarinho vai ao teto, mais a faixa:
         * 110 no colarinho; 130 com faixa de 20; 126,5 com a sugerida (15% de 110).
         * A altura de colarinho esquecida no formulário não conta.
         */
        $linhas = fn (BoxModel $modelo, array $o = []) => array_column($this->engine->calculate($this->input([
            'boxModel' => $modelo, 'widthMm' => 100, 'heightMm' => 80, 'depthMm' => 100, 'lidHeightMm' => 30, ...$o,
        ]))->sheetLines, null, 'key');

        $colarinho = $linhas(BoxModel::RigidRoundCollar);
        $pescoco = $linhas(BoxModel::RigidRoundNeck, ['neckHeightMm' => 20, 'collarHeightMm' => 90]);

        $this->assertEquals(110, $colarinho['collar_board']['width_mm']);
        $this->assertEquals(130, $pescoco['collar_board']['width_mm']);
        $this->assertEquals(130, $pescoco['collar_strip']['width_mm']);
        $this->assertEquals(126.5, $linhas(BoxModel::RigidRoundNeck)['collar_board']['width_mm']);

        unset($colarinho['collar_board'], $colarinho['collar_strip'], $pescoco['collar_board'], $pescoco['collar_strip']);
        $this->assertSame($colarinho, $pescoco);
    }

    /* ── Embalagem cilíndrica ──────────────────────────────────────────── */

    #[Test]
    public function a_redonda_soma_as_pecas_de_papelao(): void
    {
        // Ø100 × 200, tampa sugerida de 105 × 70 (documento 3.8.1.4):
        //   disco da base    110²                = 12.100,00
        //   lateral da base  (π × 100 + 10) × 200 = 64.831,85
        //   disco da tampa   115²                = 13.225,00
        //   lateral da tampa (π × 105 + 10) × 70  = 23.790,71
        //   total            113.947,56 mm²
        $result = $this->engine->calculate($this->input([
            'boxModel' => BoxModel::Tube,
            'widthMm' => 100,
            'heightMm' => 200,
        ]));

        $this->assertEqualsWithDelta(0.113948, $result->areaM2PerUnit, 0.000001);
    }

    #[Test]
    public function a_profundidade_e_irrelevante_num_cilindro(): void
    {
        // Só o diâmetro (largura) e a altura definem um cilindro. Se a
        // profundidade entrasse na conta, o mesmo tubo teria dois preços.
        $a = $this->engine->calculate($this->input([
            'boxModel' => BoxModel::Tube,
            'widthMm' => 100,
            'depthMm' => 100,
        ]));

        $b = $this->engine->calculate($this->input([
            'boxModel' => BoxModel::Tube,
            'widthMm' => 100,
            'depthMm' => 2500,
        ]));

        $this->assertSame($a->areaM2PerUnit, $b->areaM2PerUnit);
        $this->assertSame($a->unitPrice, $b->unitPrice);
    }

    #[Test]
    public function a_tampa_do_tubo_e_circular(): void
    {
        // Largura e profundidade iguais: uma tampa com medidas diferentes
        // seria oval e não encaixaria no corpo redondo.
        $result = $this->engine->calculate($this->input([
            'boxModel' => BoxModel::Tube,
            'widthMm' => 100,
            'depthMm' => 2500, // ignorada
        ]));

        $this->assertSame(105.0, $result->lidWidthMm);
        $this->assertSame(105.0, $result->lidDepthMm);
    }

    #[Test]
    public function o_tubo_aceita_medidas_de_tampa_informadas(): void
    {
        $result = $this->engine->calculate($this->input([
            'boxModel' => BoxModel::Tube,
            'widthMm' => 100,
            'lidHeightMm' => 130.0,
        ]));

        $this->assertSame(130.0, $result->lidHeightMm);

        // E a tampa maior precisa encarecer, como na bandeja.
        $padrao = $this->engine->calculate($this->input([
            'boxModel' => BoxModel::Tube,
            'widthMm' => 100,
        ]));

        $this->assertGreaterThan($padrao->materialCost, $result->materialCost);
    }

    #[Test]
    public function um_tubo_consome_menos_que_a_caixa_que_o_contem(): void
    {
        // Sanidade geométrica: o cilindro inscrito no cubo usa menos material
        // que um RSC das mesmas medidas externas.
        $tubo = $this->engine->calculate($this->input([
            'boxModel' => BoxModel::Tube,
            'widthMm' => 200, 'heightMm' => 200, 'depthMm' => 200,
        ]));

        $caixa = $this->engine->calculate($this->input([
            'boxModel' => BoxModel::Rsc,
            'widthMm' => 200, 'heightMm' => 200, 'depthMm' => 200,
        ]));

        $this->assertLessThan($caixa->areaM2PerUnit, $tubo->areaM2PerUnit);
    }

    #[Test]
    public function a_espessura_do_material_aumenta_o_consumo(): void
    {
        $fino = $this->engine->calculate($this->input(['material' => $this->material(['thickness_mm' => 0.0])]));
        $grosso = $this->engine->calculate($this->input(['material' => $this->material(['thickness_mm' => 5.0])]));

        // Cada vinco consome material: papelão de 5mm exige um blank maior.
        $this->assertGreaterThan($fino->areaM2PerUnit, $grosso->areaM2PerUnit);
    }
}
