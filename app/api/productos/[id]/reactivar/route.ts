import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { sql } from "@/lib/db";
import { NextResponse } from "next/server";
import { mensajeError } from '@/lib/errores';

// Deshace el soft-delete de /eliminar: activo = true. Solo admin.
export async function POST(_request: Request, context: { params: Promise<{ id: string }> }) {
  const session = await getServerSession(authOptions);
  if (!session) return NextResponse.json({ error: "No autorizado" }, { status: 401 });
  if (session.user.rol !== "admin") {
    return NextResponse.json({ error: "Solo administradores pueden reactivar un producto" }, { status: 403 });
  }
  try {
    const pid = parseInt((await context.params).id, 10);
    const [row] = await sql`
      UPDATE productos SET activo = true, updated_at = NOW()
      WHERE id = ${pid} AND activo = false AND empresa_id = ANY(${session.user.empresas})
      RETURNING id
    `;
    if (!row) return NextResponse.json({ error: "Producto no encontrado o ya está activo" }, { status: 404 });
    return NextResponse.json({ message: "Producto reactivado" });
  } catch (error) {
    console.error("POST /api/productos/[id]/reactivar error:", error);
    return NextResponse.json({ error: mensajeError(error) }, { status: 500 });
  }
}
