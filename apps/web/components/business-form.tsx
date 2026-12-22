"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { type BusinessDetail, businessCreateSchema, type BusinessSummary, normalizeWebsiteUrl } from "@leadlens/shared";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { type FormEvent, useState } from "react";
import { toast } from "sonner";
import { Spinner } from "@/components/states";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { ApiError, api, errorMessage } from "@/lib/api";

const FIELDS = [
  { name: "name", label: "Business name", required: true, placeholder: "Rosie's Bakery", span: 2 },
  { name: "websiteUrl", label: "Website", placeholder: "rosiesbakery.co.uk", span: 2, hint: "Leave empty if they don't have one — that's a lead too." },
  { name: "industry", label: "Industry", placeholder: "Bakery" },
  { name: "category", label: "Category", placeholder: "Food & drink" },
  { name: "city", label: "City", placeholder: "Leeds" },
  { name: "country", label: "Country", placeholder: "GB" },
  { name: "email", label: "Email", placeholder: "hello@example.com", type: "email" },
  { name: "phone", label: "Phone", placeholder: "+44 113 000 0000" },
  { name: "location", label: "Address", placeholder: "12 High Street, Leeds", span: 2 },
] as const;

type Values = Record<(typeof FIELDS)[number]["name"] | "description", string>;

function initial(b?: BusinessDetail | BusinessSummary | null): Values {
  return {
    name: b?.name ?? "",
    websiteUrl: b?.websiteUrl ?? "",
    industry: b?.industry ?? "",
    category: b?.category ?? "",
    city: b?.city ?? "",
    country: b?.country ?? "",
    email: b?.email ?? "",
    phone: b?.phone ?? "",
    location: b?.location ?? "",
    description: (b && "description" in b ? b.description : null) ?? "",
  };
}

export function BusinessFormDialog({ open, onOpenChange, business }: { open: boolean; onOpenChange: (o: boolean) => void; business?: BusinessDetail | null }) {
  const editing = Boolean(business);
  const [values, setValues] = useState<Values>(() => initial(business));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [duplicate, setDuplicate] = useState<string | null>(null);
  const qc = useQueryClient();
  const router = useRouter();

  const save = useMutation({
    mutationFn: (body: Values) => (editing ? api.patch<BusinessDetail>(`/businesses/${business!.id}`, body) : api.post<BusinessDetail>("/businesses", body)),
    onSuccess: (b) => {
      // Show the saved values straight away; the full refetch fills in the rest.
      if (editing) qc.setQueryData<BusinessDetail>(["business", b.id], (old) => (old ? { ...old, ...b } : old));
      qc.invalidateQueries({ queryKey: ["businesses"] });
      qc.invalidateQueries({ queryKey: ["business", b.id] });
      qc.invalidateQueries({ queryKey: ["dashboard"] });
      toast.success(editing ? "Business updated" : `${b.name} added`);
      onOpenChange(false);
      if (!editing) router.push(`/businesses/${b.id}`);
    },
    onError: (e) => {
      if (e instanceof ApiError && e.status === 409) {
        const d = e.details as { existingId?: string } | undefined;
        setDuplicate(d?.existingId ?? null);
      }
      if (e instanceof ApiError && e.status === 400 && Array.isArray(e.details)) {
        const map: Record<string, string> = {};
        for (const issue of e.details as { path?: string; message: string }[]) if (issue.path) map[issue.path.split(".")[0]] = issue.message;
        setErrors(map);
      }
      toast.error(errorMessage(e));
    },
  });

  function submit(e: FormEvent) {
    e.preventDefault();
    setDuplicate(null);
    const parsed = businessCreateSchema.safeParse(values);
    if (!parsed.success) {
      const map: Record<string, string> = {};
      for (const issue of parsed.error.issues) map[String(issue.path[0])] = issue.message;
      setErrors(map);
      return;
    }
    // Same check the API runs, so the message lands under the field instead of in a toast.
    if (values.websiteUrl.trim() && !normalizeWebsiteUrl(values.websiteUrl)) {
      setErrors({ websiteUrl: "Enter a public website address, like rosiesbakery.co.uk" });
      return;
    }
    setErrors({});
    save.mutate(values);
  }

  const set = (k: keyof Values) => (e: { target: { value: string } }) => setValues((v) => ({ ...v, [k]: e.target.value }));

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        if (o) {
          setValues(initial(business));
          setErrors({});
          setDuplicate(null);
        }
        onOpenChange(o);
      }}
    >
      <DialogContent className="sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>{editing ? "Edit business" : "Add a business"}</DialogTitle>
          <DialogDescription>{editing ? "Update the details LeadLens holds for this business." : "Add a real business you want to assess. Duplicates are detected by domain and name."}</DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} className="grid gap-4 sm:grid-cols-2" noValidate>
          {FIELDS.map((f) => (
            <div key={f.name} className={"span" in f && f.span === 2 ? "space-y-1.5 sm:col-span-2" : "space-y-1.5"}>
              <Label htmlFor={`bf-${f.name}`}>
                {f.label}
                {"required" in f && f.required && <span className="text-primary">*</span>}
              </Label>
              <Input
                id={`bf-${f.name}`}
                type={"type" in f ? f.type : "text"}
                value={values[f.name]}
                onChange={set(f.name)}
                placeholder={f.placeholder}
                aria-invalid={Boolean(errors[f.name])}
                autoFocus={f.name === "name"}
              />
              {errors[f.name] ? <p className="text-xs text-bad">{errors[f.name]}</p> : "hint" in f && f.hint ? <p className="text-xs text-muted-foreground">{f.hint}</p> : null}
            </div>
          ))}
          <div className="space-y-1.5 sm:col-span-2">
            <Label htmlFor="bf-description">Notes about the business</Label>
            <Textarea id="bf-description" value={values.description} onChange={set("description")} rows={3} placeholder="What they do, who they serve…" />
          </div>
          {duplicate && (
            <p className="text-sm text-warn sm:col-span-2">
              This business already exists.{" "}
              <Link className="underline" href={`/businesses/${duplicate}`} onClick={() => onOpenChange(false)}>Open the existing record</Link>
            </p>
          )}
          <DialogFooter className="sm:col-span-2">
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
            <Button type="submit" disabled={save.isPending}>
              {save.isPending && <Spinner />} {editing ? "Save changes" : "Add business"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
