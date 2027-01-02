import { useState } from "react";
import { toast } from "@/lib/app/toast";
import { BellRing } from "lucide-react";
import { IconButton } from "@/components/ui/icon-button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Row } from "@/components/views/settings/rows";
import { changelogSettings, useShowChangelog } from "@/lib/settings/changelogSettings";
import { MAX_EVENT_LEAD, notifySettings, useNotifySettings } from "@/lib/settings/notifySettings";
import { notify } from "@/lib/app/notifications";
import { isDesktop } from "@/lib/native/platform";
import { TimeField } from "@/components/ui/field-controls";
import { NumberInput } from "@/components/views/settings/inputs";

function TestNotificationButton() {
  const [sending, setSending] = useState(false);
  const send = () => {
    setSending(true);
    notify({ title: "Luna", body: "Notifications are working." }, true)
      .then((shown) => {
        if (!shown) toast.error("Notifications are blocked. Allow them for Luna in your system settings.");
      })
      .finally(() => setSending(false));
  };
  return (
    <IconButton icon={BellRing} label="Send test" spinning={sending} onClick={send} />
  );
}

export function NotificationSettings() {
  const showChangelog = useShowChangelog();
  const notifications = useNotifySettings();
  return (
    <>
      {isDesktop() && (
        <Row title="Show notifications in" description="Messages with a button, such as Undo, and running progress always show inside Luna.">
          <Select value={notifications.show} onValueChange={(v) => notifySettings.setShow(v as "windows" | "luna")}>
            <SelectTrigger className="h-8 w-44" aria-label="Where notifications show">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="windows">Windows</SelectItem>
              <SelectItem value="luna">Luna</SelectItem>
            </SelectContent>
          </Select>
        </Row>
      )}
      <Row title="Notification sounds" description="Play a chime when a notification arrives.">
        <Switch checked={notifications.sounds} onCheckedChange={(on) => notifySettings.setFlag("sounds", on)} />
      </Row>
      {Object.entries({ task: "Task due", remind: "Task reminders", event: "Calendar and Pulse", habit: "Habit reminders", pomodoro: "Focus timer", portal: "Portal messages", review: "Reviews", other: "Other notifications" }).map(([kind, label]) => (
        <Row key={kind} title={label + " sound"} description="Enable sound for this notification category.">
          <Switch disabled={!notifications.sounds} checked={notifications.soundKinds[kind] !== false} onCheckedChange={(on) => notifySettings.setSoundKind(kind, on)} />
        </Row>
      ))}
      <Row
        title="Do Not Disturb"
        description="Silences every notification below while it is on, without changing their switches."
      >
        <Switch checked={notifications.doNotDisturb} onCheckedChange={(on) => notifySettings.setFlag("doNotDisturb", on)} />
      </Row>
      <Row
        title="Scheduled Do Not Disturb"
        description="Also silences every notification each day between these times, such as 10 PM to 7 AM. Reminders held meanwhile show once it ends."
      >
        <Switch checked={notifications.dndSchedule} onCheckedChange={(on) => notifySettings.setFlag("dndSchedule", on)} />
      </Row>
      {notifications.dndSchedule && (
        <>
          <Row title="Quiet from" description="When the scheduled Do Not Disturb starts.">
            <TimeField value={notifications.dndFrom} aria-label="Quiet from" onChange={(v) => notifySettings.setDndTime("dndFrom", v)} className="w-32 px-2" />
          </Row>
          <Row title="Quiet until" description="When it ends. Earlier than the start runs past midnight.">
            <TimeField value={notifications.dndTo} aria-label="Quiet until" onChange={(v) => notifySettings.setDndTime("dndTo", v)} className="w-32 px-2" />
          </Row>
        </>
      )}
      <Row
        title="What's new after updates"
        description="Opens the changelog for the new version the first time you launch after an update. Off by default."
      >
        <Switch checked={showChangelog} onCheckedChange={changelogSettings.setEnabled} />
      </Row>
      <Row title="Task due times" description="When an open task reaches its end time, including each repeat.">
        <Switch checked={notifications.tasks} onCheckedChange={(on) => notifySettings.setFlag("tasks", on)} />
      </Row>
      <Row title="Task reminders" description="A heads-up before an open task is due, ahead of its due-time notification. Held while Do Not Disturb is on and shown once it is off, if the task is still due.">
        <Switch checked={notifications.taskReminders} onCheckedChange={(on) => notifySettings.setFlag("taskReminders", on)} />
      </Row>
      <Row
        title="Remind tasks"
        description="From the start of the day a task is due (untimed tasks too), or a set number of minutes before its end time."
      >
        <Select
          value={notifications.taskReminderWhen}
          onValueChange={(v) => notifySettings.setTaskReminderWhen(v as "dayStart" | "before")}
          disabled={!notifications.taskReminders}
        >
          <SelectTrigger className="h-8 w-44" aria-label="When to remind about tasks">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="dayStart">At the start of the day</SelectItem>
            <SelectItem value="before">Minutes before</SelectItem>
          </SelectContent>
        </Select>
      </Row>
      {notifications.taskReminderWhen === "before" && (
        <Row title="Remind before tasks" description={`How many minutes before a task's end time. 1 to ${MAX_EVENT_LEAD} (a day).`}>
          <NumberInput
            value={notifications.taskLead}
            min={0}
            max={MAX_EVENT_LEAD}
            unit="minutes"
            disabled={!notifications.taskReminders}
            onCommit={notifySettings.setTaskLead}
            label="Minutes before a task to remind"
          />
        </Row>
      )}
      <Row
        title="Show task reminders"
        description="Once per task and day, or again each time Luna launches while the reminder still applies."
      >
        <Select
          value={notifications.taskReminderRepeat}
          onValueChange={(v) => notifySettings.setTaskReminderRepeat(v as "once" | "everyLaunch")}
          disabled={!notifications.taskReminders}
        >
          <SelectTrigger className="h-8 w-44" aria-label="How often task reminders show">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="once">On one launch</SelectItem>
            <SelectItem value="everyLaunch">On every launch</SelectItem>
          </SelectContent>
        </Select>
      </Row>
      <Row
        title="Calendar reminders"
        description="Before each timed event in the Google calendar picked in The Horizon. All-day events get no reminder."
      >
        <Switch checked={notifications.calendar} onCheckedChange={(on) => notifySettings.setFlag("calendar", on)} />
      </Row>
      <Row
        title="Pulse reminders"
        description="For an event with a location, remind 10 minutes before it is time to leave, with the leave-by time and drive, worked out from your current location (OpenStreetMap). When the drive cannot be timed, the default below is used."
      >
        <Switch
          checked={notifications.pulse}
          disabled={!notifications.calendar}
          onCheckedChange={(on) => notifySettings.setFlag("pulse", on)}
        />
      </Row>
      <Row
        title="Remind before events"
        description={`Default minutes before an event its reminder shows. 0 reminds as it starts. Up to ${MAX_EVENT_LEAD} (a day).`}
      >
        <NumberInput value={notifications.eventLead} min={0} max={MAX_EVENT_LEAD} unit="minutes" label="Minutes before an event to remind" disabled={!notifications.calendar} onCommit={notifySettings.setEventLead} />
      </Row>
      <Row title="Pomodoro" description="When a focus session or a break runs out.">
        <Switch checked={notifications.pomodoro} onCheckedChange={(on) => notifySettings.setFlag("pomodoro", on)} />
      </Row>
      <Row
        title="Portal messages"
        description="When a Portal app's unread count goes up while Luna is not focused. Turn it off for one app by right-clicking its tab. Only apps that are loaded can report."
      >
        <Switch checked={notifications.portal} onCheckedChange={(on) => notifySettings.setFlag("portal", on)} />
      </Row>
      <Row
        title="Orbit reviews"
        description="When a weekly, monthly or yearly review is ready (6 PM on its last day), or the next time the app opens if you have not opened it yet. Once per review, with an Open button; reviews ready together share one toast. Also covers the day that is ready to write up."
      >
        <Switch checked={notifications.reviews} onCheckedChange={(on) => notifySettings.setFlag("reviews", on)} />
      </Row>
      <Row title="Severe weather alerts" description="When Environment Canada issues a warning, watch or advisory for your Atmosphere location. Once a day per alert.">
        <Switch checked={notifications.weatherAlerts} onCheckedChange={(on) => notifySettings.setFlag("weatherAlerts", on)} />
      </Row>
      <Row title="Budget alerts" description="When a category reaches 80% of its monthly budget in The Vault, and again when it is used up. Once each per month.">
        <Switch checked={notifications.budgetAlerts} onCheckedChange={(on) => notifySettings.setFlag("budgetAlerts", on)} />
      </Row>
      <Row title="Bill reminders" description="The day before and on the day a bill found in your mail is due, until you log or dismiss it in The Vault. Also a credit card payment, from three days before its due day.">
        <Switch checked={notifications.billReminders} onCheckedChange={(on) => notifySettings.setFlag("billReminders", on)} />
      </Row>
      <Row title="Wishlist prices" description="When a price on your wishlist in The Vault falls to your target, or below every price seen since you added the item.">
        <Switch checked={notifications.wishlistAlerts} onCheckedChange={(on) => notifySettings.setFlag("wishlistAlerts", on)} />
      </Row>
      <Row title="Job follow-up reminders" description="When a job application or interview found in your mail has had no reply for a week, shown when you open The Courier. Open takes you to The Voyage.">
        <Switch checked={notifications.jobFollowUps} onCheckedChange={(on) => notifySettings.setFlag("jobFollowUps", on)} />
      </Row>
      <Row title="Expired logins" description="When a mail or calendar account has signed itself out and needs a new sign-in. At most once a day per account, and never because you are offline.">
        <Switch checked={notifications.loginAlerts} onCheckedChange={(on) => notifySettings.setFlag("loginAlerts", on)} />
      </Row>
      <Row
        title="Habit reminders"
        description="When a habit is not ticked by the reminder time set on it (the bell in The Orbit's habit manager), up to its count a day, an hour apart."
      >
        <Switch checked={notifications.habitReminders} onCheckedChange={(on) => notifySettings.setFlag("habitReminders", on)} />
      </Row>
      <Row
        title="Remind habits on every startup"
        description="Also each time Luna launches, for every habit past its reminder time and not ticked yet, even after its count for the day."
      >
        <Switch
          checked={notifications.habitReminderStartup}
          disabled={!notifications.habitReminders}
          onCheckedChange={(on) => notifySettings.setFlag("habitReminderStartup", on)}
        />
      </Row>
      <Row title="Test" description="Shows a notification now, even with Do Not Disturb on. The first one asks for permission.">
        <TestNotificationButton />
      </Row>
    </>
  );
}
