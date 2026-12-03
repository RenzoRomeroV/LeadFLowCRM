"use client";

import { use, useEffect } from "react";
import { useRouter } from "next/navigation";

/**
 * Account detail is now a Sheet opened from the Usuarios list, not its
 * own page — every action (ver/editar/inactivar/eliminar) opens the
 * same right-side panel there. This route survives only so an old
 * bookmark or shared link still lands on the right account.
 */
export default function SuperAdminAccountRedirect({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const router = useRouter();

  useEffect(() => {
    router.replace(`/superadmin?open=${encodeURIComponent(id)}`);
  }, [id, router]);

  return null;
}
