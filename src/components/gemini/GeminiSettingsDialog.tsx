import { useState } from "react";
import { Loader2 } from "lucide-react";
import { ApiError } from "@/lib/api-client/custom-fetch";
import {
  GEMINI_MODELS,
  describeBackup,
  geminiModelName,
  useGeminiSettings,
  useSaveGeminiSettings,
  type GeminiProblem,
  type GeminiSettings,
} from "@/lib/geminiSettingsApi";
import { useToast } from "@/hooks/use-toast";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { PasswordInput } from "@/components/ui/password-input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { GeminiProblemNotice } from "./GeminiProblemNotice";

const OTHER_MODEL = "other";

interface GeminiSettingsDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Called once a key and model that work have been saved. */
  onSaved?: () => void;
}

/** Adds or changes the Gemini API key and model. Super admins only. */
export function GeminiSettingsDialog({ open, onOpenChange, onSaved }: GeminiSettingsDialogProps) {
  const { data: settings, isError } = useGeminiSettings(open);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{settings?.source ? "Change Gemini key or model" : "Add Gemini API key"}</DialogTitle>
          <DialogDescription>
            Create or copy a key in{" "}
            <a href="https://aistudio.google.com/api-keys" target="_blank" rel="noreferrer" className="underline underline-offset-4">
              Google AI Studio
            </a>
            . The key and model are tried out before they're saved.
          </DialogDescription>
        </DialogHeader>
        {settings ? (
          <GeminiSettingsForm
            settings={settings}
            onDone={() => {
              onOpenChange(false);
              onSaved?.();
            }}
          />
        ) : isError ? (
          <p role="alert" className="text-sm text-destructive">Could not load the current settings. Close this and try again.</p>
        ) : (
          <Skeleton className="h-40 w-full" />
        )}
      </DialogContent>
    </Dialog>
  );
}

function GeminiSettingsForm({ settings, onDone }: { settings: GeminiSettings; onDone: () => void }) {
  const { toast } = useToast();
  const mutation = useSaveGeminiSettings();
  const isListed = GEMINI_MODELS.some((m) => m.id === settings.model);
  const [apiKey, setApiKey] = useState("");
  const [choice, setChoice] = useState(isListed ? settings.model : OTHER_MODEL);
  const [otherModel, setOtherModel] = useState(isListed ? "" : settings.model);
  const [error, setError] = useState<string>();
  // The settings were saved, but Gemini can't be used with them at the moment.
  const [problem, setProblem] = useState<GeminiProblem | null>(null);

  const model = (choice === OTHER_MODEL ? otherModel : choice).trim();
  const hasChanges = Boolean(apiKey.trim()) || model !== settings.model;
  const canSave = Boolean(model) && hasChanges && Boolean(settings.source || apiKey.trim());

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    // This dialog can open from inside the newsletter form. React passes the
    // submit on to that form too, which would upload the newsletter.
    e.stopPropagation();
    setError(undefined);
    setProblem(null);
    mutation.mutate(
      { apiKey: apiKey.trim() || undefined, model },
      {
        onSuccess: (result) => {
          if (result.problem) {
            setApiKey("");
            setProblem(result.problem);
            return;
          }
          const savedModel = result.settings.model;
          toast({
            title: "Gemini settings saved",
            description: result.backupModel
              ? describeBackup(savedModel, result.backupModel)
              : `${geminiModelName(savedModel)} is working and ready to use.`,
            duration: result.backupModel ? 12_000 : undefined,
          });
          onDone();
        },
        onError: (err) =>
          setError((err instanceof ApiError && (err.data as { error?: string } | null)?.error) || "Something went wrong. Try again."),
      },
    );
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      <div className="space-y-2">
        <Label htmlFor="gemini-key">API key</Label>
        <PasswordInput
          id="gemini-key"
          autoComplete="off"
          spellCheck={false}
          placeholder={settings.source ? `Leave blank to keep the key ending in ${settings.keyEnding}` : "Paste the key here"}
          value={apiKey}
          onChange={(e) => {
            setApiKey(e.target.value);
            setError(undefined);
          }}
        />
      </div>

      <div className="space-y-2">
        <Label htmlFor="gemini-model">Model</Label>
        <Select
          value={choice}
          onValueChange={(value) => {
            setChoice(value);
            setError(undefined);
          }}
        >
          <SelectTrigger id="gemini-model">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {GEMINI_MODELS.map(({ id, name, note }) => (
              <SelectItem key={id} value={id}>
                {name} <span className="text-muted-foreground">({note})</span>
              </SelectItem>
            ))}
            <SelectItem value={OTHER_MODEL}>Other model...</SelectItem>
          </SelectContent>
        </Select>
        {choice === OTHER_MODEL && (
          <>
            <Input
              aria-label="Model code"
              autoComplete="off"
              spellCheck={false}
              placeholder="gemini-3.6-flash"
              value={otherModel}
              onChange={(e) => {
                setOtherModel(e.target.value);
                setError(undefined);
              }}
            />
            <p className="text-sm text-muted-foreground">
              Copy the model code from{" "}
              <a href="https://ai.google.dev/gemini-api/docs/models" target="_blank" rel="noreferrer" className="underline underline-offset-4">
                Google's list of models
              </a>
              .
            </p>
          </>
        )}
      </div>

      {error && <p role="alert" className="text-sm font-medium text-destructive">{error}</p>}
      {problem && (
        <div className="space-y-2">
          <p className="text-sm">Your changes were saved, but Gemini can't be used right now:</p>
          <GeminiProblemNotice problem={problem} />
        </div>
      )}
      <DialogFooter>
        <Button type="submit" disabled={mutation.isPending || !canSave}>
          {mutation.isPending && <Loader2 className="animate-spin" />}
          {mutation.isPending ? "Checking..." : "Check and save"}
        </Button>
      </DialogFooter>
    </form>
  );
}
