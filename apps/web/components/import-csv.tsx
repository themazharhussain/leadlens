"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import type { ImportResult } from "@leadlens/shared";
import { FileUp } from "lucide-react";
import Link from "next/link";
import { useRef, useState } from "react";
import { toast } from "sonner";
import { Spinner } from "@/components/states";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { api, errorMessage } from "@/lib/api";

const TEMPLATE = "name,website,industry,category,city,country,email,phone,address,linkedin\nRosie's Bakery,rosiesbakery.co.uk,Bakery,Food & drink,Leeds,GB,hello@rosiesbakery.co.uk,+44 113 000 0000,12 High Street,\n";

export function ImportCsvDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  const [file, setFile] = useState<File | null>(null);
  const [result, setResult] = useState<(ImportResult & { unknownHeaders: string[] }) | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const qc = useQueryClient();

  const upload = useMutation({
    mutationFn: async (f: File) => api.post<ImportResult & { unknownHeaders: string[] }>("/businesses/import", { csv: await f.text() }),
    onSuccess: (r) => {
      setResult(r);
      qc.invalidateQueries({ queryKey: ["businesses"] });
      qc.invalidateQueries({ queryKey: ["dashboard"] });
      toast.success(`Imported ${r.created} business${r.created === 1 ? "" : "es"}`);
    },
    onError: (e) => toast.error(errorMessage(e)),
  });

  const templateHref = `data:text/csv;charset=utf-8,${encodeURIComponent(TEMPLATE)}`;

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        if (!o) {
          setFile(null);
          setResult(null);
        }
        onOpenChange(o);
      }}
    >
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Import businesses from CSV</DialogTitle>
          <DialogDescription>
            Needs a <code className="font-mono text-foreground">name</code> column. Optional: website, industry, category, city, country, email, phone, address, description and social links. Duplicates are skipped.
          </DialogDescription>
        </DialogHeader>

        {!result ? (
          <div className="space-y-4">
            <button
              type="button"
              onClick={() => input.current?.click()}
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => {
                e.preventDefault();
                const f = e.dataTransfer.files[0];
                if (f) setFile(f);
              }}
              className="flex w-full flex-col items-center gap-2 rounded-xl border border-dashed border-border px-6 py-10 text-sm text-muted-foreground hover:border-primary hover:text-foreground"
            >
              <FileUp className="size-6" />
              {file ? <span className="font-medium text-foreground">{file.name}</span> : <span>Drop a .csv file here, or click to choose one</span>}
            </button>
            <input ref={input} type="file" accept=".csv,text/csv" className="hidden" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
            <a href={templateHref} download="leadlens-import-template.csv" className="text-xs text-muted-foreground underline hover:text-primary">
              Download a template
            </a>
          </div>
        ) : (
          <div className="space-y-3 text-sm">
            <p>
              <span className="font-bold text-primary">{result.created}</span> created · {result.duplicates.length} duplicates skipped · {result.errors.length} rows with errors
            </p>
            {result.unknownHeaders.length > 0 && <p className="text-xs text-warn">Ignored columns: {result.unknownHeaders.join(", ")}</p>}
            {(result.duplicates.length > 0 || result.errors.length > 0) && (
              <ul className="max-h-56 space-y-1 overflow-auto rounded-lg border border-border p-3 text-xs">
                {result.errors.map((e, i) => (
                  <li key={`e${i}`} className="text-bad">Row {e.row}: {e.message}</li>
                ))}
                {result.duplicates.map((d, i) => (
                  <li key={`d${i}`} className="text-muted-foreground">
                    {d.name} — {d.reason} (<Link className="underline" href={`/businesses/${d.existingId}`} onClick={() => onOpenChange(false)}>existing</Link>)
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}

        <DialogFooter>
          {result ? (
            <Button onClick={() => onOpenChange(false)}>Done</Button>
          ) : (
            <>
              <Button variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
              <Button disabled={!file || upload.isPending} onClick={() => file && upload.mutate(file)}>
                {upload.isPending && <Spinner />} Import
              </Button>
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
