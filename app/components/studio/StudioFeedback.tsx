import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";

interface StudioFeedbackProps {
  error: string;
  notice: string;
}

export function StudioFeedback({ error, notice }: StudioFeedbackProps) {
  if (!error && !notice) return null;

  return error ? (
    <Alert className="mt-4 rounded-lg border-[#d3aaa1] bg-[#f8eeeb] dark:border-red-400/20 dark:bg-red-950/40" variant="destructive">
      <AlertTitle className="text-[#8a3a2d] dark:text-red-200">Could not complete that action</AlertTitle>
      <AlertDescription className="text-[#8a3a2d] dark:text-red-200">{error}</AlertDescription>
    </Alert>
  ) : (
    <Alert className="mt-4 rounded-lg border-[#b9c6b7] bg-[#edf4ed] text-[#31583a] dark:border-emerald-400/20 dark:bg-emerald-950/40 dark:text-emerald-200" role="status">
      <AlertTitle>Done</AlertTitle>
      <AlertDescription className="text-[#31583a] dark:text-emerald-200">{notice}</AlertDescription>
    </Alert>
  );
}
