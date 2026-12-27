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

/**
 * Caixa tampa solta com colarinho, de ponta a ponta.
 *
 * O motor já é coberto no teste unitário. Aqui o que importa é o caminho do
 * SEGUNDO revestimento: o forro do colarinho (veludo, camurça) entra pela
 * lista de materiais, é cobrado pelo preço dele, volta ao reabrir o orçamento
 * e chega à ficha técnica como uma folha própria para cortar.
 */
class CollarBoxTest extends TestCase
{
    use RefreshDatabase;

    private User $usuario;

    private Material $cinza;

    private Material $papel;

    private Material $camurca;

    protected function setUp(): void
    {
        parent::setUp();

        $empresa = Tenant::factory()->create();
        $this->usuario = User::factory()->create([
            'tenant_id' => $empresa->id,
            'role' => UserRole::Admin,
        ]);

        CostSetting::factory()->create(['tenant_id' => $empresa->id]);

        $this->cinza = Material::factory()->create([
            'tenant_id' => $empresa->id,
            'name' => 'Papelão cinza 1,9mm',
            'cost_per_unit' => 5.00,
            'thickness_mm' => 1.9,
        ]);

        $this->papel = Material::factory()->create([
            'tenant_id' => $empresa->id,
            'name' => 'Papel color plus',
            'type' => MaterialType::Paper,
            'cost_per_unit' => 22.50,
            'sheet_width_mm' => 660,
            'sheet_length_mm' => 960,
        ]);

        $this->camurca = Material::factory()->create([
            'tenant_id' => $empresa->id,
            'name' => 'Camurça bege',
            'type' => MaterialType::Paper,
            'cost_per_unit' => 48.00,
            'sheet_width_mm' => 1000,
            'sheet_length_mm' => 1400,
        ]);
    }

    /** @return array<string, mixed> */
    private function spec(array $overrides = []): array
    {
        return [
            'material_id' => $this->cinza->id,
            'box_model' => 'rigid_collar',
            'width_mm' => 100, 'height_mm' => 60, 'depth_mm' => 100,
            'quantity' => 50,
            'waste_percent' => 10,
            'production_minutes_per_unit' => 16,
            'profit_margin_percent' => 30,
            'pricing_mode' => 'markup',
            ...$overrides,
        ];
    }

    #[Test]
    public function o_forro_do_colarinho_e_cobrado_pelo_preco_dele(): void
    {
        $soPapel = $this->actingAs($this->usuario)
            ->postJson('/api/quotes/simulate', $this->spec([
                'components' => [['material_id' => $this->papel->id, 'role' => 'wrap']],
            ]))->assertOk();

        $comCamurca = $this->actingAs($this->usuario)
            ->postJson('/api/quotes/simulate', $this->spec([
                'components' => [
                    ['material_id' => $this->papel->id, 'role' => 'wrap'],
                    ['material_id' => $this->camurca->id, 'role' => 'collar_wrap'],
                ],
            ]))->assertOk();

        // O colarinho tem área própria nos dois casos — é a mesma caixa.
        $this->assertGreaterThan(0, $soPapel->json('data.collar_wrap_area_m2_per_unit'));
        $this->assertSame(
            $soPapel->json('data.collar_wrap_area_m2_per_unit'),
            $comCamurca->json('data.collar_wrap_area_m2_per_unit'),
        );

        // A camurça custa mais que o papel: o revestimento sobe, a estrutura não.
        $this->assertGreaterThan($soPapel->json('data.wrap_cost'), $comCamurca->json('data.wrap_cost'));
        $this->assertSame($soPapel->json('data.material_cost'), $comCamurca->json('data.material_cost'));
    }

    #[Test]
    public function o_forro_do_colarinho_volta_ao_reabrir_o_orcamento(): void
    {
        $criado = $this->actingAs($this->usuario)
            ->postJson('/api/quotes', $this->spec([
                'client_name' => 'Ana Presentes',
                'components' => [
                    ['material_id' => $this->papel->id, 'role' => 'wrap'],
                    ['material_id' => $this->camurca->id, 'role' => 'collar_wrap'],
                ],
            ]))->assertCreated();

        $componentes = collect($this->actingAs($this->usuario)
            ->getJson('/api/quotes/'.$criado->json('data.id'))
            ->assertOk()
            ->json('data.components'));

        // Sem isto, reabrir o orçamento perderia a camurça e recalcularia o
        // colarinho com o papel da caixa — um preço diferente do aprovado.
        $this->assertSame(
            $this->camurca->id,
            $componentes->firstWhere('role', 'collar_wrap')['material_id'] ?? null,
        );
    }

