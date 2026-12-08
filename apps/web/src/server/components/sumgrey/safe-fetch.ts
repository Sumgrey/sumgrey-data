import crypto from 'crypto';
import dns from 'dns';
import http from 'http';
import https from 'https';
import net from 'net';
import tls from 'tls';

import {SumgreyError} from './common';
import {SUMGREY_USER_AGENT} from './user-agent';

// Downloads a file from an address given by a user. The address could point inside the
// installation (meta, the database, the cloud metadata service...), so every connection goes to a
// public IP that was checked before connecting (no DNS rebinding), redirects are checked one by
// one, and the size and the time are limited. SG_URL_ALLOW_PRIVATE=true allows files of the
// company network.

export const MAX_DOWNLOAD_BYTES = 50 * 1024 * 1024;
const TIMEOUT_MS = 120000;
const MAX_REDIRECTS = 5;

export type Download = {
    buffer: Buffer;
    contentType: string;
    fileName: string;
    finalUrl: string;
};

type DownloadOptions = {
    headers?: Record<string, string>;
    maxBytes?: number;
    timeoutMs?: number;
    // internal: the download of a missing intermediate certificate does not look for another one
    skipIssuerFetch?: boolean;
};

function allowPrivate() {
    return process.env.SG_URL_ALLOW_PRIVATE === 'true';
}

function ipv4ToNumber(address: string) {
    return address.split('.').reduce((total, part) => total * 256 + Number(part), 0);
}

const BLOCKED_V4: Array<[string, number]> = [
    ['0.0.0.0', 8],
    ['10.0.0.0', 8],
    ['100.64.0.0', 10],
    ['127.0.0.0', 8],
    ['169.254.0.0', 16],
    ['172.16.0.0', 12],
    ['192.0.0.0', 24],
    ['192.0.2.0', 24],
    ['192.168.0.0', 16],
    ['198.18.0.0', 15],
    ['198.51.100.0', 24],
    ['203.0.113.0', 24],
    ['224.0.0.0', 4],
    ['240.0.0.0', 4],
];

function isBlockedV4(address: string) {
    const value = ipv4ToNumber(address);
    return BLOCKED_V4.some(([base, bits]) => {
        const size = 2 ** (32 - bits);
        const start = ipv4ToNumber(base);
        return value >= start && value < start + size;
    });
}

function isBlockedV6(address: string) {
    const lower = address.toLowerCase();
    // IPv4 inside IPv6 (::ffff:10.0.0.1 or ::10.0.0.1)
    const mapped = /^(?:::ffff:|::)(\d+\.\d+\.\d+\.\d+)$/.exec(lower);
    if (mapped) {
        return isBlockedV4(mapped[1]);
    }
    if (lower === '::' || lower === '::1') {
        return true;
    }
    const first = parseInt(lower.split(':')[0] || '0', 16);
    // fc00::/7 unique local, fe80::/10 link-local, ff00::/8 multicast, 2001:db8::/32 documentation
    return (
        (first >= 0xfc00 && first <= 0xfdff) ||
        (first >= 0xfe80 && first <= 0xfebf) ||
        first >= 0xff00 ||
        lower.startsWith('2001:db8:')
    );
}

export function isPublicAddress(address: string) {
    const family = net.isIP(address);
    if (family === 4) {
        return !isBlockedV4(address);
    }
    if (family === 6) {
        return !isBlockedV6(address);
    }
    return false;
}

function blockedError() {
    return new SumgreyError(
        400,
        'URL_NOT_ALLOWED',
        'The address points to a private network or to this server',
    );
}

// dns.lookup replacement used by http(s).request: it answers only with public addresses
const safeLookup: net.LookupFunction = (hostname, options, callback) => {
    dns.lookup(hostname, {...options, all: true}, (error, addresses) => {
        if (error) {
            callback(error, '', 0);
            return;
        }
        const list = addresses as dns.LookupAddress[];
        const allowed = allowPrivate()
            ? list
            : list.filter((item) => isPublicAddress(item.address));

        if (!allowed.length) {
            callback(blockedError() as unknown as NodeJS.ErrnoException, '', 0);
            return;
        }

        if ((options as dns.LookupOptions).all) {
            (callback as unknown as (e: null, a: dns.LookupAddress[]) => void)(null, allowed);
        } else {
            callback(null, allowed[0].address, allowed[0].family);
        }
    });
};

