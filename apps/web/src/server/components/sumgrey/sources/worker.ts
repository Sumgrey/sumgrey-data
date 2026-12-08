import type {AppContext} from '@gravity-ui/nodekit';

import {claimDueSources, metaForSystem, purgeSources} from './meta';
import {runSourceSync} from './service';

// Background refresh of the connections to spreadsheets and files by URL. Every minute it takes
// the sources that are due (locked in meta, so a second process never takes the same one) and
// refreshes them one by one. "Refresh now" wakes it up at once. SG_SOURCES_SYNC=false stops it.

const TICK_MS = 60 * 1000;
const FIRST_TICK_MS = 20 * 1000;
const PURGE_EVERY_MS = 60 * 60 * 1000;
const CLAIM_LIMIT = 2;

let rootCtx: AppContext | null = null;
let running = false;
let again = false;
let lastPurge = 0;

async function tick() {
    if (!rootCtx) {
        return;
    }

    if (running) {
        again = true;
        return;
    }

    running = true;
    const ctx = rootCtx.create('SumgreySourcesSync');
    const meta = metaForSystem(ctx);

    try {
        if (Date.now() - lastPurge > PURGE_EVERY_MS) {
            lastPurge = Date.now();
            await purgeSources(meta).catch((error) =>
                ctx.logError('SUMGREY_SOURCES_PURGE_FAILED', error),
            );
        }

        // keep going while there is work: a refresh can take a while
        for (let round = 0; round < 10; round++) {
            const sources = await claimDueSources(meta, CLAIM_LIMIT);
            if (!sources.length) {
                break;
            }
            for (const source of sources) {
                await runSourceSync(meta, source);
            }
        }
    } catch (error) {
        ctx.logError('SUMGREY_SOURCES_TICK_FAILED', error);
    } finally {
        ctx.end();
        running = false;
        if (again) {
            again = false;
            setImmediate(tick);
        }
    }
}

export function startSourcesWorker(ctx: AppContext) {
    if (process.env.SG_SOURCES_SYNC === 'false' || rootCtx) {
        return;
    }

    rootCtx = ctx;
    setTimeout(tick, FIRST_TICK_MS).unref();
    setInterval(tick, TICK_MS).unref();
    ctx.log('SUMGREY_SOURCES_WORKER_STARTED');
}

export function wakeSourcesWorker() {
    setImmediate(tick);
}
