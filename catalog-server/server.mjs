import { createServer } from 'node:http';
import { pathToFileURL } from 'node:url';

const image = (path, size) => typeof path === 'string' && /^\/[\w.-]+$/.test(path)
    ? 'https://image.tmdb.org/t/p/' + size + path : '';

function title(type, row) {
    const date = type === 'movie' ? row.release_date : row.first_air_date;
    return {
        url: 'https://www.themoviedb.org/' + type + '/' + row.id,
        title: row.title || row.name || row.original_title || row.original_name || '',
        originalTitle: row.original_title || row.original_name || '',
        kind: type === 'movie' ? 'Фильм' : 'Сериал',
        year: date?.slice(0, 4) || '',
        poster: image(row.poster_path, 'w342'),
        score: row.vote_count ? Number(row.vote_average).toFixed(1) : '',
    };
}

const TTL = 3_600_000;
const PARTIAL_TTL = 30_000;
const STALE_WINDOW = 24 * TTL;
const MAX_ENTRIES = 256;

class UpstreamError extends Error {
    constructor(status) {
        super('TMDB HTTP ' + status);
        this.status = status;
    }
}

export function catalogServer({ token, fetcher = fetch, now = () => new Date() }) {
    const cache = new Map();
    async function tmdb(path, query) {
        const url = new URL('https://api.themoviedb.org/3' + path);
        url.search = new URLSearchParams({ language: 'ru-RU', ...query });
        const response = await fetcher(url, {
            headers: { Authorization: 'Bearer ' + token, Accept: 'application/json' },
            redirect: 'error', signal: AbortSignal.timeout(8000),
        });
        if (!response.ok) throw new UpstreamError(response.status);
        return response.json();
    }
    async function recent() {
        const today = now().toISOString().slice(0, 10);
        const since = (Number(today.slice(0, 4)) - 1) + '-01-01';
        const discover = async (type, field) => {
            const filter = type === 'movie' ? 'primary_release_date' : field;
            const data = await tmdb('/discover/' + type, {
                [filter + '.gte']: since, [filter + '.lte']: today, include_adult: 'false', sort_by: 'popularity.desc',
            });
            return data.results.filter(row => Number.isInteger(row.id) && row[field] >= since && row[field] <= today)
                .map(row => title(type, row)).filter(item => item.title).slice(0, 10);
        };
        const results = await Promise.allSettled([discover('movie', 'release_date'), discover('tv', 'first_air_date')]);
        if (results.every(result => result.status === 'rejected')) throw results[0].reason;
        const [movies, shows] = results.map(result => result.status === 'fulfilled' ? result.value : []);
        const items = movies.flatMap((movie, index) => [movie, shows[index]]).filter(Boolean).concat(shows.slice(movies.length));
        return { body: { items }, partial: results.some(result => result.status === 'rejected') };
    }
    async function detail(type, id) {
        let row;
        try {
            row = await tmdb('/' + type + '/' + id, {
                append_to_response: 'credits,videos,recommendations',
                include_video_language: 'ru,en',
            });
        } catch (error) {
            if (error instanceof UpstreamError && error.status === 404) return null;
            throw error;
        }
        if (row.adult || String(row.id) !== id) return null;
        const videos = (row.videos?.results || []).filter(video => video.site === 'YouTube' &&
            video.type === 'Trailer' && /^[\w-]{11}$/.test(video.key));
        const trailer = videos.find(video => video.iso_639_1 === 'ru') || videos[0];
        const item = title(type, row), itemUrl = item.url;
        return { item, description: row.overview || '', backdrop: image(row.backdrop_path, 'w1280'),
            genres: (row.genres || []).map(genre => genre.name).join(', '),
            cast: (row.credits?.cast || []).filter(person => person.name).slice(0, 12)
                .map(person => ({name: person.name, role: person.character || '', photo: image(person.profile_path, 'w185')})),
            similar: items(type, row.recommendations?.results).filter(item => item.url !== itemUrl).slice(0, 16),
            trailer: trailer ? 'https://www.youtube.com/watch?v=' + trailer.key : '',
            // Announced episodes per season: the app compares releases and sites against them.
            ...(type === 'tv' ? {episodeSchedule: {
                status: row.status,
                episodes: [row.last_episode_to_air, row.next_episode_to_air].filter(ep => ep?.air_date)
                    .map(ep => ({season: ep.season_number, episode: ep.episode_number, airdate: ep.air_date}))
            }, seasonCounts: (row.seasons || []).filter(season => season.season_number > 0 && season.episode_count > 0)
                .map(season => ({season: season.season_number, episodes: season.episode_count}))} : {}) };
    }
    function items(type, rows = []) {
        return rows.filter(row => !row.adult && Number.isInteger(row.id) && row.id > 0)
            .map(row => title(type, row)).filter(item => item.title);
    }
    async function suggestions(query) {
        const data = await tmdb('/search/multi', {query, include_adult: 'false'});
        return {body: {items: (data.results || []).flatMap(row =>
            ['movie','tv'].includes(row.media_type) ? items(row.media_type, [row]) : []).slice(0, 8)}};
    }
    async function genreShelves() {
        const data = await tmdb('/genre/movie/list', {});
        const genres = [28, 35, 18].map(id => data.genres?.find(genre => genre.id === id)).filter(Boolean);
        const results = await Promise.allSettled(genres.map(async genre => {
            const response = await tmdb('/discover/movie', {
                with_genres: String(genre.id), include_adult: 'false', sort_by: 'popularity.desc',
            });
            return {id: genre.id, title: genre.name, items: items('movie', response.results).slice(0, 16)};
        }));
        if (results.length && results.every(result => result.status === 'rejected')) throw results[0].reason;
        const shelves = results.flatMap(result => result.status === 'fulfilled' && result.value.items.length ? [result.value] : []);
        return {body: {shelves}, partial: results.some(result => result.status === 'rejected')};
    }

    function stale(entry, previous) {
        entry.retryAt = Math.min(entry.staleUntil, now().getTime() + PARTIAL_TTL);
        return { ...previous, stale: true };
    }

    async function cached(path, load) {
        const time = now().getTime();
        let entry = cache.get(path);
        if (entry && entry.expires > time) return entry.value;
        if (entry?.pending) return entry.pending;
        if (entry?.retryAt > time) return { ...entry.value, stale: true };
        if (!entry) {
            if (cache.size >= MAX_ENTRIES) {
                const evict = [...cache].find(([, candidate]) => !candidate.pending);
                if (!evict) throw new Error('Catalog busy');
                cache.delete(evict[0]);
            }
            entry = {};
            cache.set(path, entry);
        }
        const previous = entry.value;
        entry.pending = (async () => {
            try {
                const value = await load();
                if (value.partial && previous?.body && !previous.partial && entry.staleUntil > now().getTime())
                    return stale(entry, previous);
                entry.value = value;
                entry.retryAt = 0;
                entry.expires = now().getTime() + (value.body && !value.partial ? TTL : PARTIAL_TTL);
                entry.staleUntil = entry.expires + STALE_WINDOW;
                return value;
            } catch (error) {
                if (previous?.body && entry.staleUntil > now().getTime()) return stale(entry, previous);
                cache.delete(path);
                throw error;
            } finally {
                entry.pending = null;
            }
        })();
        return entry.pending;
    }

    return createServer(async (req, res) => {
        const path = req.url;
        if (req.method === 'GET' && path === '/healthz') {
            res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }).end('{"status":"ok"}');
            return;
        }
        const match = /^\/v1\/title\/(movie|tv)\/([1-9]\d{0,8})$/.exec(path);
        const query = path?.startsWith('/v1/search?') ? new URLSearchParams(path.slice(11)).get('q')?.trim() : '';
        const search = query && query.length >= 2 && query.length <= 100;
        const load = match ? async () => ({body: await detail(match[1], match[2])})
            : path === '/v1/new' ? recent : path === '/v1/genres' ? genreShelves : search ? () => suggestions(query) : null;
        if (req.method !== 'GET' || !load) {
            res.writeHead(404).end();
            return;
        }
        try {
            const result = await cached(search ? '/v1/search?q=' + encodeURIComponent(query) : path, load);
            if (!result.body) { res.writeHead(404).end(); return; }
            const headers = { 'Content-Type': 'application/json; charset=utf-8',
                'Cache-Control': result.partial || result.stale ? 'no-store' : 'public, max-age=300' };
            if (result.partial || result.stale) headers['X-Seans-Catalog'] = result.stale ? 'stale' : 'partial';
            res.writeHead(200, headers).end(JSON.stringify(result.body));
        } catch {
            res.writeHead(502, { 'Cache-Control': 'no-store' }).end();
        }
    });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
    const token = process.env.TMDB_READ_TOKEN;
    if (!token) throw new Error('TMDB_READ_TOKEN is required');
    catalogServer({ token }).listen(Number(process.env.PORT || 8080), '0.0.0.0');
}
