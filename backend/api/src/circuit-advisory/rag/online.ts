import { request } from 'node:https';
import { lookup } from 'node:dns/promises';
import { isIP } from 'node:net';
const HOSTS = ['www.sparkfun.com','mm.digikey.com','handsontec.com','pip-assets.raspberrypi.com','www.handsontec.com','www.meanwell.com','docs-be.nordicsemi.com','docs.sunfounder.com','jp.sameskydevices.com','www.mouser.com','joy-it.net','www.joy-it.net','wiki.elegoo.com','www.sainsmart.com','docs.sainsmart.com','product.mabuchi-motor.co.jp','monkeylogic.nimh.nih.gov', 'www.winsen-sensor.com', 'www.waveshare.com', 'files.waveshare.com', 'dfimg.dfrobot.com', 'wiki.dfrobot.com', 'www.xlsemi.com', 'product.tdk.com', 'raw.githubusercontent.com', 'www.kingbrightusa.com', 'towerpro.com.tw', 'docs.arduino.cc', 'documentation.espressif.com', 'docs.espressif.com', 'www.espressif.com', 'www.ti.com', 'ti.com', 'www.microchip.com', 'www.st.com', 'www.raspberrypi.com', 'www.nxp.com', 'www.bosch-sensortec.com', 'infocenter.nordicsemi.com', 'docs.nordicsemi.com', 'learn.adafruit.com', 'cdn-learn.adafruit.com', 'learn.sparkfun.com', 'cdn.sparkfun.com', 'www.pololu.com', 'docs.wokwi.com'];
export function approvedUrl(raw: string): URL {
    const u = new URL(raw);
    if (u.protocol !== 'https:' || u.username || u.password || u.port && u.port !== '443' || u.hash || isIP(u.hostname) || (!HOSTS.includes(u.hostname)&&u.href!=='https://cdn-shop.adafruit.com/datasheets/SSD1306.pdf'&&u.href!=='https://datasheet.lcsc.com/datasheet/pdf/d2966a73d1e95869493cb148af7002bc.pdf?productCode=C503582'&&u.href!=='https://s3.dualstack.us-east-1.amazonaws.com/s3.image.smart/download/101-70-102/Schematic.pdf'))
        throw Error('Unapproved source URL');
    return u;
}
export function publicAddress(address: string) {
    if (isIP(address) === 4) {
        const [a, b] = address.split('.').map(Number);
        return !(a === 0 || a === 10 || a === 127 || a === 169 && b === 254 || a === 172 && b >= 16 && b <= 31 || a === 192 && (b === 168 || b === 0) || a === 100 && b >= 64 && b <= 127 || a >= 224 || a === 198 && (b === 18 || b === 19 || b === 51) || a === 192 && b === 0 || a === 203 && b === 0);
    }
    return false; // Resolve public IPv4 only; IPv6-only sources require a reviewed adapter.
}
async function get(u: URL, max: number, signal?: AbortSignal): Promise<{
    body: Buffer;
    type: string;
    status: number;
}> {
    const addresses = await lookup(u.hostname, { all: true });
    const allowed = addresses.filter(a => publicAddress(a.address));
    if (!allowed.length || addresses.some(a => isIP(a.address) === 4 && !publicAddress(a.address)))
        throw Error('Source DNS rejected');
    return new Promise((resolve, reject) => {
        const r = request(u, { method: 'GET', agent: false, headers: { 'user-agent': 'LabAssist-ElectricalEvidence/1.0', 'accept': 'application/pdf,text/html,text/plain,application/json' },
            lookup: ((_host: unknown, opts: any, cb: any) => { const a = allowed[0]; if (opts?.all)
                cb(null, [a]);
            else
                cb(null, a.address, a.family); }) as any,
            signal: AbortSignal.any([AbortSignal.timeout(12000), ...(signal ? [signal] : [])]) }, res => {
            if (res.statusCode && res.statusCode >= 300 && res.statusCode < 400) {
                res.resume();
                reject(Error('Redirect requires separately approved canonical URL'));
                return;
            }
            const blocks: Buffer[] = [];
            let n = 0;
            if (Number(res.headers['content-length'] || 0) > max) {
                res.destroy();
                reject(Error('Source size limit'));
                return;
            }
            res.on('data', (b: Buffer) => { n += b.length; if (n > max) {
                res.destroy();
                reject(Error('Source size limit'));
            }
            else
                blocks.push(b); });
            res.on('error', reject);
            res.on('end', () => resolve({ body: Buffer.concat(blocks), type: String(res.headers['content-type'] || '').split(';')[0], status: res.statusCode || 0 }));
        });
        r.on('error', reject);
        r.end();
    });
}
export function robotsAllowed(body: string, path: string) {
    const groups: {
        agents: string[];
        rules: {
            allow: boolean;
            path: string;
        }[];
        delay: number;
    }[] = [];
    let group = { agents: [] as string[], rules: [] as {
            allow: boolean;
            path: string;
        }[], delay: 0 };
    for (const raw of body.split(/\r?\n/)) {
        const line = raw.replace(/#.*/, '').trim();
        const m = line.match(/^([^:]+):\s*(.*)$/);
        if (!m)
            continue;
        const k = m[1].toLowerCase(), v = m[2].trim();
        if (k === 'user-agent') {
            if (group.rules.length || group.delay) {
                groups.push(group);
                group = { agents: [], rules: [], delay: 0 };
            }
            group.agents.push(v.toLowerCase());
        }
        else if ((k === 'allow' || k === 'disallow') && v)
            group.rules.push({ allow: k === 'allow', path: v });
        else if (k === 'crawl-delay')
            group.delay = Number(v) || 0;
    }
    groups.push(group);
    const applicable = groups.filter(g => g.agents.some(a => a === '*' || a.includes('labassist')));
    if (applicable.some(g => g.delay > 1))
        return false;
    const rules = applicable.flatMap(g => g.rules);
    const matched = rules.filter(r => { const pattern = r.path.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*'); return new RegExp('^' + pattern).test(path); }).sort((a, b) => b.path.length - a.path.length || Number(b.allow) - Number(a.allow));
    return !matched.length || matched[0].allow;
}
const nextHost = new Map<string, number>();
export async function trustedFetch(raw: string, signal?: AbortSignal) {
    if(process.env.RAG_OFFLINE==='1')throw Error('Offline egress disabled');
    const u = approvedUrl(raw), now = Date.now();
    if ((nextHost.get(u.host) || 0) > now)
        throw Error('Source rate limited');
    nextHost.set(u.host, now + 2000);
    const robots = await get(new URL('/robots.txt', u), 512000, signal);
    if (robots.status !== 404 && (robots.status !== 200 || !robotsAllowed(robots.body.toString('utf8'), u.pathname + u.search)))
        throw Error('Robots policy or access restriction');
    const result = await get(u, 10 * 1024 * 1024, signal);
    if (result.status !== 200)
        throw Error('Source access denied');
    if (!['application/pdf', 'text/html', 'text/plain', 'text/markdown', 'application/json', 'application/octet-stream'].includes(result.type))
        throw Error('Unsupported source content type');
    if (result.type === 'application/octet-stream' && !result.body.subarray(0, 5).equals(Buffer.from('%PDF-')))
        throw Error('Unrecognized binary source');
    return result;
}
/** Search adapters receive catalog identifiers/topics, never names, circuit netlists or free student text. */
export async function technicalSearch(component: string, topic: string, key: string, signal?: AbortSignal) {
    if (!/^[a-z0-9-]{1,60}$/.test(component) || !['test', 'supply', 'ground', 'gpio', 'adc', 'pwm', 'i2c', 'spi', 'uart', 'protection', 'troubleshooting'].includes(topic))
        throw Error('Unsafe search context');
    const r = await fetch('https://api.tavily.com/search', { method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer ' + key }, body: JSON.stringify({ query: component + ' ' + topic + ' datasheet', include_domains: HOSTS, max_results: 3, search_depth: 'basic', include_answer: false, include_raw_content: false }), signal: AbortSignal.any([AbortSignal.timeout(12000), ...(signal ? [signal] : [])]) });
    if (!r.ok)
        throw Error('Search unavailable');
    const text = await r.text();
    if (text.length > 100000)
        throw Error('Search response bound');
    return (JSON.parse(text).results || []).flatMap((v: any) => { try {
        return [{ url: approvedUrl(v.url).toString(), title: String(v.title).slice(0, 200), status: 'discovery_only_not_verified' }];
    }
    catch {
        return [];
    } });
}
