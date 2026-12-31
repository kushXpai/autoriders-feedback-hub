// api/_lib/roles.ts
// Files under a folder starting with "_" are not exposed by Vercel as endpoints.

// Roles not listed here (user, vendor_admin, customer) rank 0.
const RANK: Record<string, number> = { superadmin: 3, admin: 2, manager: 1 };

/**
 * Whether a caller may reset the password of, or delete, the target user.
 * - superadmin: anyone
 * - admin: anyone except a superadmin
 * - manager: only users ranked below manager
 * `supabaseAdmin` must be a service-role client so RLS cannot hide the target's role.
 */
export async function canManageUser(
  supabaseAdmin: any,
  callerRole: string,
  targetUserId: string
): Promise<boolean> {
  const { data, error } = await supabaseAdmin
    .from('user_roles')
    .select('role')
    .eq('user_id', targetUserId);

  // Fail closed: if the target's role can't be read, refuse.
  if (error) throw new Error(`Failed to check target role: ${error.message}`);

  const targetRank = Math.max(0, ...(data ?? []).map((r: { role: string }) => RANK[r.role] ?? 0));

  if (callerRole === 'superadmin') return true;
  if (callerRole === 'admin') return targetRank <= RANK.admin;
  if (callerRole === 'manager') return targetRank < RANK.manager;
  return false;
}
