import { useContext, useState, type ReactNode } from "react";
import { ArrowUpToLine, LogIn, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { IconButton } from "@/components/ui/icon-button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import { AI_PLANS, useAccountAction, useAiPlans, type AiPlan, type PlanAccount } from "@/lib/ai/ai";
import { isDesktop, openExternal } from "@/lib/native/platform";
import { openPlanLogin } from "@/lib/native/planLogin";
import { NoteNavigateContext } from "@/modules/tasks/TaskNoteLink";
import { errorText } from "@/lib/values";

type RowType = (props: { title: string; description: string; children: ReactNode }) => ReactNode;

const PLANS: Record<AiPlan, { title: string; program: string; get: string; about: string; many: boolean }> = {
  claude: { title: "Claude subscription", program: "Claude Code", get: "https://code.claude.com/docs/en/setup", many: true, about: "Runs everything set to Claude through your own Claude Code and on your plan, not the API key." },
  codex: { title: "Codex plan", program: "Codex", get: "https://developers.openai.com/codex/cli", many: true, about: "Runs everything set to Codex through your own Codex and on your ChatGPT plan." },
  gemini: { title: "Gemini plan", program: "Antigravity", get: "https://antigravity.google/docs/cli", many: false, about: "Runs everything set to Gemini through your own Antigravity CLI and on your Google plan. Text only, and Antigravity keeps one account per computer." },
};

const accountState = (a: PlanAccount) => (!a.signedIn ? "Signed out" : a.limited ? "At its limit" : a.plan ? `${a.plan[0].toUpperCase()}${a.plan.slice(1)} plan` : "Signed in");

function PlanRow({ Row, plan, children }: { Row: RowType; plan: AiPlan; children?: ReactNode }) {
  const { title, program, get, about, many } = PLANS[plan];
  const plans = useAiPlans();
  const act = useAccountAction();
  const navigate = useContext(NoteNavigateContext);
  const [name, setName] = useState<string | null>(null);
  const [leaving, setLeaving] = useState<PlanAccount | null>(null);
  const [opening, setOpening] = useState(false);
  const state = plans.data?.[plan];
  const failed = (err: unknown) => toast.error(`Could not change ${title}`, { description: errorText(err) });
  const busy = opening || act.isPending;

  const signIn = async (env: Record<string, string>) => {
    setOpening(true);
    try {
      await openPlanLogin(plan, env);
    } catch (err) {
      failed(err);
    } finally {
      setOpening(false);
    }
  };
  const add = () => {
    if (busy || !name?.trim()) return;
    act.mutate({ action: "add", plan, name: name.trim() }, {
      onSuccess: ({ added }) => {
        setName(null);
        if (added && isDesktop()) void signIn(added.env);
      },
      onError: failed,
    });
  };

  return (
    <div className="space-y-2 py-3 first:pt-0">
      <Row title={title} description={plans.isError ? `Could not check ${program}: ${plans.error.message}` : state && !state.installed ? `Needs ${program} on this computer. ${about}` : `${about} Luna never sees the sign-in.`}>
        {state && !state.installed && (
          <Button size="sm" variant="outline" onClick={() => void openExternal(get)}>
            Get {program}
          </Button>
        )}
        {many && state?.installed && isDesktop() && name === null && <IconButton icon={Plus} label={`Add a ${title} account`} onClick={() => setName("")} disabled={busy} />}
        {children}
      </Row>
      {plans.isPending && <Skeleton className="h-10 w-full rounded-lg" />}
      {state?.installed && (
        <ul className="space-y-2">
          {state.accounts.map((a, i) => (
            <li key={a.id} className="flex min-h-10 items-center gap-2 rounded-lg border border-border/50 bg-background/20 px-3 py-1">
              <span className="min-w-0 flex-1 truncate text-sm">{a.name}</span>
              <span className={`shrink-0 text-xs ${a.signedIn && !a.limited ? "text-muted-foreground" : "text-amber-500"}`}>{accountState(a)}</span>
              {!a.signedIn && isDesktop() && <IconButton small icon={LogIn} label={`Sign in to ${a.name}`} onClick={() => void signIn(a.env)} disabled={busy} />}
              {i > 0 && <IconButton small icon={ArrowUpToLine} label={`Use ${a.name} first`} onClick={() => act.mutate({ action: "first", plan, id: a.id }, { onError: failed })} disabled={busy} />}
              {!a.main && <IconButton small icon={Trash2} label={`Remove ${a.name}`} onClick={() => setLeaving(a)} disabled={busy} />}
            </li>
          ))}
        </ul>
      )}
      {name !== null && (
        <form
          className="flex items-center gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            add();
          }}
        >
          <Input autoFocus className="h-8 flex-1" aria-label={`Name of the new ${title} account`} placeholder="Name, such as Work" maxLength={40} value={name} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === "Escape" && setName(null)} />
          <Button type="submit" size="sm" disabled={busy || !name.trim()}>
            Add and sign in
          </Button>
          <Button type="button" size="sm" variant="outline" onClick={() => setName(null)}>
            Cancel
          </Button>
        </form>
      )}
      <AlertDialog open={leaving !== null} onOpenChange={(open) => !open && setLeaving(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Remove {leaving?.name}?</AlertDialogTitle>
            <AlertDialogDescription>Its sign-in is deleted from this computer. The account itself is not touched.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Keep</AlertDialogCancel>
            <AlertDialogAction onClick={() => leaving && act.mutate({ action: "remove", plan, id: leaving.id }, { onError: failed })}>Remove</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

export function AiPlans({ Row, claudeSwitch }: { Row: RowType; claudeSwitch: ReactNode }) {
  const plans = useAiPlans();
  const act = useAccountAction();
  const several = AI_PLANS.some((p) => (plans.data?.[p].accounts.length ?? 0) > 1);
  return (
    <>
      {AI_PLANS.map((plan) => (
        <PlanRow key={plan} Row={Row} plan={plan}>
          {plan === "claude" && claudeSwitch}
        </PlanRow>
      ))}
      {several && (
        <Row title="Try the next account at a limit" description="When an account reaches its plan limit, the next one of the same plan answers. The first in each list is used first. Luna never moves to another provider by itself.">
          <Switch
            checked={plans.data?.next ?? true}
            onCheckedChange={(on) => act.mutate({ action: "next", on }, { onError: (err) => toast.error("Could not save that", { description: err.message }) })}
            aria-label="Try the next account at a limit"
          />
        </Row>
      )}
    </>
  );
}
