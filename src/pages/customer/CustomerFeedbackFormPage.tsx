// src/pages/customer/CustomerFeedbackFormPage.tsx
import { useState, useEffect, useMemo } from 'react';
import { CheckCircle2, Loader2, ChevronLeft, Clock, CheckCircle } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { supabase } from '@/supabase/client';
import { submitFeedback } from '@/lib/submit-feedback';
import { cn } from '@/lib/utils';
import type {
  FeedbackAssignment, Question, FeedbackResponse, QuestionSection,
} from '@/types/database.types';

// ─── Constants ────────────────────────────────────────────────────────────────

const scoreOptions = [
  { value: 1, label: 'Needs Improvement' },
  { value: 2, label: 'Fair' },
  { value: 3, label: 'Good' },
  { value: 4, label: 'Excellence' },
] as const;

const sectionKeys: QuestionSection[] = [
  'service_initiation',
  'service_delivery',
  'driver_quality',
  'overall',
];

const sectionLabels: Record<QuestionSection, string> = {
  service_initiation: 'Service Initiation',
  service_delivery:   'Service Delivery',
  driver_quality:     'Driver Quality',
  overall:            'Overall Experience',
};

function getScoreColor(score: number) {
  if (score === 4) return 'bg-emerald-500';
  if (score === 3) return 'bg-blue-500';
  if (score === 2) return 'bg-amber-500';
  return 'bg-red-500';
}

function getScoreLabel(score: number) {
  return scoreOptions.find(o => o.value === score)?.label ?? '';
}

function formatDate(dateStr: string | null): string {
  if (!dateStr) return '—';
  try {
    return new Date(dateStr).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
  } catch {
    return '—';
  }
}

function CustomerInfoCard({
  name, carReg, startDate, endDate,
}: {
  name: string | null;
  carReg: string | null;
  startDate: string | null;
  endDate: string | null;
}) {
  return (
    <div className="bg-card rounded-xl border border-border shadow-sm p-4">
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <div className="space-y-0.5">
          <p className="text-[10px] uppercase tracking-wide font-semibold text-muted-foreground">Name</p>
          <p className="text-sm font-medium text-foreground truncate">{name ?? '—'}</p>
        </div>
        <div className="space-y-0.5">
          <p className="text-[10px] uppercase tracking-wide font-semibold text-muted-foreground">Car Reg. No.</p>
          <p className="text-sm font-medium text-foreground">{carReg ?? '—'}</p>
        </div>
        <div className="space-y-0.5">
          <p className="text-[10px] uppercase tracking-wide font-semibold text-muted-foreground">Start Date</p>
          <p className="text-sm font-medium text-foreground">{formatDate(startDate)}</p>
        </div>
        <div className="space-y-0.5">
          <p className="text-[10px] uppercase tracking-wide font-semibold text-muted-foreground">End Date</p>
          <p className="text-sm font-medium text-foreground">{formatDate(endDate)}</p>
        </div>
      </div>
    </div>
  );
}

// ─── Types ────────────────────────────────────────────────────────────────────

interface AssignmentListItem {
  assignment: FeedbackAssignment;
  quarterLabel: string;
}

interface PageData {
  assignment: FeedbackAssignment;
  isNew: boolean;
  quarterLabel: string;
  questions: Question[];
  existingResponses: FeedbackResponse[];
  existingComment: string | null;
  customerName: string | null;
  carRegistrationNumber: string | null;
  startDate: string | null;
  endDate: string | null;
}

interface CustomerCore {
  id: number;
  expat_type: string;
  name: string | null;
  car_registration_number: string | null;
  start_date: string | null;
  end_date: string | null;
}

// ─── Component ────────────────────────────────────────────────────────────────