    #[Test]
    public function a_ficha_antiga_corta_o_colarinho_como_foi_vendido(): void
    {
        $criado = $this->actingAs($this->usuario)
            ->postJson('/api/quotes', $this->spec([
                'client_name' => 'Ana Presentes',
                'components' => [
                    ['material_id' => $this->papel->id, 'role' => 'wrap'],
                    ['material_id' => $this->camurca->id, 'role' => 'collar_wrap'],
                ],
            ]))->assertCreated();

        $quote = Quote::query()->findOrFail($criado->json('data.id'));

        /*
         * Vendida ANTES da cobrança por folha: sem as linhas no snapshot, e com
         * a tampa de então. As medidas gravadas são o vão dentro do colarinho.
         */
        $snapshot = $quote->pricing_snapshot;
        unset($snapshot['breakdown']['sheet_lines'], $snapshot['sheet_materials']);
        $snapshot['breakdown'] = [
            ...$snapshot['breakdown'],
            'lid_width_mm' => 107.8, 'lid_depth_mm' => 107.8, 'lid_height_mm' => 32.85,
        ];
        $quote->forceFill(['pricing_snapshot' => $snapshot])->save();

        $ficha = $this->actingAs($this->usuario)
            ->getJson("/api/quotes/{$quote->id}/technical-sheet")
            ->assertOk();

        /*
         * As folhas do colarinho são as que o motor cobrou:
         *   colarinho por fora = 100 + 2×1,9 = 103,8 (nos dois eixos)
         *   altura do colarinho = até o teto: 60 + 1,9 = 61,9
         *   paredes: 2×(103,8 + 103,8) + 15 = 430,2 por 2×61,9 + 1,9 = 125,7
         *   fundo:   100 × 100
         */
        $folhas = collect($ficha->json('data.cut_template.collar_wrap'));
        $paredes = $folhas->firstWhere('name', 'Revestimento das paredes do colarinho');
        $fundo = $folhas->firstWhere('name', 'Forro do fundo do colarinho');

        $this->assertSame(430.2, $paredes['width_mm']);
        $this->assertSame(125.7, $paredes['height_mm']);
        $this->assertSame(100, $fundo['width_mm']);

        $this->assertSame('Medidas internas', $ficha->json('data.specification.dimensions_label'));

        // O colarinho tem fundo e quatro paredes na estrutura.
        $estrutura = collect($ficha->json('data.cut_template.structure'));
        $this->assertNotNull($estrutura->firstWhere('name', 'Colarinho — fundo'));
        $this->assertSame(2, $estrutura->firstWhere('name', 'Colarinho — parede frente/trás')['quantity']);
        $this->assertSame(2, $estrutura->firstWhere('name', 'Colarinho — parede lateral')['quantity']);

        // E a lista de separação manda cortar, e não "1 unidade" de camurça.
        $separacao = collect($ficha->json('data.picking_list'));
        $this->assertNotNull($separacao->firstWhere('piece', 'Revestimento das paredes do colarinho'));
        $this->assertNull($separacao->firstWhere('piece', 'Camurça bege'));
    }

    #[Test]
    public function a_ficha_corta_o_colarinho_da_folha_da_camurca(): void
    {
        $id = $this->actingAs($this->usuario)
            ->postJson('/api/quotes', $this->spec([
                'client_name' => 'Ana Presentes',
                'components' => [
                    ['material_id' => $this->papel->id, 'role' => 'wrap'],
                    ['material_id' => $this->camurca->id, 'role' => 'collar_wrap'],
                ],
            ]))->assertCreated()->json('data.id');

        $ficha = $this->getJson("/api/quotes/{$id}/technical-sheet")->assertOk();

        // Colarinho automático: 60 + 60 − 2 × 1,9 = 116,2. Único: 95 + 232,4 + 15.
        $forro = collect($ficha->json('data.cut_template.collar_wrap'))->sole();
        $this->assertSame('Colarinho — revestimento único', $forro['name']);
        $this->assertSame(342.4, $forro['width_mm']);
        $this->assertSame('Camurça bege', $forro['material']);

        $this->assertContains('Camurça bege', collect($ficha->json('data.cutting_plan.by_material'))->pluck('material.name'));
        $this->assertSame('Medidas da base', $ficha->json('data.specification.dimensions_label'));

        $separacao = collect($ficha->json('data.picking_list'));
        $this->assertNotNull($separacao->firstWhere('piece', 'Colarinho — revestimento único'));
        $this->assertNull($separacao->firstWhere('piece', 'Camurça bege'));
    }

