<?php

declare(strict_types=1);

namespace Tests\Unit;

use App\Enums\BoxModel;
use App\Services\Production\BoardDrawing;
use PHPUnit\Framework\Attributes\Test;
use PHPUnit\Framework\TestCase;

/**
 * O exemplo dos documentos: 15 × 10 × 5 cm em papelão de 0,17 cm. A parede vira
 * 15,34 nos cortes 1 e 3, e 15,17 no corte 2.
 */
class BoardDrawingTest extends TestCase
{
    /** @return list<float> As medidas com a espessura somada. */
    private function compensadas(array $desenho): array
    {
        return array_values(array_map(
            fn (array $m) => $m['mm'], array_filter($desenho['measures'], fn (array $m) => $m['compensated']),
        ));
    }

    #[Test]
    public function os_cortes_1_e_3_somam_a_espessura_duas_vezes(): void
    {
        $um = BoardDrawing::board('Base', 1, 150.0, 100.0, 50.0, 1.7);
        $this->assertSame([153.4, 153.4], $this->compensadas($um));
        $this->assertSame([250.0, 200.0], [$um['width_mm'], $um['height_mm']]);

        $tres = BoardDrawing::board('Base', 3, 150.0, 100.0, 50.0, 1.7);
        $this->assertSame([153.4, 153.4], $this->compensadas($tres));
        $this->assertSame([350.0, 200.0], [$tres['width_mm'], $tres['height_mm']]);
    }

    #[Test]
    public function o_corte_2_soma_uma_vez_e_so_na_tampa_alonga_a_ultima_parede(): void
    {
        // Como no gaveteiro do documento: fundo 15 × 5 e paredes de 10.
        $fora = BoardDrawing::board('Gaveteiro', 2, 150.0, 50.0, 100.0, 1.7, ultimaParede: true);
        $this->assertSame([151.7, 101.7, 101.7], $this->compensadas($fora));
        $this->assertSame(401.7, $fora['width_mm']);

        $base = BoardDrawing::board('Base', 2, 150.0, 100.0, 50.0, 1.7);
        $this->assertSame([51.7, 51.7], $this->compensadas($base));
        $this->assertSame(500.0, $base['width_mm']);
    }

    #[Test]
    public function desligada_ou_sem_espessura_as_medidas_sao_as_da_caixa(): void
    {
        $caixa = ['width' => 200.0, 'depth' => 150.0, 'height' => 60.0];
        $faz = fn (float $t, array $p) => BoardDrawing::forBox(BoxModel::RigidBasket, $caixa, null, null, ['base_board' => $t], $p)[0];

        $this->assertNotSame([], $this->compensadas($faz(1.9, [])));
        foreach ([$faz(1.9, ['thickness_compensation' => 0]), $faz(0.0, [])] as $desenho) {
            $this->assertSame([], $this->compensadas($desenho));
            $this->assertSame([], $desenho['cuts']);
        }
    }

    #[Test]
    public function cada_caixa_desenha_as_placas_que_tem(): void
    {
        $caixa = ['width' => 200.0, 'depth' => 150.0, 'height' => 60.0];
        $tampa = ['width' => 200.0, 'depth' => 150.0, 'height' => 30.0];
        $nomes = fn (BoxModel $m, ?array $lid, array $placas, ?float $c = null) => array_column(
            BoardDrawing::forBox($m, $caixa, $lid, $c, array_fill_keys($placas, 1.9), []), 'name',
        );

        $this->assertSame(['Gaveta', 'Gaveteiro'], $nomes(BoxModel::Drawer, null, ['base_board', 'lid_board']));
        $this->assertSame(['Base', 'Tampa', 'Colarinho'], $nomes(BoxModel::RigidCollar, $tampa, ['base_board', 'lid_board', 'collar_board'], 80.0));
        // Peça tirada da caixa não é desenhada; redonda não tem placa a vincar.
        $this->assertSame(['Tampa'], $nomes(BoxModel::RigidTelescopic, $tampa, ['lid_board']));
        $this->assertSame([], $nomes(BoxModel::Tube, $tampa, ['base_disc_board']));

        // O gaveteiro usa G1, G2 e G3: 207 × 65 de fundo e 156 de parede, no corte 3.
        $fora = BoardDrawing::forBox(BoxModel::Drawer, $caixa, null, null, ['lid_board' => 0.0], [])[0];
        $this->assertSame([337.0, 377.0], [$fora['width_mm'], $fora['height_mm']]);
    }
}
