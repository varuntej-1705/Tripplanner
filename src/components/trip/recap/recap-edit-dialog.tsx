"use client";

import * as React from "react";
import { GripVertical, Plus, Trash2 } from "lucide-react";
import { useTrip } from "@/components/trip/trip-context";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Spinner } from "@/components/ui/feedback";
import { FieldError, FieldHint, Input, Label, Textarea } from "@/components/ui/input";
import { useAction, useBackend } from "@/lib/hooks/provider";

const MAX_HIGHLIGHTS = 12;
const MAX_HIGHLIGHT_LEN = 200;

export function RecapEditDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (v: boolean) => void }) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      {/* Fresh form per opening, seeded from the saved recap. */}
      {open ? <RecapEditForm onOpenChange={onOpenChange} /> : null}
    </Dialog>
  );
}

function RecapEditForm({ onOpenChange }: { onOpenChange: (v: boolean) => void }) {
  const backend = useBackend();
  const { bundle, tripId } = useTrip();
  const recap = bundle.recap;

  const [title, setTitle] = React.useState(() => recap?.title ?? "");
  const [story, setStory] = React.useState(() => recap?.story ?? "");
  const [highlights, setHighlights] = React.useState<string[]>(() => recap?.highlights ?? []);
  const [draft, setDraft] = React.useState("");
  const [errors, setErrors] = React.useState<Record<string, string>>({});

  const save = useAction(
    (patch: Parameters<typeof backend.saveRecap>[1]) => backend.saveRecap(tripId, patch),
    { success: "Recap saved", onSuccess: () => onOpenChange(false) },
  );

  const addHighlight = () => {
    const text = draft.trim();
    if (!text) return;
    if (text.length > MAX_HIGHLIGHT_LEN) {
      setErrors((e) => ({ ...e, highlights: `Keep each highlight to ${MAX_HIGHLIGHT_LEN} characters or fewer.` }));
      return;
    }
    if (highlights.length >= MAX_HIGHLIGHTS) {
      setErrors((e) => ({ ...e, highlights: `You can list up to ${MAX_HIGHLIGHTS} highlights.` }));
      return;
    }
    setHighlights((h) => [...h, text]);
    setDraft("");
    setErrors((e) => {
      const next = { ...e };
      delete next.highlights;
      return next;
    });
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const next: Record<string, string> = {};
    const t = title.trim();
    const s = story.trim();
    if (t.length > 0 && t.length < 3) next.title = "Give the recap a title of at least 3 characters — or leave it empty.";
    if (t.length > 120) next.title = "Keep the title to 120 characters or fewer.";
    if (s.length > 0 && s.length < 40) next.story = "Tell a little more — the story needs at least 40 characters, or leave it empty.";
    if (s.length > 4000) next.story = "Keep the story under 4,000 characters.";
    const cleaned = highlights.map((h) => h.trim()).filter(Boolean);
    if (cleaned.length > MAX_HIGHLIGHTS) next.highlights = `You can list up to ${MAX_HIGHLIGHTS} highlights.`;
    if (cleaned.some((h) => h.length > MAX_HIGHLIGHT_LEN)) next.highlights = `Keep each highlight to ${MAX_HIGHLIGHT_LEN} characters or fewer.`;
    // Pull in an un-added draft so people don't lose what they typed.
    const maybeDraft = draft.trim();
    if (maybeDraft && cleaned.length < MAX_HIGHLIGHTS && maybeDraft.length <= MAX_HIGHLIGHT_LEN) cleaned.push(maybeDraft);
    setErrors(next);
    if (Object.keys(next).length > 0) return;

    await save.run({
      title: t || null,
      story: s || null,
      highlights: cleaned,
    });
  };

  return (
    <DialogContent className="max-h-[92dvh] overflow-y-auto sm:max-w-2xl">
      <DialogHeader>
        <DialogTitle>Edit the recap</DialogTitle>
          <DialogDescription>
            Write the story of the trip for everyone to keep. Only owners and planners can edit this; anyone can add photos.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={submit} className="space-y-4" noValidate>
          <div className="space-y-1.5">
            <Label htmlFor="recap-title">Title</Label>
            <Input
              id="recap-title"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              maxLength={120}
              placeholder="e.g. Four days, 25 stops and one very rainy Tuesday"
              aria-invalid={!!errors.title || undefined}
              aria-describedby={errors.title ? "recap-title-error" : "recap-title-hint"}
            />
            {errors.title ? (
              <FieldError id="recap-title-error">{errors.title}</FieldError>
            ) : (
              <FieldHint id="recap-title-hint">Optional. Between 3 and 120 characters. {title.length}/120</FieldHint>
            )}
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="recap-story">The story</Label>
            <Textarea
              id="recap-story"
              value={story}
              onChange={(e) => setStory(e.target.value)}
              rows={7}
              maxLength={4000}
              placeholder="What happened, who made it memorable, what went sideways and how you bent instead of breaking…"
              aria-invalid={!!errors.story || undefined}
              aria-describedby={errors.story ? "recap-story-error" : "recap-story-hint"}
            />
            {errors.story ? (
              <FieldError id="recap-story-error">{errors.story}</FieldError>
            ) : (
              <FieldHint id="recap-story-hint">
                Optional. Between 40 and 4,000 characters. {story.trim().length}/4000
              </FieldHint>
            )}
          </div>

          <fieldset className="space-y-2.5">
            <legend className="text-sm font-semibold leading-none">Highlights</legend>
            <p className="text-xs leading-relaxed text-muted-foreground">
              The moments you’ll retell. Up to {MAX_HIGHLIGHTS}, each {MAX_HIGHLIGHT_LEN} characters or fewer.
            </p>

            {highlights.length === 0 ? (
              <p className="rounded-xl border-2 border-dashed border-line/25 px-3.5 py-3 text-xs text-muted-foreground">
                No highlights yet. Add the first one below.
              </p>
            ) : (
              <ul className="space-y-1.5">
                {highlights.map((h, i) => (
                  <li key={i} className="flex items-start gap-2 rounded-xl border-2 border-line/15 bg-muted/30 px-3 py-2">
                    <GripVertical className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden />
                    <span className="min-w-0 flex-1 text-sm leading-snug">{h}</span>
                    <span className="shrink-0 font-mono text-[10px] font-semibold text-muted-foreground">{h.length}/{MAX_HIGHLIGHT_LEN}</span>
                    <Button
                      type="button"
                      size="iconXs"
                      variant="ghost"
                      aria-label={`Remove highlight ${i + 1}`}
                      onClick={() => setHighlights((list) => list.filter((_, idx) => idx !== i))}
                    >
                      <Trash2 aria-hidden />
                    </Button>
                  </li>
                ))}
              </ul>
            )}

            <div className="flex flex-col gap-2 sm:flex-row sm:items-start">
              <div className="flex-1 space-y-1">
                <Label htmlFor="recap-highlight-draft" className="sr-only">
                  Add a highlight
                </Label>
                <Input
                  id="recap-highlight-draft"
                  value={draft}
                  onChange={(e) => setDraft(e.target.value)}
                  maxLength={MAX_HIGHLIGHT_LEN}
                  placeholder="e.g. Cervejaria Ramiro: garlic prawns and one giant crab"
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      addHighlight();
                    }
                  }}
                />
              </div>
              <Button
                type="button"
                variant="outline"
                disabled={!draft.trim() || highlights.length >= MAX_HIGHLIGHTS}
                onClick={addHighlight}
              >
                <Plus aria-hidden /> Add highlight
              </Button>
            </div>
            {errors.highlights ? <FieldError>{errors.highlights}</FieldError> : null}
          </fieldset>

          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={save.pending}>
              {save.pending ? <Spinner className="size-4" /> : null}
              {save.pending ? "Saving…" : "Save recap"}
            </Button>
          </DialogFooter>
        </form>
    </DialogContent>
  );
}
