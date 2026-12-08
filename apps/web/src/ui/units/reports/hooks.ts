import React from 'react';

// Width and height of an element, kept up to date while it is resized. Returns a callback ref so
// it also works for elements that appear later (portals, conditional rendering).
export function useElementSize<T extends HTMLElement>() {
    const [node, setNode] = React.useState<T | null>(null);
    const [size, setSize] = React.useState({width: 0, height: 0});

    React.useLayoutEffect(() => {
        if (!node) {
            return undefined;
        }
        const update = () => {
            const rect = node.getBoundingClientRect();
            setSize((current) =>
                current.width === rect.width && current.height === rect.height
                    ? current
                    : {width: rect.width, height: rect.height},
            );
        };
        update();
        if (typeof ResizeObserver === 'undefined') {
            window.addEventListener('resize', update);
            return () => window.removeEventListener('resize', update);
        }
        const observer = new ResizeObserver(update);
        observer.observe(node);
        return () => observer.disconnect();
    }, [node]);

    return [setNode, size] as const;
}
