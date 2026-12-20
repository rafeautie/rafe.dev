import { createFileRoute } from '@tanstack/react-router';
import { env } from 'cloudflare:workers';
import { readVisits } from '~/lib/stats/summary.server';

// The visits summary of /admin's overview, for Rafe's Home Screen widget,
// which cannot sign in. Public, so it holds only counts: no visitor, place,
// device or network, and nothing else of the admin. Days are Rafe's own, in
// California.
//
// Anyone can call it, so the database is asked at most once a minute however
// often they do: the answer is kept in this Worker instance and in
// Cloudflare's cache at each data center, calls that arrive while it is being
// made wait for that one, and the URL's query is ignored so it cannot be used
// to miss the cache. One address gets so many calls a minute (WIDGET_LIMIT).
const TIME_ZONE = 'America/Los_Angeles';
const FRESH_SECONDS = 60;
// a path or source is the visitor's to make up, so it is cut short
const MAX_LABEL = 80;

const HEADERS = {
	'Content-Type': 'application/json; charset=utf-8',
	'X-Content-Type-Options': 'nosniff',
	'Referrer-Policy': 'no-referrer'
};

const day = (at: number) => new Date(at).toISOString().slice(0, 10);
const label = (text: string) =>
	text.length > MAX_LABEL ? `${text.slice(0, MAX_LABEL - 1)}…` : text;

async function summary(now: number) {
	const visits = await readVisits(TIME_ZONE, now);
	return JSON.stringify({
		updated: now,
		timeZone: TIME_ZONE,
		// today and the six days before it, against the seven before those
		week: { visitors: visits.visitors, views: visits.views, previous: visits.previous },
		// pages still open in the last five minutes
		here: visits.here,
		// oldest first, by day in TIME_ZONE
		days: visits.days.map((point) => ({ date: day(point.at), visitors: point.visitors })),
		pages: visits.pages.map((row) => ({ path: label(row.label), visitors: row.visitors })),
		sources: visits.sources.map((row) => ({ source: label(row.label), visitors: row.visitors }))
	});
}

// the last answer this instance made, and the one being made now
let kept: { body: string; until: number } | undefined;
let making: Promise<string> | undefined;

function fresh(now: number) {
	if (kept && kept.until > now) return Promise.resolve(kept.body);
	making ??= summary(now)
		.then((body) => {
			kept = { body, until: now + FRESH_SECONDS * 1000 };
			return body;
		})
		.finally(() => {
			making = undefined;
		});
	return making;
}

const answer = (body: string, status = 200, seconds = FRESH_SECONDS) =>
	new Response(body, {
		status,
		headers: { ...HEADERS, 'Cache-Control': `public, max-age=${seconds}` }
	});

// only GET: anything else is turned away before the page would be rendered
const NOT_ALLOWED = () =>
	new Response(null, { status: 405, headers: { Allow: 'GET', 'Cache-Control': 'no-store' } });

export const Route = createFileRoute('/widget.json')({
	server: {
		handlers: {
			POST: NOT_ALLOWED,
			PUT: NOT_ALLOWED,
			PATCH: NOT_ALLOWED,
			DELETE: NOT_ALLOWED,
			GET: async ({ request }) => {
				const address = request.headers.get('cf-connecting-ip') ?? 'unknown';
				if (!(await env.WIDGET_LIMIT.limit({ key: address })).success) {
					return new Response('{"error":"Too many requests"}', {
						status: 429,
						headers: { ...HEADERS, 'Retry-After': '60', 'Cache-Control': 'no-store' }
					});
				}
				// the Worker's own cache, which the DOM types the project also loads leave out
				const cache = (caches as unknown as { default: Cache }).default;
				const key = new Request(new URL('/widget.json', request.url).href);
				const cached = await cache.match(key);
				if (cached) return cached;
				try {
					const response = answer(await fresh(Date.now()));
					await cache.put(key, response.clone());
					return response;
				} catch (error) {
					// the reason stays in the logs; a failure is kept for a few
					// seconds too, so a broken database is not asked on every call
					console.error('widget.json', error);
					const response = answer('{"error":"Unavailable"}', 503, 10);
					await cache.put(key, response.clone());
					return response;
				}
			}
		}
	}
});
