import { Plus, UploadSimple } from "@phosphor-icons/react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import type { SubmitEvent } from "react";
import { useState } from "react";

interface AddVoiceDialogProps {
  voiceName: string;
  voiceFile: File | null;
  isUploading: boolean;
  onVoiceNameChange: (name: string) => void;
  onVoiceFileChange: (file: File | null) => void;
  onSubmit: (event: SubmitEvent<HTMLFormElement>) => void;
}

export function AddVoiceDialog({
  voiceName,
  voiceFile,
  isUploading,
  onVoiceNameChange,
  onVoiceFileChange,
  onSubmit,
}: AddVoiceDialogProps) {
  const [isOpen, setIsOpen] = useState(false);

  function handleSubmit(event: SubmitEvent<HTMLFormElement>) {
    onSubmit(event);
    setIsOpen(false);
  }

  return (
    <Dialog open={isOpen} onOpenChange={setIsOpen}>
      <DialogTrigger render={<Button variant="outline" className="h-9 shrink-0 gap-1.5 rounded-[12px] border-2 border-border bg-secondary px-2.5 text-[12px] font-semibold text-secondary-foreground shadow-[0_3px_0_0_var(--sticker-shadow)] hover:border-primary hover:bg-background dark:border-border dark:bg-secondary dark:text-secondary-foreground dark:hover:bg-background" />}>
        <Plus size={16} weight="regular" />
        Add voice
      </DialogTrigger>
      <DialogContent className="rounded-[22px] border-2 border-border bg-card p-5 text-card-foreground shadow-[0_10px_0_0_var(--sticker-shadow)]">
        <DialogHeader>
          <DialogTitle className="text-[17px] font-bold">Add a voice to the kennel</DialogTitle>
          <DialogDescription className="text-muted-foreground">Upload a WAV or MP3 reference saved privately on this Mac.</DialogDescription>
        </DialogHeader>
        <form className="grid gap-4" onSubmit={handleSubmit}>
          <div className="grid gap-2">
            <label className="text-[13px] font-semibold" htmlFor="voice-name">Voice name</label>
            <Input
              id="voice-name"
              className="h-11 rounded-[14px] border-2 border-border bg-background px-3 text-[14px] text-foreground placeholder:text-muted-foreground focus-visible:border-primary focus-visible:ring-primary/20 dark:bg-background"
              value={voiceName}
              onChange={(event) => onVoiceNameChange(event.currentTarget.value)}
              maxLength={80}
              placeholder="e.g. Evening host"
            />
          </div>
          <div className="grid gap-2">
            <label className="text-[13px] font-semibold" htmlFor="voice-file">Reference audio</label>
            <label className="grid min-h-14 grid-cols-[20px_1fr_16px] items-center gap-2 rounded-[14px] border-2 border-dashed border-border bg-background px-3 text-[13px] font-medium text-muted-foreground cursor-pointer transition-colors focus-within:border-primary focus-within:ring-2 focus-within:ring-primary/20" htmlFor="voice-file">
              <UploadSimple size={16} weight="regular" aria-hidden="true" />
              <span className="truncate">{voiceFile ? voiceFile.name : "Choose an audio file"}</span>
              <Plus size={16} weight="bold" aria-hidden="true" />
            </label>
            <input className="sr-only" id="voice-file" type="file" accept=".wav,.mp3,audio/wav,audio/mpeg" onChange={(event) => onVoiceFileChange(event.currentTarget.files?.[0] ?? null)} required />
          </div>
          <p className="m-0 text-[12px] leading-4 text-muted-foreground">Up to 25 MB. WAV or MP3 only.</p>
          <Button type="submit" className="h-11 w-full rounded-[14px] border-2 border-cocoa bg-primary text-[14px] font-bold text-primary-foreground shadow-[0_4px_0_0_var(--button-shadow)] transition-[transform,box-shadow,filter] hover:-translate-y-0.5 hover:brightness-105 active:translate-y-0.5 active:shadow-none disabled:cursor-not-allowed disabled:border-border disabled:bg-muted disabled:text-muted-foreground disabled:shadow-none disabled:opacity-100" disabled={isUploading || !voiceName.trim() || !voiceFile}>{isUploading ? "Saving voice" : "Save voice"}</Button>
        </form>
      </DialogContent>
    </Dialog>
  );
}
