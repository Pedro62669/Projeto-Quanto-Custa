<?php

declare(strict_types=1);

namespace Tests\Feature;

use App\Enums\UserRole;
use App\Models\CostSetting;
use App\Models\Material;
use App\Models\Tenant;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use PHPUnit\Framework\Attributes\Test;
use Tests\TestCase;

/** Os padrões de fabricação: de quem são, quem grava, e o que não deixam mudar. */
class SheetDefaultTest extends TestCase
{
    use RefreshDatabase;

    private const ROTA = '/api/admin/sheet-defaults/rigid_telescopic';

    private Tenant $empresa;

    protected function setUp(): void
    {
        parent::setUp();

        $this->empresa = $this->entraComo();
    }

    private function entraComo(UserRole $papel = UserRole::Admin, ?Tenant $empresa = null): Tenant
    {
        $nova = $empresa === null;
        $empresa ??= Tenant::factory()->completo()->create();

        // Entra antes de criar: o cadastro vai para a empresa de quem está logado.
        $usuario = User::factory()->make(['role' => $papel]);
        $usuario->forceFill(['tenant_id' => $empresa->id])->saveQuietly();
        $this->actingAs($usuario);

        if ($nova) {
            CostSetting::factory()->create(['tenant_id' => $empresa->id]);
        }

        return $empresa;
    }

    /** @return array<string, mixed> */
    private function padroes(): array
    {
        return $this->getJson('/api/pricing/parameters')->assertOk()->json('data.sheet_defaults');
    }

    #[Test]
    public function o_padrao_volta_com_os_parametros_e_e_um_por_modelo(): void
    {
        $this->assertSame([], $this->padroes());

        $this->putJson(self::ROTA, ['params' => ['base_wrap_margin_mm' => 18, 'base_cut' => 2]])->assertOk();
        $this->putJson(self::ROTA, ['params' => ['base_wrap_margin_mm' => 20, 'lid_extra_mm' => 0, 'lid_cut' => null]])->assertOk();
        $this->putJson('/api/admin/sheet-defaults/rigid_basket', ['params' => ['base_wrap' => 'single']])->assertOk();

        // O segundo substitui o primeiro. Zero é escolha; nulo, não.
        $this->assertEquals([
            'rigid_telescopic' => ['base_wrap_margin_mm' => 20, 'lid_extra_mm' => 0],
            'rigid_basket' => ['base_wrap' => 'single'],
        ], $this->padroes());

        $this->deleteJson(self::ROTA)->assertOk();
        $this->assertSame(['rigid_basket'], array_keys($this->padroes()));
    }

    #[Test]
    public function so_o_administrador_grava_e_todos_da_empresa_usam(): void
    {
        $this->putJson(self::ROTA, ['params' => ['base_cut' => 2]])->assertOk();

        $this->entraComo(UserRole::User, $this->empresa);
        $this->assertSame(['rigid_telescopic' => ['base_cut' => 2]], $this->padroes());
        $this->putJson(self::ROTA, ['params' => ['base_cut' => 1]])->assertForbidden();
        $this->deleteJson(self::ROTA)->assertForbidden();
    }

    #[Test]
    public function uma_empresa_nao_ve_nem_apaga_o_padrao_da_outra(): void
    {
        $this->putJson(self::ROTA, ['params' => ['base_cut' => 2]])->assertOk();

        $this->entraComo();
        $this->assertSame([], $this->padroes());
        $this->deleteJson(self::ROTA)->assertOk();
        $this->putJson(self::ROTA, ['params' => ['base_cut' => 1]])->assertOk();

        $this->entraComo(UserRole::Admin, $this->empresa);
        $this->assertSame(['rigid_telescopic' => ['base_cut' => 2]], $this->padroes());
    }

    #[Test]
    public function recusa_o_que_nao_e_padrao(): void
    {
        // Medida da caixa, material, nome errado e valor fora da faixa.
        foreach ([['collar_length_mm' => 90], ['materials' => []], ['margem' => 5], ['base_cut' => 4], ['lid_extra_mm' => -1], []] as $errado) {
            $this->putJson(self::ROTA, ['params' => $errado])->assertUnprocessable();
        }

        // Caixa americana não tem ficha por folha, e o último modelo não existe.
        $this->putJson('/api/admin/sheet-defaults/rsc', ['params' => ['base_cut' => 2]])->assertNotFound();
        $this->putJson('/api/admin/sheet-defaults/xx', ['params' => ['base_cut' => 2]])->assertNotFound();
    }

    #[Test]
    public function mudar_o_padrao_nao_mexe_em_orcamento_nenhum(): void
    {
        $material = Material::factory()->create(['tenant_id' => $this->empresa->id, 'sheet_width_mm' => 800, 'sheet_length_mm' => 1000]);
        $spec = [
            'material_id' => $material->id, 'box_model' => 'rigid_telescopic', 'client_name' => 'Ana',
            'width_mm' => 200, 'height_mm' => 60, 'depth_mm' => 150, 'quantity' => 100,
        ];
        $id = $this->postJson('/api/quotes', $spec)->assertCreated()->json('data.id');
        $antes = $this->getJson("/api/quotes/{$id}")->json('data');

        $this->putJson(self::ROTA, ['params' => ['base_cut' => 2, 'lid_extra_mm' => 40]])->assertOk();

        $this->assertSame($antes, $this->getJson("/api/quotes/{$id}")->json('data'));
    }

    #[Test]
    public function a_folga_escolhida_muda_a_tampa_automatica(): void
    {
        $material = Material::factory()->create(['tenant_id' => $this->empresa->id]);
        $tampa = fn (array $o): float => (float) $this->postJson('/api/quotes/simulate', [
            'material_id' => $material->id, 'box_model' => 'rigid_telescopic',
            'width_mm' => 200, 'height_mm' => 60, 'depth_mm' => 150, 'quantity' => 100, ...$o,
        ])->assertOk()->json('data.lid_width_mm');

        $this->assertSame(205.0, $tampa([]));
        $this->assertSame(212.0, $tampa(['sheet_params' => ['lid_extra_mm' => 12]]));
        // Quem digitou a tampa manda nela.
        $this->assertSame(230.0, $tampa(['sheet_params' => ['lid_extra_mm' => 12], 'lid_width_mm' => 230]));
    }
}
