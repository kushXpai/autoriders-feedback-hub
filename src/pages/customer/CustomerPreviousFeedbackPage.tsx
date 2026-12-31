// src/pages/customer/CustomerPreviousFeedbackPage.tsx
import { useState, useEffect, useMemo } from 'react';
import { ArrowLeft, Loader2, CheckCircle2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { supabase } from '@/supabase/client';
import { submitFeedback } from '@/lib/submit-feedback';
import { cn } from '@/lib/utils';
import type { FeedbackAssignment, FeedbackResponse, Question, QuestionSection } from '@/types/database.types';

// ─── Constants ────────────────────────────────────────────────────────────────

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

const scoreOptions = [
  { value: 1, label: 'Needs Improvement' },
  { value: 2, label: 'Fair' },
  { value: 3, label: 'Good' },
  { value: 4, label: 'Excellence' },
] as const;

function getScoreColor(score: number) {
  if (score === 4) return 'bg-emerald-500';
  if (score === 3) return 'bg-blue-500';
  if (score === 2) return 'bg-amber-500';
  return 'bg-red-500';
}

function getScoreLabel(score: number) {
  return scoreOptions.find(o => o.value === score)?.label ?? '';
}

// ─── Types ────────────────────────────────────────────────────────────────────

interface AssignmentItem extends FeedbackAssignment {
  quarter_label: string;
  quarter_year: number;
  quarter_number: number;
}

interface DetailData {
  assignment: AssignmentItem;
  responses: FeedbackResponse[];
  questions: Question[];
  comment: string | null;
}

// ─── Component ────────────────────────────────────────────────────────────────

export default function CustomerPreviousFeedbackPage() {
  const [loading, setLoading]             = useState(true);
  const [isNew, setIsNew]                 = useState(false);
  const [assignments, setAssignments]     = useState<AssignmentItem[]>([]);
  const [allQuestions, setAllQuestions]   = useState<Question[]>([]);
  const [viewingId, setViewingId]         = useState<number | null>(null);
  const [detail, setDetail]               = useState<DetailData | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);

  // fill-form state (used when the selected assignment is still pending)
  const [answers, setAnswers]         = useState<Record<number, 1 | 2 | 3 | 4>>({});
  const [comment, setComment]         = useState('');
  const [attempted, setAttempted]     = useState(false);
  const [submitting, setSubmitting]   = useState(false);
  const [submitted, setSubmitted]     = useState(false);
  const [submittedAt, setSubmittedAt] = useState<Date | null>(null);
  const [submitError, setSubmitError] = useState<string | null>(null);

  // ─── Fetch ALL assignments (pending + submitted) on mount ───────────────────
  useEffect(() => {
    (async () => {
      setLoading(true);

      const { data: { user } } = await supabase.auth.getUser();
      if (!user) { setLoading(false); return; }

      const { data: customerRow } = await (supabase as any)
        .from('customers')
        .select('id, expat_type')
        .eq('user_id', user.id)
        .single();

      if (!customerRow) { setLoading(false); return; }
      setIsNew((customerRow as any).expat_type === 'new');

      // Every assignment for this customer, any status, any quarter
      const { data: rows } = await (supabase as any)
        .from('feedback_assignments')
        .select('*, quarters(label, year, quarter_number)')
        .eq('customer_id', (customerRow as any).id);

      const enriched: AssignmentItem[] = ((rows ?? []) as any[]).map(row => ({
        ...row,
        quarter_label: row.quarters?.label ?? row.quarter_id,
        quarter_year: row.quarters?.year ?? 0,
        quarter_number: row.quarters?.quarter_number ?? 0,
      }));

      // Most recent quarter first
      enriched.sort((a, b) =>
        b.quarter_year - a.quarter_year || b.quarter_number - a.quarter_number
      );

      const { data: questions } = await (supabase as any)
        .from('questions')
        .select('*')
        .eq('is_active', true)
        .order('question_number', { ascending: true });

      setAllQuestions((questions ?? []) as Question[]);
      setAssignments(enriched);
      setLoading(false);
    })();
  }, []);

  // ─── Fetch detail when user opens an assignment ─────────────────────────────
  useEffect(() => {
    if (viewingId === null) { setDetail(null); return; }

    (async () => {
      setDetailLoading(true);
      setAnswers({});
      setComment('');
      setAttempted(false);
      setSubmitted(false);
      setSubmittedAt(null);
      setSubmitError(null);

      const assignment = assignments.find(a => a.id === viewingId);
      if (!assignment) { setDetailLoading(false); return; }

      let responses: FeedbackResponse[] = [];
      let commentText: string | null = null;

      if (assignment.status === 'submitted') {
        const { data: respRows } = await (supabase as any)
          .from('feedback_responses')
          .select('*')
          .eq('assignment_id', viewingId);
        responses = (respRows ?? []) as FeedbackResponse[];

        const { data: commentRow } = await (supabase as any)
          .from('feedback_comments')
          .select('comment')
          .eq('assignment_id', viewingId)
          .single();
        commentText = (commentRow as any)?.comment ?? null;
      }

      const applicableQuestions = allQuestions.filter(q => isNew || !q.is_new_expat_only);

      setDetail({
        assignment,
        responses,
        questions: applicableQuestions,
        comment: commentText,
      });

      setDetailLoading(false);
    })();
  }, [viewingId, assignments, allQuestions, isNew]);

  const applicableQuestions = useMemo(() => detail?.questions ?? [], [detail]);

  // ─── Submit handler (for pending assignments opened from this page) ────────
  const handleSubmit = async () => {
    if (!detail) return;

    const totalQuestions = applicableQuestions.length;
    const answeredCount  = Object.keys(answers).length;

    if (answeredCount < totalQuestions) {
      setAttempted(true);
      return;
    }

    setSubmitting(true);
    setSubmitError(null);
    const assignmentId = detail.assignment.id;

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

    setAssignments(prev => prev.map(a =>
      a.id === assignmentId ? { ...a, status: 'submitted' as any, submitted_at: now } : a
    ));

    setSubmittedAt(new Date());
    setSubmitting(false);
    setSubmitted(true);
  };

  // ─── Loading state ───────────────────────────────────────────────────────────

  if (loading) {
    return (
      <div className="flex items-center justify-center py-24 text-muted-foreground">
        <Loader2 className="w-5 h-5 animate-spin mr-2" /> Loading feedback history…
      </div>
    );
  }

  // ─── Detail view ─────────────────────────────────────────────────────────────

  if (viewingId !== null) {
    if (detailLoading || !detail) {
      return (
        <div className="flex items-center justify-center py-24 text-muted-foreground">
          <Loader2 className="w-5 h-5 animate-spin mr-2" /> Loading form…
        </div>
      );
    }

    const { assignment, responses, comment: existingComment } = detail;

    const BackButton = () => (
      <Button
        variant="ghost"
        onClick={() => setViewingId(null)}
        className="text-muted-foreground -ml-2"
      >
        <ArrowLeft className="w-4 h-4 mr-1" /> Back to History
      </Button>
    );

    // Just submitted right now — thank you screen
    if (submitted && submittedAt) {
      return (
        <div className="animate-fade-in-up space-y-3 max-w-none md:max-w-2xl">
          <BackButton />
          <div className="bg-card rounded-xl border border-border p-8 text-center shadow-sm">
            <div className="w-16 h-16 rounded-full bg-emerald-500/15 flex items-center justify-center mx-auto mb-4">
              <CheckCircle2 className="w-8 h-8 text-emerald-500" />
            </div>
            <h2 className="text-xl font-semibold text-foreground">Thank you for your feedback</h2>
            <p className="text-sm text-muted-foreground mt-2">
              Your {assignment.quarter_label} form was submitted on{' '}
              {submittedAt.toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' })}
              {' '}at{' '}
              {submittedAt.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' })}.
            </p>
          </div>
        </div>
      );
    }

    // Already submitted — read-only view
    if (assignment.status === 'submitted') {
      return (
        <div className="animate-fade-in-up space-y-5 max-w-none">
          <BackButton />

          <div className="flex items-center justify-between">
            <h1 className="text-xl font-semibold text-foreground">{assignment.quarter_label} Feedback</h1>
            <span className={cn(
              'text-xs font-medium px-2.5 py-1 rounded-full capitalize',
              isNew ? 'bg-accent/15 text-accent' : 'bg-muted text-muted-foreground'
            )}>
              {isNew ? 'New' : 'Existing'} Expat
            </span>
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
                    const resp = responses.find(r => r.question_id === q.id);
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
              <p className="text-sm text-muted-foreground bg-muted/50 rounded-lg p-3 leading-relaxed">
                {existingComment}
              </p>
            </div>
          )}
        </div>
      );
    }

    // Pending — fill it in right here
    const answeredCount  = Object.keys(answers).length;
    const totalQuestions = applicableQuestions.length;
    const progress        = totalQuestions > 0 ? (answeredCount / totalQuestions) * 100 : 0;
    const allAnswered     = answeredCount === totalQuestions;

    return (
      <div className="animate-fade-in-up space-y-4 max-w-none md:max-w-2xl">
        <BackButton />

        <div className="flex items-center justify-between gap-2">
          <h1 className="text-lg sm:text-xl font-semibold text-foreground">{assignment.quarter_label} Feedback Form</h1>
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

  // ─── List view — every quarter's form, current on top ───────────────────────

  return (
    <div className="animate-fade-in-up space-y-5 max-w-none">
      <h1 className="text-xl font-semibold text-foreground">Previous Feedback</h1>

      {assignments.length === 0 ? (
        <div className="bg-card rounded-xl border border-border p-8 text-center shadow-sm">
          <p className="text-muted-foreground">No feedback forms found.</p>
        </div>
      ) : (
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3">
          {assignments.map(a => {
            const isSubmitted = a.status === 'submitted';
            return (
              <button
                key={a.id}
                onClick={() => setViewingId(a.id)}
                className="bg-card rounded-xl border border-border p-5 shadow-sm hover:shadow-md hover:border-accent/40 transition-all text-left active:scale-[0.98] flex flex-col justify-between aspect-square"
              >
                {/* Top — quarter label + status badge */}
                <div className="space-y-2">
                  <p className="text-base font-semibold text-foreground leading-tight">
                    {a.quarter_label}
                  </p>
                  <span className={cn(
                    'inline-block text-[10px] font-medium px-2 py-0.5 rounded-full capitalize',
                    isSubmitted ? 'bg-emerald-500/10 text-emerald-600' : 'bg-accent/15 text-accent'
                  )}>
                    {isSubmitted ? 'Submitted' : 'Pending'}
                  </span>
                </div>

                {/* Bottom — submitted date or call to action */}
                <div className="mt-auto pt-4 border-t border-border">
                  {isSubmitted ? (
                    <>
                      <p className="text-[10px] text-muted-foreground uppercase tracking-wide">Submitted</p>
                      <p className="text-xs font-medium text-foreground mt-0.5">
                        {new Date(a.submitted_at!).toLocaleDateString('en-US', {
                          month: 'short', day: 'numeric', year: 'numeric',
                        })}
                      </p>
                    </>
                  ) : (
                    <p className="text-xs font-medium text-accent">Tap to fill in →</p>
                  )}
                </div>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}