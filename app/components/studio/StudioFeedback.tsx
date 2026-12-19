import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";

interface StudioFeedbackProps {
  error: string;
  notice: string;
}

export function StudioFeedback({ error, notice }: StudioFeedbackProps) {
  if (!error && !notice) return null;

  return error ? (
    <Alert className="fixed bottom-5 right-5 z-50 w-[min(360px,calc(100vw-2.5rem))] rounded-[18px] border-2 border-coral/50 bg-card shadow-[0_10px_30px_rgba(58,33,28,0.2)]" variant="destructive">
      <AlertTitle className="font-bold text-destructive">Could not complete that action</AlertTitle>
      <AlertDescription className="text-destructive/90">{error}</AlertDescription>
    </Alert>
  ) : (
    <Alert className="fixed bottom-5 right-5 z-50 w-[min(360px,calc(100vw-2.5rem))] rounded-[18px] border-2 border-primary/50 bg-card text-foreground shadow-[0_10px_30px_rgba(58,33,28,0.2)]" role="status">
      <AlertTitle className="font-bold text-foreground">Good pup!</AlertTitle>
      <AlertDescription className="text-foreground/85">{notice}</AlertDescription>
    </Alert>
  );
}
