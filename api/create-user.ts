// api/create-user.ts
import type { VercelRequest, VercelResponse } from '@vercel/node';
import { createClient } from '@supabase/supabase-js';

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  try {
    const authHeader = req.headers.authorization;
    if (!authHeader) {
      return res.status(401).json({ error: 'No auth header' });
    }

    const supabaseClient = createClient(
      process.env.VITE_SUPABASE_URL!,
      process.env.VITE_SUPABASE_ANON_KEY!,
      { global: { headers: { Authorization: authHeader } } }
    );

    const { data: { user } } = await supabaseClient.auth.getUser();
    if (!user) {
      return res.status(401).json({ error: 'Unauthorized' });
    }

    const {
      name,
      email,
      phone,
      employee_id,
      expat_type,
      allocated_car,
      car_registration_number,
      start_date,
      end_date,
      is_active,
    } = req.body;

    if (!name || !email) {
      return res.status(400).json({ error: 'Name and email are required' });
    }

    // Use phone as default password; fall back to a placeholder if phone is absent.
    // Supabase requires a password of at least 6 characters.
    const password = (phone ?? '').trim();
    if (password.length < 6) {
      return res.status(400).json({ error: 'Phone number is required and must be at least 6 characters (used as initial password)' });
    }

    const supabaseAdmin = createClient(
      process.env.SUPABASE_URL!,
      process.env.SUPABASE_SERVICE_ROLE_KEY!,
      { auth: { autoRefreshToken: false, persistSession: false } }
    );

    const { data: authData, error: authError } = await supabaseAdmin.auth.admin.createUser({
      email,
      password,
      email_confirm: true,
      user_metadata: { name },
    });

    if (authError) throw authError;

    const userId = authData.user?.id;
    if (!userId) throw new Error('No user ID returned from auth');

    const { error: roleError } = await supabaseAdmin
      .from('user_roles')
      .insert({ user_id: userId, role: 'customer' });

    if (roleError) {
      await supabaseAdmin.auth.admin.deleteUser(userId);
      throw new Error(`Failed to assign role: ${roleError.message}`);
    }

    const { data: customer, error: customerError } = await supabaseAdmin
      .from('customers')
      .insert({
        name,
        email,
        phone: phone || null,
        employee_id,
        expat_type,
        allocated_car: allocated_car || null,
        car_registration_number: car_registration_number || null,
        start_date: start_date || null,
        end_date: end_date || null,
        is_active,
        user_id: userId,
      })
      .select()
      .single();

    if (customerError) {
      await supabaseAdmin.auth.admin.deleteUser(userId);
      throw new Error(`Failed to create customer record: ${customerError.message}`);
    }

    return res.status(200).json({ success: true, customer });

  } catch (err: any) {
    console.error('[create-user]', err.message);
    return res.status(500).json({ error: err.message });
  }
}
