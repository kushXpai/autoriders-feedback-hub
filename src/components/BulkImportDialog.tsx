import { useState, useRef } from 'react';
import { Upload, FileSpreadsheet, Download, X, Loader2 } from 'lucide-react';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { useToast } from '@/hooks/use-toast';
import { getAccessToken } from '@/lib/get-access-token';
import { parseCSV, toBulkRows, type BulkRow } from '@/lib/bulk-import';
import { cn } from '@/lib/utils';

// Small enough for one serverless call to finish well inside its time limit.
const BATCH_SIZE = 10;

interface BulkImportDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onImported: () => void;
  existingEmails: string[];
}

async function readRows(file: File): Promise<unknown[][]> {
  if (/\.csv$/i.test(file.name)) return parseCSV(await file.text());

  const XLSX = await import('xlsx');
  const workbook = XLSX.read(await file.arrayBuffer(), { type: 'array' });
  return XLSX.utils.sheet_to_json(workbook.Sheets[workbook.SheetNames[0]], {
    header: 1, defval: '', blankrows: true,
  });
}

export default function BulkImportDialog({ open, onOpenChange, onImported, existingEmails }: BulkImportDialogProps) {
  const { toast } = useToast();
  const fileRef = useRef<HTMLInputElement>(null);
  const [rows, setRows] = useState<BulkRow[]>([]);
  const [fileName, setFileName] = useState('');
  const [progress, setProgress] = useState<number | null>(null);
  // Outcome per file row number, filled in after an upload
  const [outcomes, setOutcomes] = useState<Record<number, string | null> | null>(null);

  const validRows = rows.filter(r => r.errors.length === 0);
  const uploading = progress !== null;

  const reset = () => { setRows([]); setFileName(''); setOutcomes(null); };

  const close = () => {
    if (uploading) return;
    reset();
    onOpenChange(false);
  };

  const processFile = async (file: File) => {
    if (!/\.(csv|xlsx?)$/i.test(file.name)) {
      toast({ title: 'Invalid file', description: 'Please upload a CSV or Excel file.', variant: 'destructive' });
      return;
    }
    try {
      const parsed = toBulkRows(await readRows(file), existingEmails);
      if (parsed.length === 0) {
        toast({ title: 'Empty file', description: 'The file has no data rows.', variant: 'destructive' });
        return;
      }
      setRows(parsed);
      setFileName(file.name);
    } catch (err: any) {
      toast({ title: 'Could not read file', description: err.message, variant: 'destructive' });
    }
  };

  const handleImport = async () => {
    const results: Record<number, string | null> = {};
    setProgress(0);

    for (let i = 0; i < validRows.length; i += BATCH_SIZE) {
      const batch = validRows.slice(i, i + BATCH_SIZE);
      try {
        const res = await fetch('/api/bulk-create-users', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${await getAccessToken()}`,
          },
          body: JSON.stringify({ users: batch.map(({ rowNum, errors, ...user }) => user) }),
        });
        const data = await res.json().catch(() => null);
        if (!res.ok || !data) throw new Error(data?.error ?? `Upload failed (${res.status})`);

        batch.forEach(r => { results[r.rowNum] = null; });
        // The API numbers rows from 1 within the batch it received
        (data.errors as { row: number; error: string }[]).forEach(e => {
          results[batch[e.row - 1].rowNum] = e.error;
        });
      } catch (err: any) {
        batch.forEach(r => { results[r.rowNum] = `${err.message}. Check the list before retrying.`; });
      }
      setProgress(Math.min(i + BATCH_SIZE, validRows.length));
    }

    setOutcomes(results);
    setProgress(null);

    const added = Object.values(results).filter(e => e === null).length;
    toast({
      title: 'Import finished',
      description: `${added} of ${validRows.length} customer(s) added.`,
      variant: added === validRows.length ? 'default' : 'destructive',
    });
    if (added > 0) onImported();
  };

  const downloadTemplate = () => {
    const csv = [
      'Name,Email,Phone,Expat Type,Active,Allocated Car,Registration Number,Start Date,End Date',
      'John Smith,john@company.com,+966550000000,new,true,Toyota Camry,ABC-1234,2027-01-01,2027-12-31',
    ].join('\n');
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }));
    const a = document.createElement('a');
    a.href = url; a.download = 'customer_import_template.csv'; a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <Dialog open={open} onOpenChange={v => (v ? onOpenChange(true) : close())}>
      <DialogContent className="max-w-2xl max-h-[85vh] flex flex-col">
        <DialogHeader>
          <DialogTitle>Bulk Import Customers</DialogTitle>
          <DialogDescription>
            Upload a CSV or Excel file. The phone number is the initial password unless the file has a Password column.
          </DialogDescription>
        </DialogHeader>

        {rows.length === 0 ? (
          <div className="space-y-4 py-2">
            <div
              onDragOver={e => e.preventDefault()}
              onDrop={e => { e.preventDefault(); const file = e.dataTransfer.files[0]; if (file) processFile(file); }}
              onClick={() => fileRef.current?.click()}
              className="border-2 border-dashed border-border rounded-xl p-10 text-center cursor-pointer hover:border-primary/50 hover:bg-muted/30"
            >
              <Upload className="w-10 h-10 mx-auto mb-3 text-muted-foreground" />
              <p className="text-sm font-medium text-foreground">Drop your file here or click to browse</p>
              <p className="text-xs text-muted-foreground mt-1">CSV, XLSX or XLS. Dates as YYYY-MM-DD.</p>
              <input ref={fileRef} type="file" accept=".csv,.xlsx,.xls" className="hidden"
                onChange={e => { const file = e.target.files?.[0]; if (file) processFile(file); e.target.value = ''; }} />
            </div>
            <button onClick={downloadTemplate} className="flex items-center gap-1.5 text-xs text-primary hover:underline mx-auto">
              <Download className="w-3.5 h-3.5" /> Download template
            </button>
          </div>
        ) : (
          <div className="flex-1 min-h-0 flex flex-col gap-3">
            <div className="flex items-center justify-between bg-muted/50 rounded-lg px-3 py-2">
              <div className="flex items-center gap-2">
                <FileSpreadsheet className="w-4 h-4 text-primary" />
                <span className="text-sm font-medium text-foreground">{fileName}</span>
                <span className="text-xs text-muted-foreground">
                  {validRows.length} ready, {rows.length - validRows.length} with errors
                </span>
              </div>
              <button onClick={reset} disabled={uploading} className="text-muted-foreground hover:text-destructive">
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex-1 overflow-auto rounded-lg border border-border">
              <Table>
                <TableHeader>
                  <TableRow className="hover:bg-transparent">
                    <TableHead className="w-8">Row</TableHead>
                    <TableHead>Name</TableHead>
                    <TableHead>Email</TableHead>
                    <TableHead>Phone</TableHead>
                    <TableHead>Result</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {rows.map(row => {
                    const failure = row.errors.join(', ') || outcomes?.[row.rowNum];
                    return (
                      <TableRow key={row.rowNum} className={cn(failure && 'bg-destructive/5')}>
                        <TableCell className="text-xs text-muted-foreground">{row.rowNum}</TableCell>
                        <TableCell className="text-sm">{row.name || '—'}</TableCell>
                        <TableCell className="text-sm">{row.email || '—'}</TableCell>
                        <TableCell className="text-sm text-muted-foreground">{row.phone || '—'}</TableCell>
                        <TableCell className={cn('text-xs', failure ? 'text-destructive' : 'text-emerald-600')}>
                          {failure || (outcomes ? 'Added' : 'Ready')}
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            </div>
          </div>
        )}

        {rows.length > 0 && (
          <DialogFooter>
            <Button variant="outline" onClick={close} disabled={uploading}>{outcomes ? 'Close' : 'Cancel'}</Button>
            {!outcomes && (
              <Button onClick={handleImport} disabled={uploading || validRows.length === 0} className="bg-accent hover:bg-accent/90 text-accent-foreground">
                {uploading
                  ? <><Loader2 className="w-4 h-4 mr-2 animate-spin" />{progress} of {validRows.length}…</>
                  : `Import ${validRows.length} Customer${validRows.length !== 1 ? 's' : ''}`}
              </Button>
            )}
          </DialogFooter>
        )}
      </DialogContent>
    </Dialog>
  );
}
