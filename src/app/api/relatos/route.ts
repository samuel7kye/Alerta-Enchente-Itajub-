import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { sanitizeText, generateId } from '@/lib/utils';

export const dynamic = 'force-dynamic';

export async function POST(request: Request) {
  try {
    const body = await request.json().catch(() => null);
    if (!body || typeof body !== 'object' || Array.isArray(body) ||
        Object.keys(body).some(campo => !['bairro', 'tipo', 'descricao'].includes(campo))) {
      return NextResponse.json({ error: 'Envie apenas bairro, tipo e descrição em texto.' }, { status: 400 });
    }
    const bairro = sanitizeText(body.bairro, 80);
    const tipo = sanitizeText(body.tipo, 80);
    const descricao = sanitizeText(body.descricao, 400);

    if (!bairro || !tipo || !descricao) {
      return NextResponse.json({ error: 'Informe bairro, tipo e descrição.' }, { status: 400 });
    }

    const rec = await prisma.relato.create({
      data: {
        id: generateId(),
        bairro,
        tipo,
        descricao,
        ts: new Date(),
      },
      select: { id: true, bairro: true, tipo: true, descricao: true, ts: true },
    });

    return NextResponse.json(rec, { status: 201 });
  } catch (err) {
    console.error(err);
    return NextResponse.json({ error: 'Erro interno ao salvar o relato.' }, { status: 500 });
  }
}
