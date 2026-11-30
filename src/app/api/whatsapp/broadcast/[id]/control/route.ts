import { after, NextResponse } from 'next/server';

import { isUuid } from '@/lib/api/v1/pagination';
import { requireRole, toErrorResponse } from '@/lib/auth/account';
import { supabaseServiceRole } from '@/lib/supabase/admin';
import { startQueuePass } from '@/lib/whatsapp/start-broadcast-queue';

export const maxDuration = 60;

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { supabase, accountId } = await requireRole('agent');
    const { id } = await params;
    if (!isUuid(id)) return NextResponse.json({ error: 'Invalid broadcast ID' }, { status: 400 });
    const body = await request.json().catch(() => null);
    const action = body?.action;
    if (action !== 'pause' && action !== 'resume' && action !== 'cancel' && action !== 'delete') {
      return NextResponse.json({ error: 'Unknown broadcast action' }, { status: 400 });
    }

    const admin = supabaseServiceRole();
    const { data: state, error } = await admin.rpc('control_broadcast_delivery', {
      p_account_id: accountId, p_broadcast_id: id, p_action: action,
    });
    if (error) throw error;
    if (state === 'not_found') return NextResponse.json({ error: 'Broadcast not found' }, { status: 404 });
    if (state === 'invalid_status') {
      return NextResponse.json({ error: 'This action is unavailable for the current broadcast status' }, { status: 409 });
    }

    if (action === 'delete') {
      // The stop is already committed. Deleting in a separate transaction
      // lets the worker finish writing the outcome of any in-flight send.
      const { data, error: deleteError } = await supabase.from('broadcasts').delete()
        .eq('id', id).eq('account_id', accountId).eq('status', 'cancelled').select('id');
      if (deleteError) throw deleteError;
      if (!data?.length) return NextResponse.json({ error: 'Broadcast not found' }, { status: 404 });
      return NextResponse.json({ deleted: true });
    }

    if (action === 'resume') after(() => startQueuePass(admin, id));
    return NextResponse.json({ status: state });
  } catch (error) {
    return toErrorResponse(error);
  }
}