export default function CustomerFeedbackFormPage() {
  const [loading, setLoading]         = useState(true);
  const [customer, setCustomer]       = useState<CustomerCore | null>(null);
  const [assignments, setAssignments] = useState<AssignmentListItem[]>([]);
  const [selectedId, setSelectedId]   = useState<number | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [pageData, setPageData]       = useState<PageData | null>(null);

  // form state
  const [answers, setAnswers]     = useState<Record<number, 1 | 2 | 3 | 4>>({});
  const [comment, setComment]     = useState('');
  const [attempted, setAttempted] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [submittedAt, setSubmittedAt] = useState<Date | null>(null);
  const [submitError, setSubmitError] = useState<string | null>(null);

  // ─── Fetch customer + ALL assignments (every quarter) on mount ─────────────
  useEffect(() => {
    (async () => {
      setLoading(true);

      const { data: { user } } = await supabase.auth.getUser();
      if (!user) { setLoading(false); return; }

      const { data: customerRow } = await (supabase as any)
        .from('customers')
        .select('id, expat_type, name, car_registration_number, start_date, end_date')
        .eq('user_id', user.id)
        .single();

      if (!customerRow) { setLoading(false); return; }
      setCustomer(customerRow as CustomerCore);

      // All feedback assignments for this customer, across every quarter —
      // not just whichever quarter is currently flagged active.
      const { data: assignmentRows } = await (supabase as any)
        .from('feedback_assignments')
        .select('*, quarters(label, year, quarter_number)')
        .eq('customer_id', customerRow.id)
        .order('created_at', { ascending: false });

      const list: AssignmentListItem[] = (assignmentRows ?? []).map((row: any) => ({
        assignment: row as FeedbackAssignment,
        quarterLabel: row.quarters?.label ?? row.quarter_id,
      }));

      setAssignments(list);
      setLoading(false);
    })();
  }, []);

  // ─── Load full detail for a selected assignment ────────────────────────────
  const openAssignment = async (item: AssignmentListItem) => {
    if (!customer) return;
    setDetailLoading(true);
    setAnswers({});
    setComment('');
    setAttempted(false);
    setSubmitted(false);
    setSubmittedAt(null);
    setSubmitError(null);

    const { assignment, quarterLabel } = item;
    const isNew = customer.expat_type === 'new';

    const { data: allQuestions } = await (supabase as any)
      .from('questions')
      .select('*')
      .eq('is_active', true)
      .order('question_number', { ascending: true });

    const questions = (allQuestions ?? []) as Question[];

    let existingResponses: FeedbackResponse[] = [];
    let existingComment: string | null = null;

    if ((assignment.status as string) === 'submitted') {
      const { data: responses } = await (supabase as any)
        .from('feedback_responses')
        .select('*')
        .eq('assignment_id', assignment.id);
      existingResponses = (responses ?? []) as FeedbackResponse[];

      const { data: commentRow } = await (supabase as any)
        .from('feedback_comments')
        .select('comment')
        .eq('assignment_id', assignment.id)
        .single();
      existingComment = (commentRow as any)?.comment ?? null;
    }

    setPageData({
      assignment,
      isNew,
      quarterLabel,
      questions,
      existingResponses,
      existingComment,
      customerName: customer.name,
      carRegistrationNumber: customer.car_registration_number,
      startDate: customer.start_date,
      endDate: customer.end_date,
    });

    setSelectedId(assignment.id);
    setDetailLoading(false);
  };

  const backToList = () => {
    setSelectedId(null);
    setPageData(null);
  };

  // ─── Derived ────────────────────────────────────────────────────────────────

  const applicableQuestions = useMemo(() => {
    if (!pageData) return [];
    return pageData.questions.filter(q => pageData.isNew || !q.is_new_expat_only);
  }, [pageData]);

  // ─── Submit handler ─────────────────────────────────────────────────────────

  const handleSubmit = async () => {
    if (!pageData) return;

    const totalQuestions = applicableQuestions.length;
    const answeredCount  = Object.keys(answers).length;

    if (answeredCount < totalQuestions) {
      setAttempted(true);
      return;
    }

    setSubmitting(true);
    setSubmitError(null);

    const assignmentId = pageData.assignment.id;

    const responseRows = applicableQuestions.map(q => ({
      assignment_id: assignmentId,
      question_id:   q.id,
      score:         answers[q.id],
    }));

    let now: string;
    try {
      now = await submitFeedback(assignmentId, responseRows, comment);
    } catch (err: any) {
      console.error('Error submitting feedback:', err.message);
      setSubmitError('Failed to submit your feedback. Please try again.');
      setSubmitting(false);
      return;
    }

    // Reflect the change in both the list and the open detail view
    setAssignments(prev => prev.map(item =>
      item.assignment.id === assignmentId
        ? { ...item, assignment: { ...item.assignment, status: 'submitted' as any, submitted_at: now } }
        : item
    ));
    setPageData(prev => prev
      ? { ...prev, assignment: { ...prev.assignment, status: 'submitted' as any, submitted_at: now } }
      : prev
    );

    setSubmittedAt(new Date());
    setSubmitting(false);
    setSubmitted(true);
  };

  // ─── Loading ────────────────────────────────────────────────────────────────

  if (loading) {
    return (
      <div className="flex items-center justify-center py-24 text-muted-foreground">
        <Loader2 className="w-5 h-5 animate-spin mr-2" /> Loading your feedback forms…
      </div>
    );
  }

  if (!customer) {
    return (
      <div className="animate-fade-in-up max-w-none md:max-w-2xl">
        <div className="bg-card rounded-xl border border-border p-8 text-center shadow-sm">
          <p className="text-muted-foreground">No customer record found for your account.</p>
        </div>
      </div>
    );
  }

  // ─── LIST VIEW — every quarter's form ───────────────────────────────────────

  if (selectedId === null) {
    return (
      <div className="animate-fade-in-up space-y-4 max-w-none md:max-w-2xl">
        <h1 className="text-lg sm:text-xl font-semibold text-foreground">Your Feedback Forms</h1>

        {assignments.length === 0 ? (
          <div className="bg-card rounded-xl border border-border p-8 text-center shadow-sm">
            <p className="text-muted-foreground">No feedback forms have been sent to you yet.</p>
          </div>
        ) : (
          <div className="space-y-3">
            {assignments.map(item => {
              const isSubmitted = item.assignment.status === 'submitted';
              return (
                <button
                  key={item.assignment.id}
                  onClick={() => openAssignment(item)}
                  disabled={detailLoading}
                  className="w-full text-left bg-card rounded-xl border border-border p-4 shadow-sm hover:border-accent/40 transition-colors flex items-center justify-between gap-3 disabled:opacity-60"
                >
                  <div>
                    <p className="text-sm font-medium text-foreground">{item.quarterLabel}</p>
                    {isSubmitted && item.assignment.submitted_at ? (
                      <p className="text-xs text-muted-foreground mt-0.5">
                        Submitted {new Date(item.assignment.submitted_at).toLocaleDateString('en-US', {
                          month: 'long', day: 'numeric', year: 'numeric',
                        })}
                      </p>
                    ) : (
                      <p className="text-xs text-muted-foreground mt-0.5">Not yet completed</p>
                    )}
                  </div>
                  <span className={cn(
                    'flex items-center gap-1 text-[10px] font-semibold px-2 py-1 rounded-full whitespace-nowrap',
                    isSubmitted ? 'bg-emerald-500/10 text-emerald-600' : 'bg-accent/15 text-accent'
                  )}>
                    {isSubmitted ? <CheckCircle className="w-3 h-3" /> : <Clock className="w-3 h-3" />}
                    {isSubmitted ? 'Submitted' : 'Pending'}
                  </span>
                </button>
              );
            })}
          </div>
        )}
      </div>
    );
  }

  // ─── DETAIL VIEW ─────────────────────────────────────────────────────────────

  if (detailLoading || !pageData) {
    return (
      <div className="flex items-center justify-center py-24 text-muted-foreground">
        <Loader2 className="w-5 h-5 animate-spin mr-2" /> Loading form…
      </div>
    );
  }

  const { assignment, isNew, quarterLabel, existingResponses, existingComment,
    customerName, carRegistrationNumber, startDate, endDate } = pageData;

  const BackButton = () => (
    <button
      onClick={backToList}
      className="flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground transition-colors"
    >
      <ChevronLeft className="w-3.5 h-3.5" /> All feedback forms
    </button>
  );

  // Just submitted — thank you screen
  if (submitted && submittedAt) {
    return (
      <div className="animate-fade-in-up max-w-none md:max-w-2xl space-y-3">
        <BackButton />
        <div className="bg-card rounded-xl border border-border p-8 text-center shadow-sm">
          <div className="w-16 h-16 rounded-full bg-emerald-500/15 flex items-center justify-center mx-auto mb-4">
            <CheckCircle2 className="w-8 h-8 text-emerald-500" />
          </div>
          <h2 className="text-xl font-semibold text-foreground">Thank you for your feedback</h2>
          <p className="text-sm text-muted-foreground mt-2">
            Your {quarterLabel} form was submitted on{' '}
            {submittedAt.toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' })}
            {' '}at{' '}
            {submittedAt.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' })}.
          </p>
        </div>
      </div>
    );
  }

  // Already submitted (from DB) — read-only view
  if (assignment.status === 'submitted') {
    return (
      <div className="animate-fade-in-up space-y-5 max-w-none md:max-w-2xl">
        <BackButton />
        <CustomerInfoCard name={customerName} carReg={carRegistrationNumber} startDate={startDate} endDate={endDate} />
        <div className="bg-emerald-500/10 rounded-xl border border-emerald-500/20 p-4">
          <p className="text-sm font-medium text-foreground">
            You have already submitted your {quarterLabel} feedback
          </p>
          <p className="text-xs text-muted-foreground mt-1">
            Submitted on{' '}
            {new Date(assignment.submitted_at!).toLocaleDateString('en-US', {
              month: 'long', day: 'numeric', year: 'numeric',
            })}
          </p>
        </div>

        {sectionKeys.map(sectionKey => {
          if (sectionKey === 'service_initiation' && !isNew) return null;
          const sectionQuestions = applicableQuestions.filter(q => q.section === sectionKey);
          if (sectionQuestions.length === 0) return null;
          return (
            <div key={sectionKey}>
              <h3 className="text-sm font-semibold uppercase tracking-wide text-muted-foreground mb-3">
                {sectionLabels[sectionKey]}
              </h3>
              <div className="space-y-3">
                {sectionQuestions.map(q => {
                  const resp = existingResponses.find(r => r.question_id === q.id);
                  if (!resp) return null;
                  return (
                    <div key={q.id} className="bg-card rounded-xl border border-border p-4 shadow-sm">
                      <div className="flex items-start gap-3">
                        <span className="text-xs text-muted-foreground font-mono mt-0.5 w-6 shrink-0">
                          Q{q.question_number}
                        </span>
                        <div className="flex-1">
                          <p className="text-sm text-foreground leading-snug">{q.text}</p>
                          <div className="flex items-center gap-2 mt-2">
                            <span className={cn(
                              'w-5 h-5 rounded-full flex items-center justify-center text-[10px] font-bold text-white',
                              getScoreColor(resp.score)
                            )}>
                              {resp.score}
                            </span>
                            <span className="text-xs text-muted-foreground">{getScoreLabel(resp.score)}</span>
                          </div>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          );
        })}

        {existingComment && (
          <div>
            <h3 className="text-sm font-semibold uppercase tracking-wide text-muted-foreground mb-2">
              Your Comment
            </h3>
            <p className="text-sm text-muted-foreground bg-muted/50 rounded-lg p-3">{existingComment}</p>
          </div>
        )}
      </div>
    );
  }

  // Pending — fill the form
  const answeredCount  = Object.keys(answers).length;
  const totalQuestions = applicableQuestions.length;
  const progress       = totalQuestions > 0 ? (answeredCount / totalQuestions) * 100 : 0;
  const allAnswered    = answeredCount === totalQuestions;

  return (
    <div className="animate-fade-in-up space-y-4 max-w-none md:max-w-2xl">
      <BackButton />

      <CustomerInfoCard name={customerName} carReg={carRegistrationNumber} startDate={startDate} endDate={endDate} />

      <div className="flex items-center justify-between gap-2">
        <h1 className="text-lg sm:text-xl font-semibold text-foreground">{quarterLabel} Feedback Form</h1>
        <span className="text-[10px] sm:text-xs font-semibold px-2 py-1 rounded-full bg-accent/15 text-accent whitespace-nowrap">
          {isNew ? 'New Expat' : 'Existing Expat'}
        </span>
      </div>

      <div>
        <div className="flex items-center justify-between text-xs text-muted-foreground mb-1.5">
          <span>{answeredCount} of {totalQuestions} answered</span>
          <span>{Math.round(progress)}%</span>
        </div>
        <div className="w-full bg-muted rounded-full h-2">
          <div
            className="h-2 rounded-full bg-accent transition-all duration-300"
            style={{ width: `${progress}%` }}
          />
        </div>
      </div>

      {sectionKeys.map(sectionKey => {
        if (sectionKey === 'service_initiation' && !isNew) return null;
        const sectionQuestions = applicableQuestions.filter(q => q.section === sectionKey);
        if (sectionQuestions.length === 0) return null;
        return (
          <div key={sectionKey}>
            <h2 className="text-sm font-semibold uppercase tracking-wide text-muted-foreground mb-3 pb-2 border-b border-border">
              {sectionLabels[sectionKey]}
            </h2>
            <div className="space-y-4">
              {sectionQuestions.map(q => {
                const unanswered = attempted && !answers[q.id];
                return (
                  <div
                    key={q.id}
                    className={cn(
                      'bg-card rounded-xl border p-4 shadow-sm transition-colors',
                      unanswered ? 'border-red-400/60' : 'border-border'
                    )}
                  >
                    <div className="flex items-start gap-2 mb-3">
                      <span className="text-xs text-muted-foreground font-mono mt-0.5 shrink-0">
                        Q{q.question_number}
                      </span>
                      <p className="text-sm text-foreground leading-snug">{q.text}</p>
                    </div>
                    <div className="grid grid-cols-2 sm:flex sm:flex-wrap gap-2">
                      {scoreOptions.map(opt => (
                        <button
                          key={opt.value}
                          onClick={() => setAnswers(prev => ({ ...prev, [q.id]: opt.value as 1 | 2 | 3 | 4 }))}
                          className={cn(
                            'px-3 py-2.5 sm:py-2 rounded-full text-xs font-medium transition-all active:scale-[0.96] border text-center',
                            answers[q.id] === opt.value
                              ? 'bg-accent text-accent-foreground border-accent shadow-sm'
                              : 'bg-card text-foreground border-border hover:border-accent/40 hover:bg-accent/5'
                          )}
                        >
                          <span className="sm:hidden">{opt.value} — {opt.label.split(' ')[0]}</span>
                          <span className="hidden sm:inline">{opt.value} — {opt.label}</span>
                        </button>
                      ))}
                    </div>
                    {unanswered && (
                      <p className="text-xs text-red-500 mt-2">Please select a rating</p>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        );
      })}

      <div>
        <label className="text-sm font-medium text-foreground block mb-2">
          Any additional feedback you would like to share
        </label>
        <Textarea
          value={comment}
          onChange={e => setComment(e.target.value)}
          placeholder="Optional — share any thoughts, suggestions, or concerns..."
          className="min-h-[100px] resize-y"
        />
      </div>

      {submitError && (
        <p className="text-sm text-red-500 bg-red-500/10 border border-red-500/20 rounded-lg px-4 py-3">
          {submitError}
        </p>
      )}

      <div className="pb-8">
        <Button
          onClick={handleSubmit}
          disabled={submitting}
          className={cn(
            'w-full py-3 text-sm font-semibold transition-all',
            allAnswered
              ? 'bg-accent hover:bg-accent/90 text-accent-foreground'
              : 'bg-muted text-muted-foreground'
          )}
          size="lg"
        >
          {submitting ? (
            <><Loader2 className="w-4 h-4 mr-2 animate-spin" />Submitting…</>
          ) : allAnswered
            ? 'Submit Feedback'
            : `Answer all questions to submit (${totalQuestions - answeredCount} remaining)`
          }
        </Button>
      </div>
    </div>
  );
}