function checkUrl(raw: string) {
    let url: URL;
    try {
        url = new URL(raw);
    } catch {
        throw new SumgreyError(400, 'URL_INVALID', 'The address is not valid');
    }

    if (url.protocol !== 'http:' && url.protocol !== 'https:') {
        throw new SumgreyError(400, 'URL_INVALID', 'Only http and https addresses are allowed');
    }
    if (url.username || url.password) {
        throw new SumgreyError(
            400,
            'URL_INVALID',
            'Addresses with a user and password are not allowed',
        );
    }

    const host = url.hostname.replace(/^\[|\]$/g, '');
    if (net.isIP(host) && !allowPrivate() && !isPublicAddress(host)) {
        throw blockedError();
    }
    if (!allowPrivate() && (host === 'localhost' || host.endsWith('.localhost'))) {
        throw blockedError();
    }

    return url;
}

function getFileName(url: URL, disposition: string | undefined) {
    const utf = disposition && /filename\*=(?:UTF-8'')?([^;]+)/i.exec(disposition);
    if (utf) {
        try {
            return decodeURIComponent(utf[1].trim().replace(/^"|"$/g, ''));
        } catch {}
    }
    const plain = disposition && /filename="?([^";]+)"?/i.exec(disposition);
    if (plain) {
        return plain[1].trim();
    }
    const last = decodeURIComponent(url.pathname.split('/').pop() || '');
    return last || url.hostname;
}

// A server that does not send its intermediate certificate: browsers complete the chain on their
// own, Node does not. Many public sites (some of the Spanish administration among them) are like
// this, so the missing certificate is downloaded from the address in the server certificate (AIA)
// and the connection is made again with full verification against the usual roots.
const CHAIN_ERRORS = ['UNABLE_TO_VERIFY_LEAF_SIGNATURE', 'UNABLE_TO_GET_ISSUER_CERT_LOCALLY'];
const ISSUER_TIMEOUT_MS = 15000;
const MAX_ISSUER_BYTES = 64 * 1024;
const issuers = new Map<string, string>();

class IncompleteChainError extends SumgreyError {
    constructor() {
        super(
            502,
            'URL_CERTIFICATE',
            'The security certificate of the server could not be verified',
        );
    }
}

function getPeerCertificate(url: URL) {
    return new Promise<tls.PeerCertificate | null>((resolve) => {
        const socket = tls.connect({
            host: url.hostname.replace(/^\[|\]$/g, ''),
            port: Number(url.port || 443),
            servername: net.isIP(url.hostname) ? undefined : url.hostname,
            lookup: safeLookup,
            // only to read the certificate: nothing is sent on this connection
            rejectUnauthorized: false,
        });
        const done = (certificate: tls.PeerCertificate | null) => {
            socket.destroy();
            resolve(certificate);
        };
        socket.setTimeout(ISSUER_TIMEOUT_MS, () => done(null));
        socket.once('secureConnect', () => done(socket.getPeerCertificate()));
        socket.once('error', () => done(null));
    });
}

async function fetchIssuer(url: URL): Promise<string | null> {
    const leaf = await getPeerCertificate(url);
    const addresses = leaf?.infoAccess?.['CA Issuers - URI'] ?? [];

    for (const address of addresses.slice(0, 2)) {
        try {
            const download = await safeDownload(address, {
                maxBytes: MAX_ISSUER_BYTES,
                timeoutMs: ISSUER_TIMEOUT_MS,
                skipIssuerFetch: true,
            });
            const issuer = new crypto.X509Certificate(download.buffer);
            if (leaf && issuer.ca && new crypto.X509Certificate(leaf.raw).checkIssued(issuer)) {
                return issuer.toString();
            }
        } catch {
            // not a certificate (or not the right one): try the next address
        }
    }

    return null;
}

