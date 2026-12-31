import { useParams, useNavigate } from 'react-router-dom';
import { ArrowLeft, Loader2 } from 'lucide-react';
import { useState, useEffect } from 'react';
import { Button } from '@/components/ui/button';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetDescription } from '@/components/ui/sheet';
import { supabase } from '@/supabase/client';
import { cn } from '@/lib/utils';
import type { Customer, FeedbackAssignment, FeedbackResponse, Question } from '@/types/database.types';

const sectionKeys = ['service_initiation', 'service_delivery', 'driver_quality', 'overall'] as const;
type SectionKey = typeof sectionKeys[number];

const sectionLabels: Record<SectionKey, string> = {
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
  if (score === 4) return 'Excellence';
  if (score === 3) return 'Good';
  if (score === 2) return 'Fair';
  return 'Needs Improvement';
}

interface AssignmentRow extends FeedbackAssignment {
  quarter_label: string;
}

interface DetailData {
  responses: FeedbackResponse[];
  comment: string | null;
  quarterLabel: string;
}

export default function CustomerProfilePage() {
  const { id } = useParams();
  const navigate = useNavigate();

  const [loading, setLoading]         = useState(true);
  const [customer, setCustomer]       = useState<Customer | null>(null);
  const [assignments, setAssignments] = useState<AssignmentRow[]>([]);
  const [questions, setQuestions]     = useState<Question[]>([]);

  const [selectedId, setSelectedId]       = useState<number | null>(null);
  const [detail, setDetail]               = useState<DetailData | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);

  useEffect(() => {
    if (!id) return;
    (async () => {
      setLoading(true);

      const [{ data: custRaw }, { data: assignRaw }, { data: questRaw }] = await Promise.all([
        supabase.from('customers').select('*').eq('id', Number(id)).single(),
        (supabase as any)
          .from('feedback_assignments')
          .select('*, quarters(label)')
          .eq('customer_id', Number(id))
          .order('created_at', { ascending: false }),
        (supabase as any)
          .from('questions')
          .select('*')
          .eq('is_active', true)
          .order('question_number', { ascending: true }),
      ]);

      setCustomer(custRaw as Customer | null);
      setAssignments(
        ((assignRaw ?? []) as any[]).map(row => ({
          ...row,
          quarter_label: row.quarters?.label ?? row.quarter_id,
        }))
      );
      setQuestions((questRaw ?? []) as Question[]);
      setLoading(false);
    })();
  }, [id]);

  const openDetail = async (a: AssignmentRow) => {
    if (a.status !== 'submitted') return;
    setSelectedId(a.id);
    setDetail(null);
    setDetailLoading(true);

    const [{ data: respRaw }, { data: commentRaw }] = await Promise.all([
      (supabase as any).from('feedback_responses').select('*').eq('assignment_id', a.id),
      (supabase as any)
        .from('feedback_comments')
        .select('comment')
        .eq('assignment_id', a.id)
        .single(),
    ]);

    setDetail({
      responses:    (respRaw ?? []) as FeedbackResponse[],
      comment:      (commentRaw as any)?.comment ?? null,
      quarterLabel: a.quarter_label,
    });
    setDetailLoading(false);
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center h-64 text-muted-foreground">
        <Loader2 className="w-5 h-5 animate-spin mr-2" /> Loading…
      </div>
    );
  }

  if (!customer) {
    return <div className="p-8 text-muted-foreground">Customer not found.</div>;
  }

  const isNew = customer.expat_type === 'new';

  return (
    <div className="space-y-6 animate-fade-in-up">
      <Button variant="ghost" onClick={() => navigate('/admin/customers')} className="text-muted-foreground -ml-2">
        <ArrowLeft className="w-4 h-4 mr-1" /> Back to Customers
      </Button>

      {/* Profile Card */}
      <div className="bg-card rounded-xl border border-border p-6 shadow-sm">
        <div className="flex flex-col sm:flex-row sm:items-start gap-3">
          <div>
            <h1 className="text-lg sm:text-xl font-semibold text-foreground">{customer.name}</h1>
            <p className="text-sm text-muted-foreground mt-1">
              {customer.email}{customer.phone ? ` · ${customer.phone}` : ''}
            </p>
          </div>
          <div className="flex items-center gap-2">
            <span className={cn(
              'text-xs font-medium px-2.5 py-1 rounded-full',
              customer.is_active ? 'bg-emerald-500/15 text-emerald-600' : 'bg-muted text-muted-foreground'
            )}>
              {customer.is_active ? 'Active' : 'Inactive'}
            </span>
            <span className={cn(
              'text-xs font-medium px-2.5 py-1 rounded-full capitalize',
              isNew ? 'bg-accent/15 text-accent' : 'bg-muted text-muted-foreground'
            )}>
              {customer.expat_type} Expat
            </span>
          </div>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 sm:gap-4 mt-4 pt-4 border-t border-border">
          <div>
            <p className="text-xs text-muted-foreground">Allocated Car</p>
            <p className="text-sm font-medium text-foreground mt-0.5">{customer.allocated_car || '—'}</p>
          </div>
          <div>
            <p className="text-xs text-muted-foreground">Start Date</p>
            <p className="text-sm font-medium text-foreground mt-0.5">
              {customer.start_date
                ? new Date(customer.start_date).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })
                : '—'}
            </p>
          </div>
          <div>
            <p className="text-xs text-muted-foreground">End Date</p>
            <p className="text-sm font-medium text-foreground mt-0.5">
              {customer.end_date
                ? new Date(customer.end_date).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })
                : '—'}
            </p>
          </div>
        </div>
      </div>

      {/* Submission History */}
      <div>
        <h2 className="text-lg font-semibold text-foreground mb-3">Submission History</h2>
        <div className="bg-card rounded-xl border border-border shadow-sm">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Quarter</TableHead>
                <TableHead>Expat Type</TableHead>
                <TableHead>Status</TableHead>
                <TableHead>Submitted At</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {assignments.map(a => (
                <TableRow
                  key={a.id}
                  className={cn(
                    'transition-colors',
                    a.status === 'submitted' ? 'cursor-pointer hover:bg-muted/30' : ''
                  )}
                  onClick={() => openDetail(a)}
                >
                  <TableCell className="font-medium">{a.quarter_label}</TableCell>
                  <TableCell className="capitalize">{customer.expat_type}</TableCell>
                  <TableCell>
                    <span className={cn(
                      'text-xs font-medium px-2.5 py-1 rounded-full',
                      a.status === 'submitted'
                        ? 'bg-emerald-500/15 text-emerald-600'
                        : 'bg-accent/15 text-accent'
                    )}>
                      {a.status}
                    </span>
                  </TableCell>
                  <TableCell className="text-muted-foreground">
                    {a.submitted_at
                      ? new Date(a.submitted_at).toLocaleDateString('en-US', {
                          year: 'numeric', month: 'short', day: 'numeric',
                        })
                      : '—'}
                  </TableCell>
                </TableRow>
              ))}
              {assignments.length === 0 && (
                <TableRow>
                  <TableCell colSpan={4} className="text-center text-muted-foreground py-8">
                    No assignments found.
                  </TableCell>
                </TableRow>
              )}
            </TableBody>
          </Table>
        </div>
      </div>

      {/* Response Detail Slide-over */}
      <Sheet
        open={selectedId !== null}
        onOpenChange={open => { if (!open) { setSelectedId(null); setDetail(null); } }}
      >
        <SheetContent side="right" className="w-full sm:max-w-lg overflow-y-auto">
          <SheetHeader>
            <SheetTitle>{customer.name}</SheetTitle>
            <SheetDescription>
              {detail?.quarterLabel} · {isNew ? 'New' : 'Existing'} Expat
            </SheetDescription>
          </SheetHeader>

          {detailLoading || !detail ? (
            <div className="flex items-center justify-center py-16 text-muted-foreground">
              <Loader2 className="w-5 h-5 animate-spin mr-2" /> Loading…
            </div>
          ) : (
            <div className="mt-6 space-y-6">
              {sectionKeys.map(section => {
                if (section === 'service_initiation' && !isNew) return null;
                const sectionQs = questions.filter(q => q.section === section);
                if (sectionQs.length === 0) return null;
                return (
                  <div key={section}>
                    <h3 className="text-sm font-semibold text-foreground mb-3 uppercase tracking-wide">
                      {sectionLabels[section]}
                    </h3>
                    <div className="space-y-3">
                      {sectionQs.map(q => {
                        const resp = detail.responses.find(r => r.question_id === q.id);
                        if (!resp) return null;
                        return (
                          <div key={q.id} className="flex items-start gap-3">
                            <span className="text-xs text-muted-foreground font-mono mt-0.5 w-6 shrink-0">
                              Q{q.question_number}
                            </span>
                            <div className="flex-1">
                              <p className="text-sm text-foreground leading-snug">{q.text}</p>
                              <div className="flex items-center gap-2 mt-1.5">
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
                        );
                      })}
                    </div>
                  </div>
                );
              })}
              {detail.comment && (
                <div>
                  <h3 className="text-sm font-semibold text-foreground mb-2 uppercase tracking-wide">
                    Comments
                  </h3>
                  <p className="text-sm text-muted-foreground bg-muted/50 rounded-lg p-3 leading-relaxed">
                    {detail.comment}
                  </p>
                </div>
              )}
            </div>
          )}
        </SheetContent>
      </Sheet>
    </div>
  );
}