    #[Test]
    public function a_ficha_abre_com_a_tampa_mais_alta_que_a_base(): void
    {
        // O gabarito antigo leria 40 como o vão inteiro, e recusaria a tampa.
        foreach (['rigid_collar', 'rigid_neck'] as $modelo) {
            $id = $this->actingAs($this->usuario)
                ->postJson('/api/quotes', $this->spec([
                    'client_name' => 'Ana Presentes', 'box_model' => $modelo,
                    'height_mm' => 40, 'lid_height_mm' => 80,
                ]))->assertCreated()->json('data.id');

            $this->getJson("/api/quotes/{$id}/technical-sheet")->assertOk();
        }
    }

    #[Test]
    public function o_acetato_so_e_cobrado_com_material_escolhido(): void
    {
        $papel = [['material_id' => $this->papel->id, 'role' => 'wrap']];

        $id = $this->actingAs($this->usuario)
            ->postJson('/api/quotes', $this->spec([
                'client_name' => 'Ana Presentes', 'components' => $papel,
                'sheet_params' => ['collar_type' => 'acetate'],
            ]))->assertCreated()->json('data.id');

        // Cobrá-lo como papel seria um preço errado que parece certo.
        $avisos = implode(' ', $this->getJson("/api/quotes/{$id}/technical-sheet")->json('data.cutting_plan.warnings'));
        $this->assertStringContainsString('acetato do colarinho não tem material', $avisos);
        $this->assertStringNotContainsString('não tem revestimento escolhido', $avisos);

        $acetato = collect($this->postJson('/api/quotes/simulate', $this->spec([
            'components' => $papel,
            'sheet_params' => ['collar_type' => 'acetate', 'materials' => ['collar_acetate' => $this->camurca->id]],
        ]))->assertOk()->json('data.sheet_lines'))->firstWhere('key', 'collar_acetate');

        $this->assertTrue($acetato['priced']);
        $this->assertGreaterThan(0, $acetato['cost_per_box']);
    }

    #[Test]
    public function um_colarinho_que_nao_fecha_volta_com_a_explicacao(): void
    {
        $this->actingAs($this->usuario)
            ->postJson('/api/quotes/simulate', $this->spec(['collar_height_mm' => 50]))
            ->assertUnprocessable()
            ->assertJsonPath('message', fn (string $m) => str_contains($m, 'não passa da borda da base'));
    }

    #[Test]
    public function base_e_tampa_tem_a_mesma_secao(): void
    {
        $criado = $this->actingAs($this->usuario)
            ->postJson('/api/quotes', $this->spec(['client_name' => 'Ana Presentes']))
            ->assertCreated();

        $estrutura = collect($this->actingAs($this->usuario)
            ->getJson('/api/quotes/'.$criado->json('data.id').'/technical-sheet')
            ->json('data.cut_template.structure'));

        // É o que alinha as paredes com a caixa fechada. Sem altura informada, a
        // tampa nasce com a da base, e as duas peças saem iguais.
        $this->assertSame(
            $estrutura->firstWhere('name', 'Tampa — papelão')['width_mm'],
            $estrutura->firstWhere('name', 'Base — papelão')['width_mm'],
        );
        $this->assertSame(
            $estrutura->firstWhere('name', 'Tampa — papelão')['height_mm'],
            $estrutura->firstWhere('name', 'Base — papelão')['height_mm'],
        );
    }

    #[Test]
    public function as_alturas_do_colarinho_e_do_pescoco_voltam_ao_reabrir(): void
    {
        $colarinho = $this->actingAs($this->usuario)
            ->postJson('/api/quotes', $this->spec([
                'client_name' => 'Ana Presentes',
                'collar_height_mm' => 70,
                // Do outro modelo: não pode ser gravada aqui.
                'neck_height_mm' => 12,
            ]))->assertCreated();

        $pescoco = $this->actingAs($this->usuario)
            ->postJson('/api/quotes', $this->spec([
                'client_name' => 'Ana Presentes',
                'box_model' => 'rigid_neck',
                'neck_height_mm' => 12,
            ]))->assertCreated();

        $this->actingAs($this->usuario)
            ->getJson('/api/quotes/'.$colarinho->json('data.id'))
            ->assertJsonPath('data.specification.collar_height_mm', 70)
            ->assertJsonPath('data.specification.neck_height_mm', null);

        $this->actingAs($this->usuario)
            ->getJson('/api/quotes/'.$pescoco->json('data.id'))
            ->assertJsonPath('data.specification.neck_height_mm', 12)
            ->assertJsonPath('data.specification.collar_height_mm', null);
    }

