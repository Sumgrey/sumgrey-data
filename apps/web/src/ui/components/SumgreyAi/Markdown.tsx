import React from 'react';

import block from 'bem-cn-lite';
import {Link} from 'react-router-dom';

// A small Markdown renderer for the assistant's answers: paragraphs, headings, lists, tables,
// bold, italics, code and links. It builds React elements (no raw HTML), so model output can
// never inject markup or scripts.

const b = block('sg-ai-markdown');

const INLINE_RE = /(\*\*[^*]+\*\*|`[^`]+`|\[[^\]]+\]\([^)\s]+\)|\*[^*\s][^*]*\*|_[^_\s][^_]*_)/g;

function renderLink(text: string, href: string, key: string) {
    if (href.startsWith('/') && !href.startsWith('//')) {
        return (
            <Link key={key} to={href}>
                {text}
            </Link>
        );
    }

    if (/^https?:\/\//i.test(href)) {
        return (
            <a key={key} href={href} target="_blank" rel="noopener noreferrer">
                {text}
            </a>
        );
    }

    return text;
}

function renderInline(text: string, keyPrefix = ''): React.ReactNode[] {
    return text.split(INLINE_RE).map((part, index) => {
        const key = `${keyPrefix}${index}`;

        if (!part) {
            return null;
        }
        if (part.startsWith('**') && part.endsWith('**') && part.length > 4) {
            return <strong key={key}>{renderInline(part.slice(2, -2), `${key}-`)}</strong>;
        }
        if (part.startsWith('`') && part.endsWith('`') && part.length > 2) {
            return <code key={key}>{part.slice(1, -1)}</code>;
        }
        const link = part.match(/^\[([^\]]+)\]\(([^)\s]+)\)$/);
        if (link) {
            return renderLink(link[1], link[2], key);
        }
        if (
            part.length > 2 &&
            ((part.startsWith('*') && part.endsWith('*')) ||
                (part.startsWith('_') && part.endsWith('_')))
        ) {
            return <em key={key}>{part.slice(1, -1)}</em>;
        }
        return <React.Fragment key={key}>{part}</React.Fragment>;
    });
}

function splitRow(line: string) {
    return line
        .trim()
        .replace(/^\|/, '')
        .replace(/\|$/, '')
        .split('|')
        .map((cell) => cell.trim());
}

const TABLE_DIVIDER_RE = /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/;

export function Markdown({text}: {text: string}) {
    const lines = text.replace(/\r\n/g, '\n').split('\n');
    const nodes: React.ReactNode[] = [];
    let index = 0;

    while (index < lines.length) {
        const line = lines[index];
        const key = String(index);

        if (!line.trim()) {
            index++;
            continue;
        }

        // fenced code
        if (line.trim().startsWith('```')) {
            const code: string[] = [];
            index++;
            while (index < lines.length && !lines[index].trim().startsWith('```')) {
                code.push(lines[index]);
                index++;
            }
            index++;
            nodes.push(
                <pre key={key} className={b('code')}>
                    {code.join('\n')}
                </pre>,
            );
            continue;
        }

        const heading = line.match(/^(#{1,6})\s+(.*)$/);
        if (heading) {
            nodes.push(
                <div key={key} className={b('heading', {level: String(heading[1].length)})}>
                    {renderInline(heading[2])}
                </div>,
            );
            index++;
            continue;
        }

        // table: a header row followed by a divider row
        if (
            line.includes('|') &&
            index + 1 < lines.length &&
            TABLE_DIVIDER_RE.test(lines[index + 1])
        ) {
            const header = splitRow(line);
            const align = splitRow(lines[index + 1]).map((cell) =>
                cell.endsWith(':') ? 'right' : 'left',
            );
            const rows: string[][] = [];
            index += 2;
            while (index < lines.length && lines[index].includes('|') && lines[index].trim()) {
                rows.push(splitRow(lines[index]));
                index++;
            }
            nodes.push(
                <div key={key} className={b('table-wrap')}>
                    <table className={b('table')}>
                        <thead>
                            <tr>
                                {header.map((cell, cellIndex) => (
                                    <th
                                        key={cellIndex}
                                        style={{textAlign: align[cellIndex] as 'left'}}
                                    >
                                        {renderInline(cell)}
                                    </th>
                                ))}
                            </tr>
                        </thead>
                        <tbody>
                            {rows.map((row, rowIndex) => (
                                <tr key={rowIndex}>
                                    {row.map((cell, cellIndex) => (
                                        <td
                                            key={cellIndex}
                                            style={{textAlign: align[cellIndex] as 'left'}}
                                        >
                                            {renderInline(cell)}
                                        </td>
                                    ))}
                                </tr>
                            ))}
                        </tbody>
                    </table>
                </div>,
            );
            continue;
        }

        // lists
        const listMatch = line.match(/^\s*([-*•]|\d+[.)])\s+/);
        if (listMatch) {
            const ordered = /\d/.test(listMatch[1]);
            const items: string[] = [];
            while (index < lines.length) {
                const item = lines[index].match(/^\s*([-*•]|\d+[.)])\s+(.*)$/);
                if (!item) {
                    break;
                }
                items.push(item[2]);
                index++;
            }
            const ListTag = ordered ? 'ol' : 'ul';
            nodes.push(
                <ListTag key={key} className={b('list')}>
                    {items.map((item, itemIndex) => (
                        <li key={itemIndex}>{renderInline(item)}</li>
                    ))}
                </ListTag>,
            );
            continue;
        }

        // paragraph: consecutive plain lines
        const paragraph: string[] = [];
        while (
            index < lines.length &&
            lines[index].trim() &&
            !/^(#{1,6}\s|```|\s*([-*•]|\d+[.)])\s+)/.test(lines[index])
        ) {
            paragraph.push(lines[index]);
            index++;
        }
        nodes.push(
            <p key={key} className={b('paragraph')}>
                {paragraph.map((part, partIndex) => (
                    <React.Fragment key={partIndex}>
                        {partIndex > 0 && <br />}
                        {renderInline(part, `${partIndex}-`)}
                    </React.Fragment>
                ))}
            </p>,
        );
    }

    return <div className={b()}>{nodes}</div>;
}
