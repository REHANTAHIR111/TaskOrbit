import { Plus, Layers, CalendarCheck, CalendarClock, Inbox, Flag, Clock3, SlidersHorizontal, Trash2, ListChecks, Pencil, RefreshCw, ChevronRight, X, Sparkle, UserRound } from '../../components/Icons';

const icons = {
    plus: Plus, layers: Layers, calendarCheck: CalendarCheck, calendarAlert: CalendarClock, inbox: Inbox, flag: Flag, clock: Clock3, sliders: SlidersHorizontal,
    trash: Trash2, list: ListChecks, pencil: Pencil, refresh: RefreshCw, chevronRight: ChevronRight, close: X, sparkle: Sparkle, user: UserRound,
};
export type IconName = keyof typeof icons;

export function Icon({ name, size = 18 }: { name: IconName; size?: number }) {
    const Glyph = icons[name];
    return <Glyph size={size} />;
}