    #[Test]
    public function a_ficha_do_pescoco_avisa_a_faixa_a_mostra(): void
    {
        $criado = $this->actingAs($this->usuario)
            ->postJson('/api/quotes', $this->spec([
                'client_name' => 'Ana Presentes',
                'box_model' => 'rigid_neck',
                'neck_height_mm' => 12,
            ]))->assertCreated();

        $ficha = fn () => $this->getJson('/api/quotes/'.$criado->json('data.id').'/technical-sheet')->assertOk();
        $avisa = fn ($f) => str_contains(implode(' ', $f->json('data.cut_template.notes')), '12 mm dele à mostra');

        $nova = $ficha();
        $this->assertTrue($avisa($nova));
        $this->assertSame('Medidas da base', $nova->json('data.specification.dimensions_label'));
        // Colarinho de 60 + 60 + 12 − 2 × 1,9 = 128,2: 95 + 2 × 128,2.
        $this->assertSame(351.4, collect($nova->json('data.cut_template.structure'))
            ->firstWhere('name', 'Colarinho — papelão')['width_mm']);

        // Vendida antes da cobrança por folha: segue a geometria de então.
        $quote = Quote::query()->findOrFail($criado->json('data.id'));
        $snapshot = $quote->pricing_snapshot;
        unset($snapshot['breakdown']['sheet_lines'], $snapshot['sheet_materials']);
        $snapshot['breakdown'] = [
            ...$snapshot['breakdown'],
            'lid_width_mm' => 107.8, 'lid_depth_mm' => 107.8, 'lid_height_mm' => 28.35,
        ];
        $quote->forceFill(['pricing_snapshot' => $snapshot])->save();

        $antiga = $ficha();
        $this->assertTrue($avisa($antiga));
        $this->assertSame('Medidas internas', $antiga->json('data.specification.dimensions_label'));
        $this->assertNotNull(collect($antiga->json('data.cut_template.structure'))->firstWhere('name', 'Colarinho — fundo'));
    }

    #[Test]
    public function a_ficha_antiga_da_redonda_corta_copos_e_discos(): void
    {
        $criado = $this->actingAs($this->usuario)
            ->postJson('/api/quotes', $this->spec([
                'client_name' => 'Ana Presentes',
                'box_model' => 'rigid_round_neck',
                'neck_height_mm' => 10, 'lid_height_mm' => 20,
                'components' => [
                    ['material_id' => $this->papel->id, 'role' => 'wrap'],
                    ['material_id' => $this->camurca->id, 'role' => 'collar_wrap'],
                ],
            ]))->assertCreated();

        // Vendido antes da cobrança por folha: sem as peças no snapshot.
        $quote = Quote::query()->findOrFail($criado->json('data.id'));
        $snapshot = $quote->pricing_snapshot;
        unset($snapshot['breakdown']['sheet_lines'], $snapshot['sheet_materials']);
        $quote->forceFill(['pricing_snapshot' => $snapshot])->save();

        $ficha = $this->actingAs($this->usuario)
            ->getJson('/api/quotes/'.$criado->json('data.id').'/technical-sheet')
            ->assertOk();

        $estrutura = collect($ficha->json('data.cut_template.structure'))->pluck('name');

        // Três copos: corpo enrolado e disco em cada peça.
        $this->assertContains('Base — corpo (enrolado)', $estrutura);
        $this->assertContains('Tampa — corpo (enrolado)', $estrutura);
        $this->assertContains('Colarinho — corpo (enrolado)', $estrutura);
        $this->assertTrue($estrutura->contains(fn ($n) => str_starts_with($n, 'Colarinho — fundo (disco Ø')));

        // A redonda não tem forro interno à parte: o aviso dele não aparece.
        $notas = $ficha->json('data.cut_template.notes');
        $this->assertEmpty(array_filter($notas, fn ($n) => str_contains($n, 'forro interno do fundo NÃO')));

        // E a altura do pescoço volta ao reabrir.
        $this->actingAs($this->usuario)
            ->getJson('/api/quotes/'.$criado->json('data.id'))
            ->assertJsonPath('data.specification.neck_height_mm', 10);
    }

    #[Test]
    public function a_redonda_com_pescoco_aceita_a_tampa_alta_e_avisa_da_faixa(): void
    {
        // Medindo a base, a altura da tampa não tira nada dela.
        $id = $this->actingAs($this->usuario)
            ->postJson('/api/quotes', $this->spec([
                'client_name' => 'Ana Presentes', 'box_model' => 'rigid_round_neck', 'lid_height_mm' => 70, 'neck_height_mm' => 12,
            ]))->assertCreated()->json('data.id');

        $ficha = $this->getJson("/api/quotes/{$id}/technical-sheet")->assertOk()
            ->assertJsonPath('data.specification.dimensions_label', 'Medidas da base');

        $this->assertContains('Colarinho — papelão', collect($ficha->json('data.cut_template.structure'))->pluck('name'));
        $this->assertStringContainsString('deixa 12 mm dele à mostra', implode(' ', $ficha->json('data.cut_template.notes')));
    }
}
