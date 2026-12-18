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
      <DialogTrigger render={<Button variant="outline" className="h-9 shrink-0 gap-2 rounded-[10px] px-3 text-[13px] dark:border-white/12 dark:bg-[#151513] dark:text-[#f1eee7] dark:hover:bg-[#1d1d1a]" />}>
        <Plus size={16} weight="regular" />
        Add voice
      </DialogTrigger>
      <DialogContent className="rounded-[14px] p-5 dark:border dark:border-white/10 dark:bg-[#151513] dark:text-[#f1eee7]">
        <DialogHeader>
          <DialogTitle>Add a voice</DialogTitle>
          <DialogDescription className="dark:text-[#8e897d]">Upload a WAV or MP3 reference saved privately on this Mac.</DialogDescription>
        </DialogHeader>
        <form className="grid gap-4" onSubmit={handleSubmit}>
          <div className="grid gap-2">
            <label className="text-[13px] font-medium" htmlFor="voice-name">Voice name</label>
            <Input
              id="voice-name"
              className="h-11 rounded-[10px] border-[#e3ded2] bg-[#faf8f4] px-3 text-[14px] dark:border-white/10 dark:bg-[#10110f] dark:text-[#f1eee7]"
              value={voiceName}
              onChange={(event) => onVoiceNameChange(event.currentTarget.value)}
              maxLength={80}
              placeholder="e.g. Evening host"
            />
          </div>
          <div className="grid gap-2">
            <label className="text-[13px] font-medium" htmlFor="voice-file">Reference audio</label>
            <label className="grid min-h-14 grid-cols-[20px_1fr_16px] items-center gap-2 rounded-[10px] border border-dashed border-[#bbb8ad] px-3 text-[13px] text-[#7b776c] cursor-pointer dark:border-white/15 dark:bg-[#10110f] dark:text-[#8e897d]" htmlFor="voice-file">
              <UploadSimple size={16} weight="regular" aria-hidden="true" />
              <span className="truncate">{voiceFile ? voiceFile.name : "Choose an audio file"}</span>
              <Plus size={16} weight="bold" aria-hidden="true" />
            </label>
            <input className="sr-only" id="voice-file" type="file" accept=".wav,.mp3,audio/wav,audio/mpeg" onChange={(event) => onVoiceFileChange(event.currentTarget.files?.[0] ?? null)} required />
          </div>
          <p className="m-0 text-[12px] leading-4 text-[#7b776c] dark:text-[#8e897d]">Up to 25 MB. WAV or MP3 only.</p>
          <Button type="submit" className="h-11 w-full rounded-[10px] bg-[#1b1a17] text-[#f3f0e9] dark:bg-[#232321] dark:text-[#f1eee7]" disabled={isUploading || !voiceName.trim() || !voiceFile}>{isUploading ? "Saving voice" : "Save voice"}</Button>
        </form>
      </DialogContent>
    </Dialog>
  );
}
