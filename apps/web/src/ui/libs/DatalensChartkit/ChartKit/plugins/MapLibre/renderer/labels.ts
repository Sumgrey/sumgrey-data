import type {Map as MapLibreMap} from 'maplibre-gl';

// Text on the map: zone names on polygons and labels next to points. They are drawn as HTML on
// top of the map, so they work with any basemap (the bundled one has no fonts), and the labels
// that would overlap are hidden: the biggest polygons and points keep theirs.

export type MapLabel = {
    text: string;
    lngLat: [number, number];
    // higher first when two labels collide
    priority: number;
    kind: 'polygon' | 'point';
    // polygons: the label shows only when the polygon is about as wide as the label on screen
    bounds?: [[number, number], [number, number]];
    // points: their radius in px, the label starts after it
    offset?: number;
    dimmed?: boolean;
};

export type LayerLabels = {geoObjectId: string; labels: MapLabel[]};

type Item = {
    label: MapLabel;
    geoObjectId: string;
    element: HTMLDivElement;
    width: number;
    height: number;
    shown: boolean;
};

const GAP = 4;
const CELL = 64;

type Box = {x1: number; y1: number; x2: number; y2: number};

// grid of the boxes already placed, to test collisions without comparing every pair
class BoxIndex {
    private cells = new Map<string, Box[]>();

    collides(box: Box) {
        return this.keys(box).some((key) =>
            (this.cells.get(key) ?? []).some(
                (other) =>
                    box.x1 < other.x2 &&
                    box.x2 > other.x1 &&
                    box.y1 < other.y2 &&
                    box.y2 > other.y1,
            ),
        );
    }

    add(box: Box) {
        this.keys(box).forEach((key) => {
            const list = this.cells.get(key);
            if (list) {
                list.push(box);
            } else {
                this.cells.set(key, [box]);
            }
        });
    }

    private keys(box: Box) {
        const keys: string[] = [];
        for (let x = Math.floor(box.x1 / CELL); x <= Math.floor(box.x2 / CELL); x++) {
            for (let y = Math.floor(box.y1 / CELL); y <= Math.floor(box.y2 / CELL); y++) {
                keys.push(`${x}:${y}`);
            }
        }
        return keys;
    }
}

export class MapLabelsOverlay {
    private readonly map: MapLibreMap;
    private readonly container: HTMLDivElement;
    private readonly className: string;
    private items: Item[] = [];
    private hidden: Record<string, boolean> = {};
    private frame = 0;

    constructor(map: MapLibreMap, className: string) {
        this.map = map;
        this.className = className;
        this.container = document.createElement('div');
        this.container.className = className;
        map.getContainer().appendChild(this.container);
        map.on('move', this.schedule);
        map.on('resize', this.schedule);
    }

    setLabels(layers: LayerLabels[], hidden: Record<string, boolean>) {
        this.container.textContent = '';
        this.hidden = hidden;
        this.items = [];

        layers.forEach(({geoObjectId, labels}) => {
            labels.forEach((label) => {
                const element = document.createElement('div');
                element.className = `${this.className}-item ${this.className}-item_${label.kind}${
                    label.dimmed ? ` ${this.className}-item_dimmed` : ''
                }`;
                element.textContent = label.text;
                this.container.appendChild(element);
                this.items.push({label, geoObjectId, element, width: 0, height: 0, shown: true});
            });
        });

        this.items.sort((a, b) => b.label.priority - a.label.priority);
        this.measure();
        this.update();
    }

    setHidden(hidden: Record<string, boolean>) {
        this.hidden = hidden;
        this.schedule();
    }

    destroy() {
        cancelAnimationFrame(this.frame);
        this.map.off('move', this.schedule);
        this.map.off('resize', this.schedule);
        this.container.remove();
        this.items = [];
    }

    private measure() {
        // one layout for all the labels
        this.items.forEach((item) => {
            item.width = item.element.offsetWidth;
            item.height = item.element.offsetHeight;
        });
    }

    private schedule = () => {
        if (!this.frame) {
            this.frame = requestAnimationFrame(() => {
                this.frame = 0;
                this.update();
            });
        }
    };

