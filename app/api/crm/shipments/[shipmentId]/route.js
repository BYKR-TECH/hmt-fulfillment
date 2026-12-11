import { NextResponse } from 'next/server';
import { updateShipmentTracking } from '@/lib/crm/data';

export async function PATCH(request, { params }) {
  const { shipmentId } = await params;
  let payload;
  try {
    payload = await request.json();
  } catch {
    return NextResponse.json({ ok: false, error: 'Invalid request body.' }, { status: 400 });
  }
  const result = await updateShipmentTracking(shipmentId, payload);
  return NextResponse.json(result, { status: result.ok ? 200 : 400 });
}
