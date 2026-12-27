import { useEffect, useState, type KeyboardEvent } from "react";
import { useAppActions, useFinancialCategories, useTaskCategories, useTasks, useTransactions, type FinancialCategory } from "@/contexts/AppContext";
import { DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { buttonVariants } from "@/components/ui/button";
import { ModalDialog } from "@/components/ui/modal-dialog";
import { GLASS_ICON_BUTTON, IconButton } from "@/components/ui/icon-button";
import { NumberInput } from "@/components/ui/number-input";
import { ColorSwatchButton } from "@/components/ui/color-picker";
import { useDebouncedValue } from "@/lib/utils";
import { AnimatePresence } from "framer-motion";
import { X, Plus, Trash2, Settings } from "lucide-react";
import { useShortcut } from "@/hooks/useShortcut";

type Mode = "task" | "financial";

interface CategoryManagerProps {
  mode: Mode;
  onClose: () => void;
}

const presetColors = [
  "hsl(239 84% 67%)", "hsl(160 84% 39%)", "hsl(340 82% 52%)",
  "hsl(45 93% 47%)", "hsl(25 95% 53%)", "hsl(200 80% 50%)",
  "hsl(280 70% 60%)", "hsl(30 60% 40%)", "hsl(10 80% 55%)",
];

const budgetText = (budget: number | null | undefined) => (budget == null ? "" : String(budget));

function FinancialRow({ cat, onRemove }: { cat: FinancialCategory; onRemove: () => void }) {
  const { updateFinancialCategory } = useAppActions();
  const [nameDraft, setNameDraft] = useState(cat.name);
  const [budgetDraft, setBudgetDraft] = useState(budgetText(cat.budget));
  useEffect(() => setNameDraft(cat.name), [cat.name]);
  useEffect(() => setBudgetDraft(budgetText(cat.budget)), [cat.budget]);
  const [colorDraft, setColorDraft] = useState(cat.color);
  const settledColor = useDebouncedValue(colorDraft, 300);
  useEffect(() => {
    if (settledColor !== cat.color) updateFinancialCategory(cat.id, { color: settledColor });
  }, [settledColor, cat.color, cat.id, updateFinancialCategory]);

  const commitName = () => {
    const next = nameDraft.trim();
    if (!next) return setNameDraft(cat.name);
    if (next !== cat.name) updateFinancialCategory(cat.id, { name: next });
  };
  const commitBudget = () => {
    const next = budgetDraft.trim() === "" ? null : Number(budgetDraft);
    if (next !== null && !(next >= 0)) return setBudgetDraft(budgetText(cat.budget));
    if (next !== (cat.budget ?? null)) updateFinancialCategory(cat.id, { budget: next });
  };
  const enterBlurs = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter") e.currentTarget.blur();
  };

  return (
    <div className="flex items-center gap-3 p-3 rounded-lg bg-secondary/30 group">
      <ColorSwatchButton
        value={colorDraft}
        onChange={setColorDraft}
        label={`Colour for ${cat.name}`}
        swatches={presetColors}
        className="w-3 h-3 rounded-full"
      />
      <input
        value={nameDraft}
        aria-label={`Name of ${cat.name}`}
        onChange={(e) => setNameDraft(e.target.value)}
        onBlur={commitName}
        onKeyDown={enterBlurs}
        className="flex-1 min-w-0 bg-transparent text-sm font-medium outline-none focus:ring-1 focus:ring-primary/50 rounded px-1"
      />
      <NumberInput
        unstyled
        min={0}
        value={budgetDraft}
        placeholder="Budget/mo"
        onChange={(e) => setBudgetDraft(e.target.value)}
        onBlur={commitBudget}
        onKeyDown={enterBlurs}
        aria-label={`Monthly budget for ${cat.name}`}
        data-private
        className="w-24 bg-secondary/50 rounded-lg px-2 py-1 text-xs text-right outline-none focus:ring-1 focus:ring-primary/50"
      />
      <button
        onClick={onRemove}
        aria-label={`Delete ${cat.name}`}
        className="opacity-0 group-hover:opacity-100 transition-opacity text-muted-foreground hover:text-destructive"
      >
        <Trash2 className="w-3.5 h-3.5" />
      </button>
    </div>
  );
}

