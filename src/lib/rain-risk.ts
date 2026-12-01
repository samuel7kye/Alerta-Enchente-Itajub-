export function riscoPorChuva(volumeMm: number | undefined) {
  if (volumeMm === undefined || !Number.isFinite(volumeMm) || volumeMm < 0) {
    return { cor: undefined, rotulo: 'Risco por chuva indisponível' } as const;
  }
  if (volumeMm >= 30) return { cor: 'vermelho', rotulo: 'Potencial de alagamento elevado' } as const;
  if (volumeMm >= 20) return { cor: 'atencao', rotulo: 'Atenção para alagamentos' } as const;
  return { cor: 'normal', rotulo: 'Potencial de alagamento baixo pela chuva' } as const;
}
