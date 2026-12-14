# Member routine features and the workout table

Status: logic built and tested (2026-11-16); storage, scheduling and screens arrive at milestone M4b (see `roadmap.md`). Decision record: ADR-012. These four features were built in the owner's personal app; they were studied there and are specified here for the gym product.

## What the member gets
1. **Own reminders.** A name, an optional note, one or more times a day, and a repeat rule (every day, chosen weekdays, every N days, or once), with an optional end date. Each reminder is a **notification** (sound and vibration) or an **alarm** (keeps ringing until answered). Every alert has **Done** and **Snooze 10 min**. Today shows the day's reminders with ticks, and each day on the calendar shows what was ticked. Quick picks are neutral habits only.
2. **Morning welcome.** When the app is opened between 05:00 and 11:59 the Today screen greets the member, by the name they chose if any, with one short message that changes each day. It can be dismissed and switched off in Settings.
3. **Shopping list.** A private checklist. Items are remembered between trips with a section and how often they are bought (weekly, monthly, occasionally). For a trip the member picks items (or a whole group in one tap), adds one-off extras, then works through the list in the shop and ticks items into the basket, then finishes the trip: extras disappear, remembered items go back to "not needed", and a short summary says how many were bought. It starts empty.
4. **Workout table.** On the workout summary, in the history, and on a calendar day under "What you did": one table per exercise with set, weight, reps, RPE and volume, plus skipped exercises with their reason. Later the trainer sees the same table for their assigned members (reports milestone).

## Privacy rules (non-negotiable)
- Reminders, their answers, the welcome settings and the shopping list exist only on the member's device. They are not uploaded, not in sync operations, not in exports staff can see, not in push payloads, and not visible to any staff role.
- The app suggests no supplement, medicine, diet, food or quantity. The names a member types are theirs.
- Because they belong to the person and not to a gym, this data is keyed to the signed-in account, not to a gym membership, so it stays when the member switches between their gyms. It is locked on logout, restored for the same account, and never shown to another account. Settings offers "Delete my personal data on this device".
- The workout table shows data the member already shares with their gym by training there; it follows the normal workout visibility rules.

## Logic that exists today (`shared`, pure Kotlin, no platform code)
| Area | Where | Rules covered by tests |
| --- | --- | --- |
| Calendar basics | `time/Days.kt` | Weekday from epoch day, times of day, moments with midnight rollover both ways |
| Reminder rules | `routine/Reminders.kt` | Occurs-on for every repeat rule; next day on or after a day, computed directly (a reminder every 500 days works); next due moment strictly after a given moment, per alert style, with ties; snooze across midnight; validation that reports every problem at once; neutral suggestions |
| Day agenda | `routine/Agenda.kt` | Due occurrences with their answers; an answer survives its reminder being rescheduled, renamed, disabled or deleted (title snapshot) |
| Welcome | `routine/Greeting.kt` | 05:00 to 11:59; same day, same message; consecutive days differ; optional name |
| Shopping | `routine/Shopping.kt` | One trip state per item; pick, basket, group select, finish; ordering; duplicate names; limits |
| Workout table | `workout/WorkoutTable.kt` | Counting rules listed in the file: completed sets only, W1/W2 labels, numbering, volume, skipped exercises, bad numbers |

66 tests cover these and the earlier colour-contrast helper; all pass on Android (host) and on the iOS simulator. Deliberately breaking the logic in five places made the tests fail each time.

## Still to build (M4b), and how
**Storage.** A local database for the member app (Room, shared by both platforms), namespaced per account for this data and per account and gym for gym data. Tables: reminder, reminder answer (unique per reminder, day and time, so a tick from a notification, from Today or from the calendar is the same record), shopping item, small settings (display name, welcome on or off).

**Android scheduling.** One alarm per alert style, always set for the next due moment from `nextDue`. When it fires, show what is due, then set the next one. Edits, reboot, app update, time change and time-zone change only need to call "reschedule all". Alarm style uses an exact alarm that is allowed in Doze and a notification on the alarm audio channel, repeating sound, ongoing, stopping by itself after ten minutes; it follows the phone's alarm volume and Do Not Disturb settings, which the app must explain to the member.

**iOS scheduling.** iOS has no equivalent of "one alarm for the next moment": local notifications are scheduled ahead of time and the system keeps at most 64 pending per app. So schedule a rolling window (the next ~50 occurrences across all reminders) and refresh it on launch, on returning to the foreground and after every answer. Done and Snooze are notification actions. For the ringing alarm style, newer iOS versions have a system alarm API (AlarmKit); use it where available and fall back to a time-sensitive notification on older versions. Verify both on a real iPhone before promising behaviour.

**Time zones.** Reminders are habits, so they follow the wall clock: 08:00 stays 08:00 after a time-zone change. The platform layer turns (day, time) into a moment. A time that does not exist on a daylight-saving day moves to the next valid minute; one that happens twice fires once. (Not needed for India, needed for members elsewhere.)

**Screens.** Today (welcome card, reminder ticks, workout), calendar day sheet, reminders list and editor, shopping pick and trip screens, Settings (name, welcome, alarm tips), workout summary and history with the table.

## Acceptance criteria for M4b
- A reminder created for 08:00 fires at 08:00 with the screen off, on both platforms, as a notification and as an alarm; Done and Snooze work from the alert.
- Tick from the alert, from Today, and from the calendar all produce one record; unticking works.
- After reboot, app update, clock change and time-zone change, the next reminder still fires at the right time.
- Editing, disabling or deleting a reminder never removes a past tick from its day.
- Nothing from this data appears in any network request or staff view (tested by inspecting the sync payloads and the API).
- The welcome appears only in the morning, uses the chosen name, and stays off when switched off.
- The shopping flow works end to end and starts empty; no item is suggested.
- The workout table matches hand-calculated examples for warm-ups, drop sets, missing loads and skipped exercises.

## Possible later, not built
A trainer-assigned reminder (for example "stretch before your session") as a separate, server-backed feature that the member can see is from their gym. It must never be mixed into the private reminders above.