    private getBox(item: Item): Box | null {
        const {label, width, height} = item;
        const point = this.map.project(label.lngLat);

        if (label.kind === 'point') {
            const x1 = point.x + (label.offset ?? 4) + 2;
            return {x1, y1: point.y - height / 2, x2: x1 + width, y2: point.y + height / 2};
        }

        if (label.bounds) {
            const [southWest, northEast] = label.bounds;
            const a = this.map.project(southWest);
            const b = this.map.project(northEast);
            if (Math.abs(b.x - a.x) < width * 0.8 || Math.abs(a.y - b.y) < height * 1.2) {
                return null;
            }
        }

        return {
            x1: point.x - width / 2,
            y1: point.y - height / 2,
            x2: point.x + width / 2,
            y2: point.y + height / 2,
        };
    }

    private update() {
        if (this.items.some((item) => !item.width)) {
            // the map was not on screen when the labels were created
            this.measure();
        }

        const {clientWidth, clientHeight} = this.map.getContainer();
        const placed = new BoxIndex();

        this.items.forEach((item) => {
            let box = this.hidden[item.geoObjectId] || !item.width ? null : this.getBox(item);

            if (
                box &&
                (box.x2 < 0 || box.y2 < 0 || box.x1 > clientWidth || box.y1 > clientHeight)
            ) {
                box = null;
            }

            const padded = box && {
                x1: box.x1 - GAP,
                y1: box.y1 - GAP / 2,
                x2: box.x2 + GAP,
                y2: box.y2 + GAP / 2,
            };

            if (padded && !placed.collides(padded)) {
                placed.add(padded);
                item.element.style.transform = `translate(${Math.round(box!.x1)}px, ${Math.round(box!.y1)}px)`;
                if (!item.shown) {
                    item.element.style.visibility = '';
                    item.shown = true;
                }
            } else if (item.shown) {
                item.element.style.visibility = 'hidden';
                item.shown = false;
            }
        });
    }
}

// Where to write the name of a polygon: its centroid when it falls inside, otherwise the middle
// of the widest horizontal stretch inside the polygon.
export function getLabelPosition(ring: [number, number][]): [number, number] {
    let area = 0;
    let cx = 0;
    let cy = 0;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
        const [x1, y1] = ring[j];
        const [x2, y2] = ring[i];
        const cross = x1 * y2 - x2 * y1;
        area += cross;
        cx += (x1 + x2) * cross;
        cy += (y1 + y2) * cross;
    }

    if (area !== 0) {
        const centroid: [number, number] = [cx / (3 * area), cy / (3 * area)];
        if (isInside(ring, centroid)) {
            return centroid;
        }
    }

    let minY = Infinity;
    let maxY = -Infinity;
    ring.forEach(([, y]) => {
        minY = Math.min(minY, y);
        maxY = Math.max(maxY, y);
    });

    let best: [number, number] = ring[0];
    let bestWidth = -1;
    [0.5, 0.35, 0.65, 0.2, 0.8].forEach((share) => {
        const y = minY + (maxY - minY) * share;
        const crossings: number[] = [];
        for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
            const [x1, y1] = ring[j];
            const [x2, y2] = ring[i];
            if (y1 > y !== y2 > y) {
                crossings.push(x1 + ((y - y1) * (x2 - x1)) / (y2 - y1));
            }
        }
        crossings.sort((a, b) => a - b);
        for (let k = 0; k + 1 < crossings.length; k += 2) {
            const width = crossings[k + 1] - crossings[k];
            if (width > bestWidth) {
                bestWidth = width;
                best = [(crossings[k] + crossings[k + 1]) / 2, y];
            }
        }
    });

    return best;
}

function isInside(ring: [number, number][], [x, y]: [number, number]) {
    let inside = false;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
        const [x1, y1] = ring[j];
        const [x2, y2] = ring[i];
        if (y1 > y !== y2 > y && x < x1 + ((y - y1) * (x2 - x1)) / (y2 - y1)) {
            inside = !inside;
        }
    }
    return inside;
}
