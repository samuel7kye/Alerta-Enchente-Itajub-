export const PRAZO_LEITURA_MS = 2 * 60 * 60 * 1000;
export const PRAZO_AVISOS_MS = 7 * 24 * 60 * 60 * 1000;

export function leituraRecente(coletadoEm: string, agora: number): boolean {
  const idade = agora - Date.parse(coletadoEm);
  return idade >= 0 && idade < PRAZO_LEITURA_MS;
}
