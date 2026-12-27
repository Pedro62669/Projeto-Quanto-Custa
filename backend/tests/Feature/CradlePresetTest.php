<?php

declare(strict_types=1);

namespace Tests\Feature;

use App\Enums\UserRole;
use App\Models\CradlePreset;
use App\Models\Material;
use App\Models\Tenant;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use PHPUnit\Framework\Attributes\Test;
use Tests\TestCase;

/** A biblioteca do berço: salvar, substituir, apagar e não vazar entre empresas. */
class CradlePresetTest extends TestCase
{
    use RefreshDatabase;

    private Tenant $empresa;

    protected function setUp(): void
    {
        parent::setUp();

        $this->empresa = Tenant::factory()->completo()->create();
        $this->actingAs(User::factory()->create(['tenant_id' => $this->empresa->id, 'role' => UserRole::Admin]));
    }

    /** @return array<string, mixed> */
    private function produto(string $nome = 'Mini vinho', array $data = []): array
    {
        return [
            'kind' => 'product', 'name' => $nome,
            'data' => ['shape' => 'rect', 'width_mm' => 65, 'depth_mm' => 150, 'clearance_mm' => 5, ...$data],
        ];
    }

    /** @return array<string, mixed> */
    private function berco(array $nicho = [], array $layout = []): array
    {
        return [
            'kind' => 'cradle', 'name' => 'Kit vinho e vela',
            'data' => [
                'cradle_type' => 'board_niche',
                'cradle_height_ratio' => 0.8,
                'cradle_layout' => [
                    'width_mm' => null, 'depth_mm' => null, 'margin_mm' => 10, 'spacing_mm' => 10, 'auto' => false,
                    'niches' => [[
                        'id' => 'a', 'name' => 'Vela', 'shape' => 'circle',
                        'width_mm' => 60, 'depth_mm' => 60, 'clearance_mm' => 5, 'x_mm' => 12.5, 'y_mm' => -3, ...$nicho,
                    ]],
                    ...$layout,
                ],
            ],
        ];
    }

    #[Test]
    public function o_berco_volta_como_foi_salvo(): void
    {
        // Null é "peça tirada" e ausente é "o material padrão": os dois sobrevivem.
        $corpo = $this->berco(['lining_material_id' => null]);
        $this->postJson('/api/cradle-presets', $corpo)->assertCreated();

        $data = $this->getJson('/api/cradle-presets')->assertOk()->assertJsonCount(1, 'data')->json('data.0.data');

        $this->assertEquals($corpo['data'], $data);
        $this->assertArrayHasKey('lining_material_id', $data['cradle_layout']['niches'][0]);
        $this->assertArrayNotHasKey('board_material_id', $data['cradle_layout']['niches'][0]);
    }

    #[Test]
    public function o_produto_e_criado_substituido_e_apagado(): void
    {
        $id = $this->postJson('/api/cradle-presets', $this->produto())->assertCreated()->json('data.id');

        $this->putJson("/api/cradle-presets/{$id}", $this->produto(data: ['width_mm' => 70]))
            ->assertOk()->assertJsonPath('data.data.width_mm', 70);

        $this->deleteJson("/api/cradle-presets/{$id}")->assertOk();
        $this->assertDatabaseCount('cradle_presets', 0);
    }

    #[Test]
    public function o_nome_nao_se_repete_no_mesmo_tipo(): void
    {
        $this->postJson('/api/cradle-presets', $this->produto('Kit vinho e vela'))->assertCreated();
        $this->postJson('/api/cradle-presets', $this->produto('Kit vinho e vela'))
            ->assertUnprocessable()->assertJsonValidationErrors('name');

        // Um produto e um berço podem ter o mesmo nome.
        $this->postJson('/api/cradle-presets', $this->berco())->assertCreated();
    }

    #[Test]
    public function o_que_nao_e_um_item_valido_e_recusado(): void
    {
        $this->postJson('/api/cradle-presets', [...$this->produto(), 'kind' => 'caixa'])->assertJsonValidationErrors('kind');
        $this->postJson('/api/cradle-presets', $this->produto(data: ['width_mm' => 0]))->assertJsonValidationErrors('data.width_mm');
        $this->postJson('/api/cradle-presets', $this->berco(layout: ['niches' => []]))->assertJsonValidationErrors('data.cradle_layout.niches');

        $grade = $this->berco();
        $grade['data']['cradle_type'] = 'divider_grid';
        $this->postJson('/api/cradle-presets', $grade)->assertJsonValidationErrors('data.cradle_type');
    }

    #[Test]
    public function uma_empresa_nao_alcanca_a_biblioteca_da_outra(): void
    {
        $id = $this->postJson('/api/cradle-presets', $this->produto())->assertCreated()->json('data.id');
        $meu = Material::factory()->create(['tenant_id' => $this->empresa->id]);
        $this->postJson('/api/cradle-presets', $this->berco(['board_material_id' => $meu->id]))->assertCreated();

        $outra = Tenant::factory()->completo()->create();
        $this->actingAs(User::factory()->create(['tenant_id' => $outra->id, 'role' => UserRole::Admin]));

        $this->getJson('/api/cradle-presets')->assertOk()->assertJsonCount(0, 'data');
        $this->putJson("/api/cradle-presets/{$id}", $this->produto('Meu agora'))->assertNotFound();
        $this->deleteJson("/api/cradle-presets/{$id}")->assertNotFound();

        // O mesmo nome é livre na outra, e o material da primeira não entra.
        $this->postJson('/api/cradle-presets', $this->produto())->assertCreated();
        $this->postJson('/api/cradle-presets', $this->berco(['board_material_id' => $meu->id]))
            ->assertJsonValidationErrors('data.cradle_layout.niches.0.board_material_id');

        $this->assertSame(3, CradlePreset::query()->semEscopoDeTenant()->count());
    }
}