export default function CategoryManager({ mode, onClose }: CategoryManagerProps) {
  const taskCategories = useTaskCategories();
  const financialCategories = useFinancialCategories();
  const {
    addTaskCategory, addFinancialCategory,
    deleteTaskCategory, deleteFinancialCategory,
  } = useAppActions();

  const categories = mode === "task" ? taskCategories : financialCategories;
  const [name, setName] = useState("");
  const [color, setColor] = useState(presetColors[0]);
  const [hexInput, setHexInput] = useState("");

  const add = () => {
    if (!name.trim()) return;
    if (mode === "task") addTaskCategory({ name: name.trim(), color });
    else addFinancialCategory({ name: name.trim(), color });
    setName("");
  };

  const [doomed, setDoomed] = useState<FinancialCategory | null>(null);
  const [removing, setRemoving] = useState(false);
  const taskCount = useTasks((tasks) => tasks.filter((t) => t.categoryId === doomed?.id).length);
  const transactionCount = useTransactions((txs) => txs.filter((t) => t.categoryId === doomed?.id).length);
  const count = mode === "task" ? taskCount : transactionCount;
  const items = `${count} ${mode === "task" ? "task" : "transaction"}${count === 1 ? "" : "s"}`;
  const ask = (cat: FinancialCategory) => {
    setDoomed(cat);
    setRemoving(true);
  };
  const remove = () => {
    if (!doomed) return;
    if (mode === "task") deleteTaskCategory(doomed.id);
    else deleteFinancialCategory(doomed.id);
  };

  return (
    <ModalDialog onClose={onClose} scrim="background" described className="max-w-md max-h-[80vh] overflow-y-auto p-6 scrollbar-thin">
        <div className="flex items-center justify-between mb-5">
          <div>
            <DialogTitle className="text-lg tracking-normal">
              {mode === "task" ? "Task" : "Financial"} Categories
            </DialogTitle>
            <DialogDescription className="text-xs mt-0.5">
              {mode === "financial" ? "Add, remove, rename, recolour or budget categories" : "Add or remove categories"}
            </DialogDescription>
          </div>
          <button onClick={onClose} aria-label="Close" className="text-muted-foreground hover:text-foreground">
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Existing categories */}
        <div className="space-y-2 mb-5">
          {mode === "financial"
            ? financialCategories.map((cat) => <FinancialRow key={cat.id} cat={cat} onRemove={() => ask(cat)} />)
            : taskCategories.map((cat) => (
            <div key={cat.id} className="flex items-center gap-3 p-3 rounded-lg bg-secondary/30 group">
              <div className="w-3 h-3 rounded-full shrink-0" style={{ background: cat.color }} />
              <span className="text-sm font-medium flex-1">{cat.name}</span>
              <button
                onClick={() => ask(cat)}
                aria-label={`Delete ${cat.name}`}
                className="opacity-0 group-hover:opacity-100 transition-opacity text-muted-foreground hover:text-destructive"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </div>
          ))}
          {categories.length === 0 && (
            <p className="text-sm text-muted-foreground text-center py-4">No categories yet</p>
          )}
        </div>

        {/* Add new */}
        <div className="space-y-3 border-t border-border pt-4">
          <p className="text-xs text-muted-foreground uppercase tracking-widest">Add New</p>
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Category name..."
            className="w-full bg-secondary/50 rounded-lg px-3 py-2 text-sm outline-none focus:ring-1 focus:ring-primary/50"
            onKeyDown={(e) => e.key === "Enter" && add()}
          />
          <div>
            <p className="text-xs text-muted-foreground mb-2">Color</p>
            <div className="flex flex-wrap gap-2 mb-3">
              {presetColors.map((c) => (
                <button
                  key={c}
                  onClick={() => { setColor(c); setHexInput(""); }}
                  className={`w-7 h-7 rounded-full transition-[transform,box-shadow] ${
                    color === c && !hexInput ? "ring-2 ring-foreground ring-offset-2 ring-offset-background scale-110" : "hover:scale-105"
                  }`}
                  style={{ background: c }}
                />
              ))}
            </div>
            <div className="flex items-center gap-2">
              <ColorSwatchButton
                value={color}
                onChange={(c) => { setColor(c); setHexInput(c); }}
                label="Pick any colour"
                className="w-8 h-8 rounded-lg border border-white/10"
              />
              <input
                value={hexInput}
                onChange={(e) => {
                  const v = e.target.value;
                  setHexInput(v);
                  if (/^#[0-9a-fA-F]{6}$/.test(v)) setColor(v);
                }}
                placeholder="#6366f1"
                className="flex-1 bg-secondary/50 rounded-lg px-3 py-1.5 text-sm outline-none focus:ring-1 focus:ring-primary/50 font-mono"
              />
              <span className="text-[11px] text-muted-foreground shrink-0">Hex</span>
            </div>
          </div>
          <button
            onClick={add}
            disabled={!name.trim()}
            className="w-full bg-primary hover:bg-primary/90 disabled:opacity-40 text-primary-foreground rounded-lg py-2 text-sm font-medium transition-colors flex items-center justify-center gap-1.5"
          >
            <Plus className="w-3.5 h-3.5" /> Add Category
          </button>
        </div>

        <AlertDialog open={removing} onOpenChange={setRemoving}>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>Delete “{doomed?.name}”?</AlertDialogTitle>
              <AlertDialogDescription>
                {count === 0 ? `No ${mode === "task" ? "tasks" : "transactions"} use it.` : `${items} will have no category.`}
                {doomed?.budget != null && " Its monthly budget is deleted too."} This cannot be undone.
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>Cancel</AlertDialogCancel>
              <AlertDialogAction onClick={remove} className={buttonVariants({ variant: "destructive" })}>
                Delete
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
    </ModalDialog>
  );
}

export function CategoryManagerButton({ mode, label, iconOnly }: { mode: Mode; label?: string; iconOnly?: boolean }) {
  const [open, setOpen] = useState(false);
  useShortcut("engine.editCategories", () => setOpen(true), mode === "task");
  return (
    <>
      {iconOnly ? (
        <IconButton icon={Settings} label={label || "Categories"} onClick={() => setOpen(true)} className={GLASS_ICON_BUTTON} />
      ) : (
        <button
          onClick={() => setOpen(true)}
          className="glass-card-hover px-3 py-1.5 rounded-lg text-xs font-medium text-muted-foreground hover:text-foreground transition-colors flex items-center gap-1"
        >
          <Settings className="w-3.5 h-3.5" />
          {label || "Categories"}
        </button>
      )}
      <AnimatePresence>
        {open && <CategoryManager mode={mode} onClose={() => setOpen(false)} />}
      </AnimatePresence>
    </>
  );
}