function requestOnce(
    url: URL,
    {
        headers,
        maxBytes,
        deadline,
        issuer,
    }: {headers: Record<string, string>; maxBytes: number; deadline: number; issuer?: string},
) {
    return new Promise<
        | {redirect: string}
        | {buffer: Buffer; contentType: string; disposition?: string; status: number}
    >((resolve, reject) => {
        const client = url.protocol === 'https:' ? https : http;
        const remaining = deadline - Date.now();
        if (remaining <= 0) {
            reject(new SumgreyError(504, 'URL_TIMEOUT', 'The download took too long'));
            return;
        }

        const request = client.request(
            url,
            {
                method: 'GET',
                headers: {'user-agent': SUMGREY_USER_AGENT, accept: '*/*', ...headers},
                lookup: safeLookup,
                // always a new connection: a pooled one (keep-alive) to an internal service
                // would skip the address check of safeLookup
                agent: false,
                timeout: remaining,
                ...(issuer ? {ca: [...tls.rootCertificates, issuer]} : {}),
            },
            (response) => {
                // second check, on the address actually connected to
                const remote = response.socket?.remoteAddress;
                if (!allowPrivate() && (!remote || !isPublicAddress(remote))) {
                    response.destroy();
                    reject(blockedError());
                    return;
                }

                const status = response.statusCode || 0;

                if (status >= 300 && status < 400 && response.headers.location) {
                    response.resume();
                    resolve({redirect: new URL(response.headers.location, url).toString()});
                    return;
                }

                const declared = Number(response.headers['content-length'] || 0);
                if (declared > maxBytes) {
                    response.destroy();
                    reject(new SumgreyError(413, 'URL_TOO_LARGE', 'The file is larger than 50 MB'));
                    return;
                }

                const chunks: Buffer[] = [];
                let size = 0;
                response.on('data', (chunk: Buffer) => {
                    size += chunk.length;
                    if (size > maxBytes) {
                        response.destroy();
                        reject(
                            new SumgreyError(413, 'URL_TOO_LARGE', 'The file is larger than 50 MB'),
                        );
                        return;
                    }
                    chunks.push(chunk);
                });
                response.on('end', () =>
                    resolve({
                        buffer: Buffer.concat(chunks),
                        contentType: String(response.headers['content-type'] || ''),
                        disposition: response.headers['content-disposition'],
                        status,
                    }),
                );
                response.on('error', reject);
            },
        );

        request.on('timeout', () => {
            request.destroy(new SumgreyError(504, 'URL_TIMEOUT', 'The download took too long'));
        });
        request.on('error', (error) => {
            if (error instanceof SumgreyError) {
                reject(error);
                return;
            }
            const code = (error as NodeJS.ErrnoException).code;
            if (code && CHAIN_ERRORS.includes(code)) {
                reject(new IncompleteChainError());
                return;
            }
            reject(
                new SumgreyError(
                    502,
                    'URL_UNREACHABLE',
                    code === 'ENOTFOUND'
                        ? 'The address does not exist'
                        : `The address could not be reached (${code || error.message})`,
                ),
            );
        });
        request.end();
    });
}

export class DownloadStatusError extends SumgreyError {
    httpStatus: number;
    body: string;

    constructor(httpStatus: number, body: string) {
        super(502, 'URL_HTTP_ERROR', `The server answered with status ${httpStatus}`);
        this.httpStatus = httpStatus;
        this.body = body;
    }
}

export async function safeDownload(raw: string, options: DownloadOptions = {}): Promise<Download> {
    const maxBytes = options.maxBytes ?? MAX_DOWNLOAD_BYTES;
    const deadline = Date.now() + (options.timeoutMs ?? TIMEOUT_MS);
    let url = checkUrl(raw);
    let headers = options.headers ?? {};

    const request = async (target: URL) => {
        try {
            return await requestOnce(target, {
                headers,
                maxBytes,
                deadline,
                issuer: issuers.get(target.host),
            });
        } catch (error) {
            if (
                !(error instanceof IncompleteChainError) ||
                options.skipIssuerFetch ||
                issuers.has(target.host)
            ) {
                throw error;
            }
            const issuer = await fetchIssuer(target);
            if (!issuer) {
                throw error;
            }
            if (issuers.size > 200) {
                issuers.clear();
            }
            issuers.set(target.host, issuer);
            return requestOnce(target, {headers, maxBytes, deadline, issuer});
        }
    };

    for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
        const result = await request(url);

        if ('redirect' in result) {
            const next = checkUrl(result.redirect);
            // credentials never travel to another host
            if (next.host !== url.host) {
                headers = Object.fromEntries(
                    Object.entries(headers).filter(
                        ([name]) => name.toLowerCase() !== 'authorization',
                    ),
                );
            }
            url = next;
            continue;
        }

        if (result.status < 200 || result.status >= 300) {
            throw new DownloadStatusError(result.status, result.buffer.toString('utf8', 0, 300));
        }

        return {
            buffer: result.buffer,
            contentType: result.contentType,
            fileName: getFileName(url, result.disposition),
            finalUrl: url.toString(),
        };
    }

    throw new SumgreyError(502, 'URL_TOO_MANY_REDIRECTS', 'The address redirects too many times');
}
