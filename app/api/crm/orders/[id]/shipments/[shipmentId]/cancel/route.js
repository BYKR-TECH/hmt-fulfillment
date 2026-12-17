import { NextResponse } from 'next/server';
import { cancelCourierShipment } from '@/lib/crm/data';

export async function POST(request, { params }) {
  const { id, shipmentId } = await params;
  const body = await request.json().catch(() => ({}));
  const result = await cancelCourierShipment(id, shipmentId, { opsOnly: body?.scope === 'ops' });
  return NextResponse.json(result, { status: result.ok ? 200 : 400 });
}
