export function round(value: number, precision: number): number {
  if (!Number.isFinite(value)) return value;

  const sinal = value < 0 ? -1 : 1;
  const abs = Math.abs(value);

  // Números muito grandes/pequenos já vêm em notação exponencial e
  // quebrariam a concatenação; nesses casos o método aritmético basta.
  if (abs.toString().includes("e")) {
    const factor = 10 ** precision;
    return Math.round(value * factor) / factor;
  }

  const deslocado = Number(`${abs}e${precision}`);

  // Math.round arredonda 0,5 para cima; com o sinal aplicado por fora, o
  // resultado é "meio para longe do zero", igual ao PHP.
  return sinal * Number(`${Math.round(deslocado)}e${-precision}`);
}
