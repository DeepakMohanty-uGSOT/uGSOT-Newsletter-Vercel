import { useState } from "react";
import { Loader2 } from "lucide-react";
import { ApiError } from "@/lib/api-client/custom-fetch";
import { useDefaultPassword, useSetDefaultPassword } from "@/lib/adminApi";
import { useToast } from "@/hooks/use-toast";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";

interface DefaultPasswordDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export function DefaultPasswordDialog({ open, onOpenChange }: DefaultPasswordDialogProps) {
  const { data, isError } = useDefaultPassword(open);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Default password</DialogTitle>
          <DialogDescription>
            New admins get this password when you don't set one for them. They must replace it the first time
            they sign in. Changing it doesn't affect existing accounts.
          </DialogDescription>
        </DialogHeader>
        {data ? (
          <DefaultPasswordForm current={data.defaultPassword} onDone={() => onOpenChange(false)} />
        ) : isError ? (
          <p className="text-sm text-destructive">Could not load the default password.</p>
        ) : (
          <Skeleton className="h-9 w-full" />
        )}
      </DialogContent>
    </Dialog>
  );
}

function DefaultPasswordForm({ current, onDone }: { current: string; onDone: () => void }) {
  const { toast } = useToast();
  const mutation = useSetDefaultPassword();
  const [value, setValue] = useState(current);
  const [error, setError] = useState<string>();

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (value.trim().length < 8) {
      setError("Default password must be at least 8 characters");
      return;
    }
    mutation.mutate(value.trim(), {
      onSuccess: () => {
        toast({ title: "Default password updated" });
        onDone();
      },
      onError: (err) =>
        setError((err instanceof ApiError && (err.data as { error?: string } | null)?.error) || "Something went wrong"),
    });
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      <div className="space-y-2">
        <Label htmlFor="default-password">Default password</Label>
        <Input
          id="default-password"
          type="text"
          autoComplete="off"
          value={value}
          onChange={(e) => {
            setValue(e.target.value);
            setError(undefined);
          }}
        />
        {error && <p className="text-sm font-medium text-destructive">{error}</p>}
      </div>
      <DialogFooter>
        <Button type="submit" disabled={mutation.isPending || value.trim() === current}>
          {mutation.isPending && <Loader2 className="animate-spin" />}
          Save
        </Button>
      </DialogFooter>
    </form>
  );
}
