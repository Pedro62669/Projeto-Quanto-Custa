<?php

declare(strict_types=1);

namespace Tests\Feature;

use App\Enums\MaterialType;
use App\Enums\UserRole;
use App\Models\CostSetting;
use App\Models\Material;
use App\Models\Tenant;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use PHPUnit\Framework\Attributes\Test;
use Tests\TestCase;

/** Caixa dobrável cobrada por folha: do cadastro à ficha técnica. */
class FoldableBoxSheetPricingTest extends TestCase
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
            'material_id' => $this->cinza->id, 'box_model' => 'rigid_foldable',
            'width_mm' => 200, 'height_mm' => 60, 'depth_mm' => 150,
            'quantity' => 100, 'waste_percent' => 10,
            'production_minutes_per_unit' => 5, 'profit_margin_percent' => 30, 'pricing_mode' => 'markup',
            'components' => [['material_id' => $this->papel->id, 'role' => 'wrap']],
            'sheet_params' => $params,
            ...$o,
        ];
    }

    #[Test]
    public function cada_peca_paga_a_parte_da_folha_que_usa(): void
    {
        $r = $this->postJson('/api/quotes/simulate', $this->spec())->assertOk();
        $linhas = collect($r->json('data.sheet_lines'))->keyBy('key');

        // Folha 80 × 100: lateral 152 × 60, 5 × 16; aba 47,4 × 56,9, 14 × 21; fecho
        // 200 × 30, 4 × 33; tampa 200 × 150, 5 × 5; lombada 200 × 60, 5 × 13.
        $this->assertSame([80, 294, 132, 25, 65, 25, 132], $linhas->where('role', 'structure')->pluck('per_sheet')->all());
        $this->assertEqualsWithDelta(
            8.22 * (2 / 80 + 4 / 294 + 2 / 132 + 2 / 25 + 1 / 65), $r->json('data.material_cost'), 0.0001,
        );
        $this->assertNull($r->json('data.lid_height_mm'));
    }

    #[Test]
    public function a_dupla_face_so_e_cobrada_com_material(): void
    {
        $sem = $this->postJson('/api/quotes/simulate', $this->spec())->assertOk();
        $com = $this->postJson('/api/quotes/simulate', $this->spec(['materials' => ['fold_tape' => $this->papel->id]]))->assertOk();

        $fita = fn ($r) => collect($r->json('data.sheet_lines'))->firstWhere('key', 'fold_tape');

        $this->assertFalse($fita($sem)['priced']);
        $this->assertTrue($fita($com)['priced']);
        $this->assertGreaterThan($sem->json('data.wrap_cost'), $com->json('data.wrap_cost'));
    }

    #[Test]
    public function medida_fora_do_documento_e_recusada_com_explicacao(): void
    {
        $this->postJson('/api/quotes/simulate', $this->spec(['fold_side' => 'plastic', 'fold_gap_mm' => 500]))
            ->assertUnprocessable()
            ->assertJsonValidationErrors(['sheet_params.fold_side', 'sheet_params.fold_gap_mm']);

        $this->postJson('/api/quotes/simulate', $this->spec([], ['depth_mm' => 25]))
            ->assertUnprocessable()
            ->assertJsonPath('message', fn (string $m) => str_contains($m, 'a aba da lateral daria zero'));
    }

    #[Test]
    public function a_ficha_explica_os_triangulos_e_avisa_da_fita(): void
    {
        $id = $this->postJson('/api/quotes', $this->spec([], ['client_name' => 'Ana']))->assertCreated()->json('data.id');

        $ficha = $this->getJson("/api/quotes/{$id}/technical-sheet")->assertOk();

        $this->assertContains('Laterais — abas, papelão', collect($ficha->json('data.cut_template.structure'))->pluck('name'));
        $this->assertStringContainsString('8 triângulos', implode(' ', $ficha->json('data.cut_template.notes')));
        $this->assertStringContainsString('A fita dupla face das abas não tem material', json_encode($ficha->json(), JSON_UNESCAPED_UNICODE));
        $this->assertStringNotContainsString('não tem revestimento escolhido', json_encode($ficha->json(), JSON_UNESCAPED_UNICODE));
    }
}
