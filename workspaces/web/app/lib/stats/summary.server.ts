import { DIMENSIONS } from './dimensions';
import { DAY, type Row, VISITOR } from './report';
import { stats } from './store.server';
import { zoneOffset } from './zone';

// How visits are going, in a few numbers: this week against the one before,
// who is here now, the last 30 days day by day, and the top pages and
// sources. /admin's overview shows it, and so does /widget.json, the public
// copy for the Home Screen widget. Days are those of `timeZone`.

// the chart's span, in days, today included
const CHART_DAYS = 30;
const RANKED = 5;

export type VisitsSummary = {
	visitors: number;
	views: number;
	previous: number;
	here: number;
	days: { at: number; visitors: number }[];
	pages: Row[];
	sources: Row[];
};

export async function readVisits(timeZone: string, now = Date.now()): Promise<VisitsSummary> {
	const db = await stats();
	const offset = zoneOffset(timeZone, now);
	const current = Math.floor((now + offset) / DAY);
	// this week is today and the six days before it; the week before, for the trend
	const week = (current - 6) * DAY - offset;
	const before = (current - 13) * DAY - offset;
	const chart = (current - CHART_DAYS + 1) * DAY - offset;
	const visitor = VISITOR;
	const source = DIMENSIONS.source.key;
	// Every range is bounded on both ends, up to now: with only a lower bound
	// SQLite reaches for the session or path index and reads the whole table;
	// with both it searches the time index for just the rows in range.
	const until = now + 1;

	const [totals, previous, days, pages, sources, here] = await db.batch([
		db
			.prepare(
				`SELECT count(DISTINCT ${visitor}) AS visitors, count(*) AS views
				FROM views WHERE at >= ? AND at < ?`
			)
			.bind(week, until),
		db
			.prepare(`SELECT count(DISTINCT ${visitor}) AS visitors FROM views WHERE at >= ? AND at < ?`)
			.bind(before, week),
		db
			.prepare(
				`SELECT CAST((at + ?) / ? AS INTEGER) AS day, count(DISTINCT ${visitor}) AS visitors
				FROM views WHERE at >= ? AND at < ? GROUP BY day`
			)
			.bind(offset, DAY, chart, until),
		db
			.prepare(
				`SELECT path AS key, path AS label, count(DISTINCT ${visitor}) AS visitors,
					count(*) AS views
				FROM views WHERE at >= ? AND at < ? GROUP BY path
				ORDER BY visitors DESC, views DESC LIMIT ${RANKED}`
			)
			.bind(week, until),
		// where visits came from is on their first page view, as /admin/stats counts it
		db
			.prepare(
				`SELECT ${source} AS key, ${source} AS label, count(DISTINCT ${visitor}) AS visitors,
					count(*) AS views
				FROM views WHERE at >= ? AND at < ? AND landing = 1
				GROUP BY key ORDER BY visitors DESC, views DESC LIMIT ${RANKED}`
			)
			.bind(week, until),
		// anyone whose page was still open and reporting in the last five minutes
		db
			.prepare(`SELECT count(DISTINCT ${visitor}) AS visitors FROM views WHERE seen >= ?`)
			.bind(now - 5 * 60 * 1000)
	]);
	const first = <T>(result: D1Result) => result.results[0] as T;
	const perDay = new Map(
		(days.results as { day: number; visitors: number }[]).map((row) => [row.day, row.visitors])
	);
	return {
		visitors: first<{ visitors: number }>(totals).visitors,
		views: first<{ views: number }>(totals).views,
		previous: first<{ visitors: number }>(previous).visitors,
		here: first<{ visitors: number }>(here).visitors,
		// oldest first; `at` is midnight of that day read as UTC, as getStats' buckets are
		days: Array.from({ length: CHART_DAYS }, (_, index) => {
			const day = current - CHART_DAYS + 1 + index;
			return { at: day * DAY, visitors: perDay.get(day) ?? 0 };
		}),
		pages: pages.results as Row[],
		sources: sources.results as Row[]
	};
}
