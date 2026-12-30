import { type KeyboardEvent, useState } from 'react';
import { Tooltip, TooltipContent, TooltipTrigger } from '~/components/ui/tooltip';
import { NUMBER } from '~/lib/admin/format';
import { DAYS, hourLabel } from './format';

// When people visit: visitors in each hour of each day of the week, darker
// for more, so the busy times stand out.
const HOURS = Array.from({ length: 24 }, (_, hour) => hour);

export function Heatmap({ cells }: { cells: { day: number; hour: number; visitors: number }[] }) {
	// SQLite counts days from Sunday (0); rows here start on Monday
	const grid = DAYS.map(() => HOURS.map(() => 0));
	for (const { day, hour, visitors } of cells) grid[(day + 6) % 7][hour] = visitors;
	const max = Math.max(1, ...cells.map((cell) => cell.visitors));
	// one cell is in the tab order; the arrow keys move from it
	const [current, setCurrent] = useState({ day: 0, hour: 0 });
	const [read, setRead] = useState(false);
	const describe = (day: number, hour: number) =>
		`${DAYS[day]} ${hourLabel(hour)}: ${NUMBER.format(grid[day][hour])} ${grid[day][hour] === 1 ? 'visitor' : 'visitors'}`;
	function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
		const step = {
			ArrowUp: [-1, 0],
			ArrowDown: [1, 0],
			ArrowLeft: [0, -1],
			ArrowRight: [0, 1]
		}[event.key];
		if (!step) return;
		event.preventDefault();
		const day = Math.min(6, Math.max(0, current.day + step[0]));
		const hour = Math.min(23, Math.max(0, current.hour + step[1]));
		event.currentTarget.querySelector<HTMLElement>(`[data-cell="${day}-${hour}"]`)?.focus();
	}
	return (
		<div className="flex flex-col gap-1" onKeyDown={onKeyDown}>
			{grid.map((hours, day) => (
				<div key={day} className="flex items-center gap-1">
					<span className="w-8 shrink-0 text-xs text-foreground/60">{DAYS[day].slice(0, 3)}</span>
					<div className="grid flex-1 grid-cols-24 gap-0.5">
						{hours.map((visitors, hour) => (
							<Tooltip key={hour}>
								<TooltipTrigger
									render={<button type="button" />}
									data-cell={`${day}-${hour}`}
									tabIndex={current.day === day && current.hour === hour ? 0 : -1}
									onFocus={() => {
										setCurrent({ day, hour });
										setRead(true);
									}}
									// touch screens have no hover, and Safari does not focus on a tap
									onClick={(event) => event.currentTarget.focus()}
									aria-label={describe(day, hour)}
									className="aspect-square rounded-[3px] bg-foreground/[0.04]"
									style={
										visitors
											? {
													backgroundColor: `color-mix(in oklab, var(--foreground) ${Math.round(30 + (visitors / max) * 65)}%, transparent)`
												}
											: undefined
									}
								/>
								<TooltipContent>
									{DAYS[day]} {hourLabel(hour)} · {NUMBER.format(visitors)}{' '}
									{visitors === 1 ? 'visitor' : 'visitors'}
								</TooltipContent>
							</Tooltip>
						))}
					</div>
				</div>
			))}
			<div className="flex items-center gap-1">
				<span className="w-8 shrink-0" />
				<div className="grid flex-1 grid-cols-4 text-xs text-foreground/60">
					{[0, 6, 12, 18].map((hour) => (
						<span key={hour}>{hourLabel(hour)}</span>
					))}
				</div>
			</div>
			<p className="min-h-4 text-xs text-foreground/60" aria-hidden>
				{read ? describe(current.day, current.hour) : 'Pick a square for its count.'}
			</p>
		</div>
	);
}
