import { useDialogExit } from "@/hooks/useDialogExit";
import { undoToast } from "@/lib/app/undo";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { buttonVariants } from "@/components/ui/button";
import { type CalendarEvent, type EventScope, useDeferredDeleteEvent } from "@/hooks/useGoogleCalendar";

export function DeleteEventDialog({
  calendarId,
  event,
  onClose,
}: {
  calendarId: string;
  event: CalendarEvent;
  onClose: () => void;
}) {
  const remove = useDeferredDeleteEvent();
  const [open, close] = useDialogExit(onClose);
  const isSeriesInstance = Boolean(event.recurringEventId);

  // The event leaves the calendar now; Google only hears of it once the
  // toast's Undo has run out.
  const confirm = (scope: EventScope) => {
    const undo = remove({
      calendarId,
      eventId: event.id,
      scope,
      recurringEventId: event.recurringEventId,
    });
    undoToast(
      "Event deleted",
      undo,
      scope === "all" ? "Every occurrence was removed." : undefined,
    );
    close();
  };

  return (
    <AlertDialog open={open} onOpenChange={(o) => !o && close()}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Delete “{event.summary}”?</AlertDialogTitle>
          <AlertDialogDescription>
            {isSeriesInstance
              ? "This is part of a repeating event. Choose whether to remove just this occurrence or the whole series."
              : "This removes the event from your Google Calendar."}
          </AlertDialogDescription>
        </AlertDialogHeader>

        <AlertDialogFooter>
          <AlertDialogCancel>Cancel</AlertDialogCancel>
          {isSeriesInstance ? (
            <>
              <AlertDialogAction
                onClick={(e) => {
                  e.preventDefault();
                  confirm("single");
                }}
                className={buttonVariants({ variant: "destructive" })}
              >
                This event
              </AlertDialogAction>
              <AlertDialogAction
                onClick={(e) => {
                  e.preventDefault();
                  confirm("all");
                }}
                className={buttonVariants({ variant: "destructive" })}
              >
                All events
              </AlertDialogAction>
            </>
          ) : (
            <AlertDialogAction
              onClick={(e) => {
                e.preventDefault();
                confirm("single");
              }}
              className={buttonVariants({ variant: "destructive" })}
            >
              Delete
            </AlertDialogAction>
          )}
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
