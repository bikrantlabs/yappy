import { Plus, UploadSimple } from "@phosphor-icons/react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import type { SubmitEvent } from "react";
import { useState } from "react";

interface AddVoiceDialogProps {
  voiceName: string;
  voicePath: string | null;
  isUploading: boolean;
  onVoiceNameChange: (name: string) => void;
  onPickVoiceFile: () => Promise<void>;
  onSubmit: (event: SubmitEvent<HTMLFormElement>) => void;
}

function fileNameFromPath(path: string): string {
  return path.split(/[\\/]/).pop() || path;
}

export function AddVoiceDialog({
  voiceName,
  voicePath,
  isUploading,
  onVoiceNameChange,
  onPickVoiceFile,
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
      <DialogContent className="w-[calc(100%-2rem)] gap-5 rounded-[26px] border-2 border-border bg-card p-6 text-[15px] text-card-foreground shadow-[0_10px_0_0_var(--sticker-shadow)] sm:max-w-[560px] sm:p-8">
        <DialogHeader className="gap-2 pr-8">
          <DialogTitle className="text-[24px] font-bold leading-tight tracking-[-0.015em]">Add a voice to the kennel</DialogTitle>
          <DialogDescription className="text-[15px] leading-relaxed text-muted-foreground">Upload a WAV or MP3 reference saved privately on this Mac.</DialogDescription>
        </DialogHeader>
        <form className="grid gap-5" onSubmit={handleSubmit}>
          <div className="grid gap-2">
            <label className="text-[14px] font-semibold" htmlFor="voice-name">Voice name</label>
            <Input
              id="voice-name"
              className="h-12 rounded-[16px] border-2 border-border bg-background px-4 text-[16px] text-foreground placeholder:text-muted-foreground focus-visible:border-primary focus-visible:ring-primary/20 dark:bg-background"
              value={voiceName}
              onChange={(event) => onVoiceNameChange(event.currentTarget.value)}
              maxLength={80}
              placeholder="e.g. Evening host"
            />
          </div>
          <div className="grid gap-2">
            <label className="text-[14px] font-semibold" htmlFor="voice-file">Reference audio</label>
            <button
              type="button"
              id="voice-file"
              onClick={() => void onPickVoiceFile()}
              className="grid min-h-16 w-full grid-cols-[22px_1fr_18px] items-center gap-2.5 rounded-[16px] border-2 border-dashed border-border bg-background px-4 text-left text-[15px] font-medium text-muted-foreground cursor-pointer transition-colors hover:border-primary focus-visible:border-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/20"
            >
              <UploadSimple size={18} weight="regular" aria-hidden="true" />
              <span className="truncate">{voicePath ? fileNameFromPath(voicePath) : "Choose an audio file"}</span>
              <Plus size={18} weight="bold" aria-hidden="true" />
            </button>
          </div>
          <p className="m-0 text-[13px] leading-5 text-muted-foreground">Up to 25 MB. WAV or MP3 only.</p>
          <Button type="submit" className="h-13 w-full rounded-[16px] border-2 border-[#145f69] bg-[#1d7a86] text-[16px] font-bold text-white transition-colors hover:bg-[#176c77] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 active:bg-[#145f69] disabled:cursor-not-allowed disabled:border-border disabled:bg-muted disabled:text-muted-foreground disabled:opacity-100" disabled={isUploading || !voiceName.trim() || !voicePath}>{isUploading ? "Saving voice" : "Save voice"}</Button>
        </form>
      </DialogContent>
    </Dialog>
  );
}
