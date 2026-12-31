import { getAccessToken } from '@/lib/get-access-token';

// Small enough for one serverless call to finish well inside its time limit.
const BATCH_SIZE = 10;

interface Recipient {
  name: string;
  email: string;
  phone: string | null;
}

export interface EmailResult {
  email: string;
  success: boolean;
  error?: string;
}

/** Sends to an email endpoint in batches. A failed batch doesn't stop the rest. */
export async function sendEmailBatches(
  url: string,
  quarterLabel: string,
  customers: Recipient[]
): Promise<{ results: EmailResult[]; sent: number; error?: string }> {
  const results: EmailResult[] = [];
  let firstError: string | undefined;

  for (let i = 0; i < customers.length; i += BATCH_SIZE) {
    const batch = customers.slice(i, i + BATCH_SIZE);
    try {
      const res = await fetch(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${await getAccessToken()}`,
        },
        body: JSON.stringify({ quarterLabel, appUrl: window.location.origin, customers: batch }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.results) throw new Error(data?.error ?? `Email request failed (${res.status})`);
      results.push(...(data.results as EmailResult[]));
    } catch (err: any) {
      firstError ??= err.message;
      results.push(...batch.map(c => ({ email: c.email, success: false, error: err.message })));
    }
  }

  const sent = results.filter(r => r.success).length;
  firstError ??= results.find(r => !r.success)?.error;
  return { results, sent, error: firstError };
}
