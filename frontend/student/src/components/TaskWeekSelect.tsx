import { CalendarDays } from "lucide-react";
import {
  Select,
  SelectTrigger,
  SelectContent,
  SelectItem,
  SelectGroup,
  SelectLabel,
} from "@/components/ui/select";
import { taskWeek, taskWeekOptions, weekEnd } from "../../../../shared/project-work/task-weeks";
export function TaskWeekSelect({
  tasks,
  value,
  onChange,
  historical = false,
}: {
  historical?: boolean;
  tasks: { due?: string; createdOn?: string }[];
  value: string;
  onChange: (value: string) => void;
}) {
  const current = taskWeek();
  const format = (day: string) =>
    new Intl.DateTimeFormat("en-GB", {
      day: "numeric",
      month: "short",
      ...(day.slice(0, 4) !== current.slice(0, 4) ? { year: "numeric" as const } : {}),
      timeZone: "UTC",
    }).format(new Date(day + "T12:00:00Z"));
  const label = (id: string) =>
    id === "unscheduled" ? "Without a date" : format(id) + " – " + format(weekEnd(id));
  const detail = (id: string) =>
    id === "unscheduled"
      ? "Tasks without a scheduled date"
      : id === current
        ? "This week"
        : id > current
          ? "Upcoming week"
          : "Previous week";
  return (
    <div className="task-week-control">
      <Select value={value} onValueChange={onChange}>
        <SelectTrigger aria-label="Task week" className="task-week-picker task-week-custom-trigger">
          <span className="task-week-icon">
            <CalendarDays size={19} />
          </span>
          <span className="task-week-field">
            <span className="task-week-caption">Task week</span>
            <span className="task-week-selected">{label(value)}</span>
          </span>
        </SelectTrigger>
        <SelectContent className="task-week-menu" position="popper" sideOffset={6} align="start">
          <SelectGroup>
            <SelectLabel className="task-week-menu-label">Choose a week</SelectLabel>
            {taskWeekOptions(tasks, historical).map((w) => (
              <SelectItem
                key={w.id}
                value={w.id}
                className="task-week-option"
                textValue={label(w.id)}
              >
                <span className="task-week-option-copy">
                  <strong>{label(w.id)}</strong>
                  <small>{detail(w.id)}</small>
                </span>
              </SelectItem>
            ))}
          </SelectGroup>
        </SelectContent>
      </Select>
    </div>
  );
}
