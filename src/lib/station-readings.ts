import { prisma } from '@/lib/prisma';
import { ANA_SAPUCAI_ID, CEMADEN_PLUVIOMETROS } from '@/lib/station-sync';
import { PRAZO_LEITURA_MS } from '@/lib/freshness';
import type { LeituraPonto, MedicaoEstacao } from '@/types';

const RAIO_PLUVIOMETRO_KM = 5;
const PONTOS_SAPUCAI = new Set(['centro-sapucai', 'varginha', 'ponte-alta']);

export async function buscarLeiturasDosPontos(
  pontos: { id: string; bairro: string; latitude: number; longitude: number }[]
): Promise<Record<string, LeituraPonto>> {
  if (!pontos.length) return {};
  const agora = new Date();
  const estacoes = await prisma.policiaCivilStation.findMany({
    where: { ativo: true, id: { in: [...CEMADEN_PLUVIOMETROS, ANA_SAPUCAI_ID] } },
    select: {
      id: true, nome: true, latitude: true, longitude: true,
      bairro: { select: { nome: true } },
      weatherData: {
        where: {
          coletadoEm: { gt: new Date(agora.getTime() - PRAZO_LEITURA_MS), lte: agora },
          OR: [
            { fonte: 'CEMADEN', stationId: { in: CEMADEN_PLUVIOMETROS }, precipitacaoMm: { gte: 0, lt: Number.MAX_VALUE } },
            { fonte: 'ANA', stationId: ANA_SAPUCAI_ID, nivelRioCm: { gte: 0, lt: Number.MAX_VALUE } },
          ],
        },
        orderBy: [{ coletadoEm: 'desc' }, { createdAt: 'desc' }, { id: 'desc' }],
        take: 1,
        select: { coletadoEm: true, precipitacaoMm: true, nivelRioCm: true, fonte: true },
      },
    },
  });

  function medicao(estacao: (typeof estacoes)[number], valor: number, referencia: boolean): MedicaoEstacao {
    const leitura = estacao.weatherData[0];
    return {
      estacao: estacao.nome,
      fonte: leitura.fonte,
      coletadoEm: leitura.coletadoEm.toISOString(),
      valor,
      desatualizada: false,
      referencia,
    };
  }

  const pluviometros = estacoes.filter(estacao => estacao.weatherData[0]?.fonte === 'CEMADEN');
  const ana = estacoes.find(estacao => estacao.id === ANA_SAPUCAI_ID);
  const nivelAna = ana?.weatherData[0]?.nivelRioCm;
  const resultado: Record<string, LeituraPonto> = Object.create(null);

  for (const ponto of pontos) {
    const maisProximo = pluviometros
      .map(estacao => ({
        estacao,
        distancia: 111.2 * Math.hypot(
          estacao.latitude - ponto.latitude,
          (estacao.longitude - ponto.longitude) * Math.cos(ponto.latitude * Math.PI / 180),
        ),
      }))
      .filter(({ distancia }) => distancia <= RAIO_PLUVIOMETRO_KM)
      .sort((a, b) => a.distancia - b.distancia)[0]?.estacao;
    const chuva = maisProximo && medicao(
      maisProximo, maisProximo.weatherData[0].precipitacaoMm, maisProximo.bairro.nome !== ponto.bairro,
    );
    const nivel = ana && nivelAna != null && PONTOS_SAPUCAI.has(ponto.id)
      ? medicao(ana, nivelAna, true)
      : undefined;
    if (chuva || nivel) resultado[ponto.id] = { chuva, nivel };
  }
  return resultado;
}
