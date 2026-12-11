import assert from 'node:assert/strict';
import { once } from 'node:events';
import test from 'node:test';
import { catalogServer } from '../catalog-server/server.mjs';

async function open(t, fetcher, now) {
    const server = catalogServer({ token: 'test-token', fetcher, now });
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    t.after(() => new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve())));
    return path => fetch('http://127.0.0.1:' + server.address().port + path);
}

const movie = { id: 12, title: 'Film', release_date: '2026-01-01' };
const show = { id: 19, name: 'Series', first_air_date: '2026-01-01' };
const list = item => Response.json({ results: [item] });

test('health check does not call TMDB and missing titles return 404', async t => {
    let calls = 0;
    const get = await open(t, async () => {
        calls++;
        return new Response(null, { status: 404 });
    });
    assert.deepEqual(await (await get('/healthz')).json(), { status: 'ok' });
    assert.equal(calls, 0);
    assert.equal((await get('/v1/title/movie/12')).status, 404);
    assert.equal((await get('/v1/title/movie/12')).status, 404);
    assert.equal(calls, 1);
});

test('recent feed keeps the available source and refreshes partial results quickly', async t => {
    let time = Date.UTC(2026, 10, 29);
    let fail = true;
    const get = await open(t, async url => {
        if (url.pathname.endsWith('/movie')) return list(movie);
        return fail ? new Response(null, { status: 503 }) : list(show);
    }, () => new Date(time));
    const partial = await get('/v1/new');
    assert.equal(partial.headers.get('x-seans-catalog'), 'partial');
    assert.deepEqual((await partial.json()).items.map(item => item.title), ['Film']);
    time += 31_000;
    fail = false;
    const complete = await get('/v1/new');
    assert.equal(complete.headers.get('x-seans-catalog'), null);
    assert.deepEqual((await complete.json()).items.map(item => item.title), ['Film', 'Series']);
});

test('coalesces concurrent requests and keeps a full feed through a temporary outage', async t => {
    let time = Date.UTC(2026, 10, 29);
    let state = 'healthy';
    let calls = 0;
    const get = await open(t, async url => {
        calls++;
        await new Promise(resolve => setTimeout(resolve, 20));
        const isMovie = url.pathname.endsWith('/movie');
        if (state === 'down' || (state === 'partial' && !isMovie))
            return new Response(null, { status: 503 });
        return list(isMovie ? movie : show);
    }, () => new Date(time));
    for (const response of await Promise.all([get('/v1/new'), get('/v1/new')]))
        assert.equal((await response.json()).items.length, 2);
    assert.equal(calls, 2);
    time += 3_601_000;
    state = 'partial';
    const stale = await get('/v1/new');
    assert.equal(stale.headers.get('x-seans-catalog'), 'stale');
    assert.equal((await stale.json()).items.length, 2);
    assert.equal((await get('/v1/new')).headers.get('x-seans-catalog'), 'stale');
    assert.equal(calls, 4);
    time += 24 * 3_600_000;
    state = 'down';
    assert.equal((await get('/v1/new')).status, 502);
});

test('search returns movie and TV suggestions with shelf-size posters', async t => {
    const get = await open(t, async url => {
        assert.equal(url.pathname,'/3/search/multi');
        assert.equal(url.searchParams.get('query'),'Северный свет');
        return Response.json({results:[
            {...movie,media_type:'movie',poster_path:'/poster.jpg'},
            {...show,media_type:'tv',poster_path:'/show.jpg'},
            {...movie,media_type:'movie',adult:true},
            {id:42,media_type:'person',name:'Actor'},
        ]});
    });
    const result = await (await get('/v1/search?q='+encodeURIComponent('Северный свет'))).json();
    assert.deepEqual(result.items.map(item=>item.poster),[
        'https://image.tmdb.org/t/p/w342/poster.jpg','https://image.tmdb.org/t/p/w342/show.jpg',
    ]);
});

test('details retain a wide backdrop and expose cast photos and similar titles', async t => {
    const get = await open(t, async url => {
        assert.match(url.searchParams.get('append_to_response'),/recommendations/);
        return Response.json({...movie,poster_path:'/poster.jpg',backdrop_path:'/back.jpg',
            credits:{cast:[{name:'Actor',character:'Role',profile_path:'/actor.jpg'}]},
            recommendations:{results:[movie,{...movie,id:13,title:'Another film'}]},
        });
    });
    const result = await (await get('/v1/title/movie/12')).json();
    assert.equal(result.backdrop,'https://image.tmdb.org/t/p/w1280/back.jpg');
    assert.deepEqual(result.cast,[{name:'Actor',role:'Role',photo:'https://image.tmdb.org/t/p/w185/actor.jpg'}]);
    assert.deepEqual(result.similar.map(item=>item.title),['Another film']);
});

test('genre shelves use localized TMDB genre names and keep healthy shelves', async t => {
    const get = await open(t, async url => {
        if (url.pathname==='/3/genre/movie/list') return Response.json({genres:[{id:28,name:'Боевики'},{id:35,name:'Комедии'}]});
        if (url.searchParams.get('with_genres')==='28') return list(movie);
        return new Response(null,{status:503});
    });
    const result = await get('/v1/genres');
    assert.equal(result.headers.get('x-seans-catalog'),'partial');
    assert.deepEqual((await result.json()).shelves.map(shelf=>shelf.title),['Боевики']);
});

test('TV title supplies confirmed recent and upcoming dates for the schedule fallback', async t => {
    const get=await open(t,async()=>Response.json({...show,status:'Returning Series',
        last_episode_to_air:{season_number:2,episode_number:3,air_date:'2026-12-01'},
        next_episode_to_air:{season_number:2,episode_number:4,air_date:'2026-12-08'}}));
    const data=await (await get('/v1/title/tv/19')).json();
    assert.deepEqual(data.episodeSchedule.episodes,[
        {season:2,episode:3,airdate:'2026-12-01'},{season:2,episode:4,airdate:'2026-12-08'}]);
});
