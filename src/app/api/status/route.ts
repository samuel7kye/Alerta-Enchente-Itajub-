import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { buscarLeiturasDosPontos } from '@/lib/station-readings';
import { sincronizarEstacoes } from '@/lib/station-sync';
import { PRAZO_AVISOS_MS } from '@/lib/freshness';

export const dynamic = 'force-dynamic';

export async function GET() {
  const agora = new Date();
  const [pontos, alertas, relatos] = await Promise.all([
    prisma.ponto.findMany({ orderBy: { bairro: 'asc' } }),
    prisma.alerta.findMany({
      where: { ts: { gte: new Date(agora.getTime() - PRAZO_AVISOS_MS), lte: agora } },
      orderBy: { ts: 'desc' },
      take: 30,
    }),
    prisma.relato.findMany({
      orderBy: { ts: 'desc' },
      take: 30,
      select: { id: true, bairro: true, tipo: true, descricao: true, ts: true },
    }),
    sincronizarEstacoes(true).catch(error => console.error('[ESTAÇÕES] Falha ao gravar coletas:', error)),
  ]);

  const leiturasPorPonto = await buscarLeiturasDosPontos(pontos);
  return NextResponse.json(
    { pontos, alertas, relatos, leiturasPorPonto },
    { headers: { 'Cache-Control': 'no-store' } }
  );
}
