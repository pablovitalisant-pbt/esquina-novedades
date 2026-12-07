import { getServerSession } from 'next-auth';
import { authOptions } from '@/lib/auth';
import { redirect } from 'next/navigation';
import { banderas } from '@/lib/flags';
import { PosPage } from './client_page';

export default async function PosRoute() {
  const session = await getServerSession(authOptions);
  if (!session) redirect('/login');
  const rol = session.user.rol;
  if (rol !== 'admin' && rol !== 'vendedor') redirect('/dashboard');
  if (banderas['pos-v1'] !== true) redirect('/notas-venta');
  return <PosPage session={session} />;
}
