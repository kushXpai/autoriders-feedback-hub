import { supabase } from '@/supabase/client';

interface ResponseRow {
  assignment_id: number;
  question_id: number;
  score: number;
}

/**
 * Saves a feedback form and marks it submitted. Safe to retry: anything saved
 * by an earlier, half-finished attempt is reused instead of inserted again.
 * Throws if any step fails. Returns the submission timestamp.
 */
export async function submitFeedback(
  assignmentId: number,
  rows: ResponseRow[],
  comment: string
): Promise<string> {
  const db = supabase as any;

  const { data: saved, error: readError } = await db
    .from('feedback_responses')
    .select('question_id, score')
    .eq('assignment_id', assignmentId);
  if (readError) throw readError;

  const savedScores = new Map<number, number>(
    (saved ?? []).map((r: ResponseRow) => [r.question_id, r.score])
  );

  const missing = rows.filter(r => !savedScores.has(r.question_id));
  if (missing.length > 0) {
    const { error } = await db.from('feedback_responses').insert(missing);
    if (error) throw error;
  }

  // Answers the customer changed between attempts
  for (const row of rows) {
    if (!savedScores.has(row.question_id) || savedScores.get(row.question_id) === row.score) continue;
    const { error } = await db
      .from('feedback_responses')
      .update({ score: row.score })
      .eq('assignment_id', assignmentId)
      .eq('question_id', row.question_id);
    if (error) throw error;
  }

  const text = comment.trim();
  if (text) {
    const { data: existing, error: commentReadError } = await db
      .from('feedback_comments')
      .select('id')
      .eq('assignment_id', assignmentId)
      .maybeSingle();
    if (commentReadError) throw commentReadError;

    const { error } = existing
      ? await db.from('feedback_comments').update({ comment: text }).eq('id', existing.id)
      : await db.from('feedback_comments').insert({ assignment_id: assignmentId, comment: text });
    if (error) throw error;
  }

  const submittedAt = new Date().toISOString();
  const { data: updated, error: statusError } = await db
    .from('feedback_assignments')
    .update({ status: 'submitted', submitted_at: submittedAt })
    .eq('id', assignmentId)
    .select('id');
  if (statusError) throw statusError;
  // RLS can block an update without raising an error
  if (!updated?.length) throw new Error('The form status was not updated.');

  return submittedAt;
}
