import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";

interface StudioFeedbackProps {
  error: string;
  notice: string;
}

export function StudioFeedback({ error, notice }: StudioFeedbackProps) {
  if (!error && !notice) return null;

  return error ? (
    <Alert className="mt-4 rounded-[18px] border-2 border-coral/50 bg-coral/10" variant="destructive">
      <AlertTitle className="font-bold text-destructive">Could not complete that action</AlertTitle>
      <AlertDescription className="text-destructive/90">{error}</AlertDescription>
    </Alert>
  ) : (
    <Alert className="mt-4 rounded-[18px] border-2 border-primary/50 bg-primary/10 text-foreground" role="status">
      <AlertTitle className="font-bold text-foreground">Good pup!</AlertTitle>
      <AlertDescription className="text-foreground/85">{notice}</AlertDescription>
    </Alert>
  );
}
