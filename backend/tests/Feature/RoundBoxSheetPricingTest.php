<?php

declare(strict_types=1);

namespace Tests\Feature;

use App\Enums\MaterialType;
use App\Enums\UserRole;
use App\Models\CostSetting;
use App\Models\Material;
use App\Models\Quote;
use App\Models\Tenant;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use PHPUnit\Framework\Attributes\Test;
use Tests\TestCase;

/** Caixa redonda e oval cobradas por folha: do cadastro à ficha técnica. */
class RoundBoxSheetPricingTest extends TestCase
{
    use RefreshDatabase;

    private Material $cinza;

    private Material $papel;

    protected function setUp(): void
    {
        parent::setUp();

        $empresa = Tenant::factory()->completo()->create();
        $this->actingAs(User::factory()->create(['tenant_id' => $empresa->id, 'role' => UserRole::Admin]));
        CostSetting::factory()->create(['tenant_id' => $empresa->id]);

        $comum = ['tenant_id' => $empresa->id, 'grain_direction' => 'none'];

        // R$ 8,22 a folha de 80 × 100 e R$ 6,336 a de 66 × 96.
        $this->cinza = Material::factory()->create([
            ...$comum, 'name' => 'Cinza', 'cost_per_unit' => 10.275, 'thickness_mm' => 1.9,
            'sheet_width_mm' => 800, 'sheet_length_mm' => 1000,
        ]);
        $this->papel = Material::factory()->create([
            ...$comum, 'name' => 'Papel', 'type' => MaterialType::Paper, 'cost_per_unit' => 10.0,
            'sheet_width_mm' => 660, 'sheet_length_mm' => 960,
        ]);
    }

    /** @return array<string, mixed> */
    private function spec(array $params = [], array $o = []): array
    {
        return [
            'material_id' => $this->cinza->id, 'box_model' => 'tube',
            'width_mm' => 100, 'height_mm' => 80, 'depth_mm' => 100, 'lid_height_mm' => 30,
            'quantity' => 100, 'waste_percent' => 10,
            'production_minutes_per_unit' => 5, 'profit_margin_percent' => 30, 'pricing_mode' => 'markup',
            'components' => [['material_id' => $this->papel->id, 'role' => 'wrap']],
            'sheet_params' => $params,
            ...$o,
        ];
    }

    #[Test]
    public function papelao_e_revestimento_pagam_a_parte_da_folha(): void
    {
        $r = $this->postJson('/api/quotes/simulate', $this->spec())->assertOk();
        $linhas = collect($r->json('data.sheet_lines'))->keyBy('key');

        // Papelão, folha 80 × 100: disco 110 rende 7 × 9 = 63; lateral 324 × 80
        // rende 30 (10 × 3); disco 115 rende 6 × 8 = 48; lateral 340 × 30, 66 (33 × 2).
        $this->assertSame(
            [63, 30, 48, 66],
            $linhas->only(['base_disc_board', 'base_wall_board', 'lid_disc_board', 'lid_wall_board'])->pluck('per_sheet')->all(),
        );
        $this->assertEqualsWithDelta(
            8.22 * (1 / 63 + 1 / 30 + 1 / 48 + 1 / 66), $r->json('data.material_cost'), 0.0001,
        );
        $this->assertCount(12, $linhas);
        $this->assertGreaterThan(0, $r->json('data.wrap_cost'));
    }

    #[Test]
    public function so_a_oval_olha_o_diametro_menor(): void
    {
        $area = fn (array $params, int $menor) => $this
            ->postJson('/api/quotes/simulate', $this->spec($params, ['depth_mm' => $menor]))
            ->assertOk()->json('data.area_m2_per_unit');

        $this->assertSame($area([], 100), $area([], 60));
        $this->assertLessThan($area([], 100), $area(['round_shape' => 'oval'], 60));
    }

    #[Test]
    public function com_colarinho_o_acetato_so_e_cobrado_com_material(): void
    {
        $spec = fn (array $params) => $this->spec($params, ['box_model' => 'rigid_round_collar', 'collar_height_mm' => 90]);
        $linhas = fn (array $params) => collect(
            $this->postJson('/api/quotes/simulate', $spec($params))->assertOk()->json('data.sheet_lines'),
        )->keyBy('key');

        $papelao = $linhas([]);
        // Papelão 320,39 × 90 na folha 80 × 100: 8 × 3 = 24 ou 2 × 11 = 22.
        $this->assertSame(24, $papelao['collar_board']['per_sheet']);
        $this->assertTrue($papelao['collar_strip']['priced']);

        $this->assertFalse($linhas(['collar_type' => 'acetate'])['collar_acetate']['priced']);
        $this->assertTrue($linhas([
            'collar_type' => 'acetate', 'materials' => ['collar_acetate' => $this->papel->id],
        ])['collar_acetate']['priced']);

        $this->postJson('/api/quotes/simulate', $spec(['round_collar_thickness_mm' => 11]))
            ->assertUnprocessable()->assertJsonValidationErrors('sheet_params.round_collar_thickness_mm');
    }

    #[Test]
    public function a_ficha_da_redonda_com_colarinho_mede_a_base(): void
    {
        $id = $this->postJson('/api/quotes', $this->spec([], ['box_model' => 'rigid_round_collar', 'client_name' => 'Ana']))
            ->assertCreated()->json('data.id');

        $ficha = $this->getJson("/api/quotes/{$id}/technical-sheet")->assertOk()
            ->assertJsonPath('data.specification.dimensions_label', 'Medidas da base');

        $this->assertContains('Colarinho — papelão', collect($ficha->json('data.cut_template.structure'))->pluck('name'));
    }

    #[Test]
    public function formato_e_virada_fora_do_documento_sao_recusados(): void
    {
        $this->postJson('/api/quotes/simulate', $this->spec(['round_shape' => 'square', 'round_lid_fold_count' => 3]))
            ->assertUnprocessable()
            ->assertJsonValidationErrors(['sheet_params.round_shape', 'sheet_params.round_lid_fold_count']);
    }

    #[Test]
    public function a_ficha_corta_as_pecas_vendidas_e_a_antiga_nao_muda(): void
    {
        $id = $this->postJson('/api/quotes', $this->spec(['round_shape' => 'oval'], ['depth_mm' => 60, 'client_name' => 'Ana']))
            ->assertCreated()->json('data.id');

        $ficha = $this->getJson("/api/quotes/{$id}/technical-sheet")->assertOk();
        $this->assertContains('Tampa — lateral, papelão', collect($ficha->json('data.cut_template.structure'))->pluck('name'));
        $this->assertContains('Tampa — revestimento externo do topo', collect($ficha->json('data.cut_template.wrap'))->pluck('name'));

        $quote = Quote::query()->findOrFail($id);
        $snapshot = $quote->pricing_snapshot;
        unset($snapshot['breakdown']['sheet_lines'], $snapshot['sheet_materials']);
        $quote->forceFill(['pricing_snapshot' => $snapshot])->save();

        $antiga = $this->getJson("/api/quotes/{$id}/technical-sheet")->assertOk();
        $this->assertNotContains('Tampa — lateral, papelão', collect($antiga->json('data.cut_template.structure'))->pluck('name'));
    }
}
