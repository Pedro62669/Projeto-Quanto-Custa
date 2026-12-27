<?php

declare(strict_types=1);

namespace Tests\Unit;

use App\Services\Pricing\ElevationPlatePieces;
use PHPUnit\Framework\Attributes\Test;
use PHPUnit\Framework\TestCase;

/** P1 a P4 dos documentos, numa caixa de 20 × 15 cm. */
class ElevationPlatePiecesTest extends TestCase
{
    /** @return list<array{float, float}> */
    private function pecas(array $params): array
    {
        return array_map(
            fn (array $p) => [$p['length_mm'], $p['width_mm']],
            ElevationPlatePieces::pieces(200.0, 150.0, $params),
        );
    }

    #[Test]
    public function sem_reducao_vale_a_medida_digitada(): void
    {
        $this->assertEquals([[150, 100], [180, 130]], $this->pecas(['plate_length_mm' => 150, 'plate_width_mm' => 100]));
    }

    #[Test]
    public function com_reducao_a_placa_e_a_caixa_menos_ela(): void
    {
        $this->assertEquals([[195, 145], [215, 165]], $this->pecas([
            'plate_length_mm' => 150, 'plate_width_mm' => 100, 'plate_reduction_mm' => 5, 'plate_wrap_margin_mm' => 10,
        ]));
    }

    #[Test]
    public function sem_medida_nao_ha_placa(): void
    {
        $this->assertSame([], $this->pecas([]));
        $this->assertSame([], $this->pecas(['plate_length_mm' => 150]));
    }

    #[Test]
    public function reducao_maior_que_a_caixa_e_recusada(): void
    {
        $this->expectException(\DomainException::class);
        $this->pecas(['plate_reduction_mm' => 150]);
    }
}
