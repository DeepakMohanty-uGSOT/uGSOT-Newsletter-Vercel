import { useState } from "react";
import { format } from "date-fns";
import { CheckCircle2, KeyRound, Loader2 } from "lucide-react";
import { describeBackup, geminiModelName, useCheckGemini, useGeminiSettings, type GeminiSettings } from "@/lib/geminiSettingsApi";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { GeminiProblemNotice } from "./GeminiProblemNotice";
import { GeminiSettingsDialog } from "./GeminiSettingsDialog";

function describeSource(settings: GeminiSettings): string {
  if (settings.source === "server") return "From the server's settings (GEMINI_API_KEY)";
  const when = settings.updatedAt ? ` on ${format(new Date(settings.updatedAt), "MMM d, yyyy, h:mm a")}` : "";
  return `Saved${settings.updatedByAdminEmail ? ` by ${settings.updatedByAdminEmail}` : ""}${when}`;
}

/** The Gemini section of the Settings page. Super admins only. */
export function GeminiSettingsCard() {
  const { data: settings, isError } = useGeminiSettings(true);
  const check = useCheckGemini();
  const [dialogOpen, setDialogOpen] = useState(false);

  return (
    <Card>
      <CardHeader>
        <CardTitle>AI (Google Gemini)</CardTitle>
        <CardDescription>The API key and model behind "Fill with AI" when you upload a newsletter.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {isError ? (
          <p className="text-sm text-destructive">Could not load the Gemini settings.</p>
        ) : !settings ? (
          <Skeleton className="h-12 w-full" />
        ) : (
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="flex min-w-0 items-center gap-3">
              <KeyRound className="h-5 w-5 shrink-0 text-muted-foreground" />
              <div className="min-w-0">
                <p className="font-medium">{settings.source ? `Key ending in ${settings.keyEnding}` : "No API key added yet"}</p>
                <p className="break-words text-sm text-muted-foreground">
                  {settings.source ? describeSource(settings) : "Add one to let AI read your newsletters."}
                </p>
                <p className="break-words text-sm text-muted-foreground">Model: {geminiModelName(settings.model)}</p>
              </div>
            </div>
            <div className="flex flex-wrap gap-2">
              {settings.source && (
                <Button variant="outline" onClick={() => check.mutate()} disabled={check.isPending}>
                  {check.isPending && <Loader2 className="animate-spin" />}
                  {check.isPending ? "Checking..." : "Check now"}
                </Button>
              )}
              <Button
                onClick={() => {
                  check.reset(); // An earlier check says nothing about a new key or model.
                  setDialogOpen(true);
                }}
              >
                {settings.source ? "Change key or model" : "Add key"}
              </Button>
            </div>
          </div>
        )}

        {check.isError ? (
          <p role="alert" className="text-sm text-destructive">Couldn't check Gemini. Try again.</p>
        ) : check.data?.problem ? (
          <GeminiProblemNotice problem={check.data.problem} />
        ) : check.data && settings ? (
          <p className="flex gap-2 text-sm">
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" />
            {check.data.backupModel
              ? `The key is working. ${describeBackup(settings.model, check.data.backupModel)}`
              : `The key and ${geminiModelName(settings.model)} are working.`}
          </p>
        ) : null}
      </CardContent>

      <GeminiSettingsDialog open={dialogOpen} onOpenChange={setDialogOpen} />
    </Card>
  );
}
