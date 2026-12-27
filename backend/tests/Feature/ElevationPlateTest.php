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

/** A placa de elevação, do cadastro à ficha técnica. */
class ElevationPlateTest extends TestCase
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
            'material_id' => $this->cinza->id, 'box_model' => 'rigid_telescopic',
            'width_mm' => 200, 'height_mm' => 60, 'depth_mm' => 150,
            'quantity' => 100, 'waste_percent' => 10,
            'production_minutes_per_unit' => 5, 'profit_margin_percent' => 30, 'pricing_mode' => 'markup',
            'components' => [['material_id' => $this->papel->id, 'role' => 'wrap']],
            'sheet_params' => $params,
            ...$o,
        ];
    }

    #[Test]
    public function a_placa_entra_no_preco_e_na_ficha(): void
    {
        $sem = $this->postJson('/api/quotes/simulate', $this->spec())->assertOk();
        $com = $this->postJson('/api/quotes/simulate', $this->spec(['plate_reduction_mm' => 5]))->assertOk();

        // 195 × 145 em 80 × 100: 5 × 5. 225 × 175 em 66 × 96: 2 × 5 ou 3 × 4.
        $this->assertEqualsWithDelta(8.22 / 25, $com->json('data.material_cost') - $sem->json('data.material_cost'), 0.0002);
        $this->assertEqualsWithDelta(6.336 / 12, $com->json('data.wrap_cost') - $sem->json('data.wrap_cost'), 0.0002);

        $id = $this->postJson('/api/quotes', $this->spec(['plate_reduction_mm' => 5], ['client_name' => 'Ana']))->assertCreated()->json('data.id');
        $ficha = $this->getJson("/api/quotes/{$id}/technical-sheet")->assertOk();

        $this->assertContains('Placa de elevação — papelão', collect($ficha->json('data.cut_template.structure'))->pluck('name'));
    }

    #[Test]
    public function o_revestimento_da_placa_pode_sair_ou_ter_outro_material(): void
    {
        $linha = fn (?int $material) => collect($this->postJson('/api/quotes/simulate', $this->spec([
            'plate_length_mm' => 150, 'plate_width_mm' => 100, 'materials' => ['plate_wrap' => $material],
        ]))->assertOk()->json('data.sheet_lines'))->firstWhere('key', 'plate_wrap');

        $this->assertFalse($linha(null)['priced']);
        // 180 × 130 na folha do cinza: 6 × 5 ou 4 × 7.
        $this->assertSame(30, $linha($this->cinza->id)['per_sheet']);
    }

    #[Test]
    public function reducao_que_some_com_a_placa_e_recusada_com_explicacao(): void
    {
        $this->postJson('/api/quotes/simulate', $this->spec(['plate_reduction_mm' => 150]))
            ->assertUnprocessable()
            ->assertJsonPath('message', fn (string $m) => str_contains($m, 'redução da placa'));
    }
}
