<?php

declare(strict_types=1);

namespace Tests\Feature;

use App\Enums\MaterialType;
use App\Enums\MaterialUnit;
use App\Enums\UserRole;
use App\Models\CostSetting;
use App\Models\Material;
use App\Models\Tenant;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use PHPUnit\Framework\Attributes\Test;
use Tests\TestCase;

/** Cesta ou bandeja cobrada por folha: do cadastro à ficha técnica. */
class BasketSheetPricingTest extends TestCase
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
            'material_id' => $this->cinza->id, 'box_model' => 'rigid_basket',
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

        // Papelão 320 × 270 em 80 × 100: 2 × 3. Papel em 66 × 96: interno 340 × 290,
        // 2 × 2 ou 3 × 1; lateral 730 × 90, 7 × 1; fundo 200 × 150, 3 × 6 ou 4 × 4.
        $this->assertSame([6, 4, 7, 18], collect($r->json('data.sheet_lines'))->pluck('per_sheet')->all());
        $this->assertEqualsWithDelta(8.22 / 6, $r->json('data.material_cost'), 0.0001);
        $this->assertEqualsWithDelta(6.336 * (1 / 4 + 1 / 7 + 1 / 18), $r->json('data.wrap_cost'), 0.0001);
        $this->assertNull($r->json('data.lid_height_mm'));
    }

    #[Test]
    public function a_alca_e_os_rebites_entram_por_peca_ate_a_ficha(): void
    {
        $peca = fn (string $nome, float $custo) => Material::factory()->create([
            'tenant_id' => $this->cinza->tenant_id, 'name' => $nome,
            'type' => MaterialType::Hardware, 'cost_unit' => MaterialUnit::Piece, 'cost_per_unit' => $custo,
        ]);

        $spec = $this->spec([], ['client_name' => 'Ana', 'components' => [
            ['material_id' => $this->papel->id, 'role' => 'wrap'],
            ['material_id' => $peca('Alça de couro', 1.50)->id, 'role' => 'hardware', 'quantity' => 2],
            ['material_id' => $peca('Rebite dourado', 0.10)->id, 'role' => 'hardware', 'quantity' => 4],
        ]]);

        $this->assertEqualsWithDelta(3.40, $this->postJson('/api/quotes/simulate', $spec)->assertOk()->json('data.hardware_cost'), 0.0001);

        $id = $this->postJson('/api/quotes', $spec)->assertCreated()->json('data.id');
        $ficha = json_encode($this->getJson("/api/quotes/{$id}/technical-sheet")->assertOk()->json(), JSON_UNESCAPED_UNICODE);

        $this->assertStringContainsString('Alça de couro', $ficha);
        $this->assertStringContainsString('Rebite dourado', $ficha);
        $this->assertStringContainsString('Base — revestimento externo lateral', $ficha);
        $this->assertStringNotContainsString('Tampa — ', $ficha);
    }
}
